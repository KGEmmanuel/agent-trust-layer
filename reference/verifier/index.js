// ATL reference verifier for a relying party: the verification procedure of clause 8 of the specification,
// for trust levels L0 to L2. Levels L3 and L4 are not implemented: a request claiming them is evaluated as L2 at most.
//
// Three entry points:
//   verify(request)        an HTTP request, all ten steps (clause 8.1)
//   verifyToolCall(msg)    an MCP "tools/call" request (Annex G), all ten steps
//   verifyEdge(request)    an HTTP request, steps 1 to 5 only, for a verifier at the edge that does not know what the
//                          request does (Annex F): it establishes L0 or L1 and leaves the mandate to the application
//
// Nothing here opens a network connection. Identifiers are self-certifying (did:key, did:jwk), operator attestations
// arrive inline or are already held, and revocation is a function the relying party supplies from its own cached list.
import { parseDictionary, SfError } from '../core/sf.js';
import { resolveDid, verify as edVerify, sha256, thumbprintOf } from '../core/keys.js';
import { contentDigest, normalizeHeaders, signatureBase, SUPPORTED_COMPONENTS } from '../core/httpsig.js';
import { signToken, verifyToken, TokenError } from '../core/token.js';
import { canonicalize } from '../core/jcs.js';
import { MCP_METHOD, argumentsDigest, mcpSigningInput } from '../core/mcp.js';
import { TYPES, USES } from '../core/issue.js';
import { randomBytes } from 'node:crypto';

export const ATL_VERSION = '0.3';
export const MAX_VALIDITY = 300; // seconds between created and expires when replay is tracked (6.4)
export const STATELESS_VALIDITY = 60; // the most a verifier that keeps no nonce may accept (6.4)
export const MAX_SKEW = 60; // tolerance for a creation time in the future (6.4)
export const MAX_CHAIN = 8; // longest chain of derived mandates this verifier follows
export const MAX_LEVEL = 2; // highest level this implementation can establish
export const MAX_HEADER = 8192; // octets of Agent-Trust, or of the agentTrust object, accepted (6.1, Annex G)

/** A verification that failed. `code` is for the relying party's own logs; it is not sent to the client (8.2). */
export class Refusal extends Error {
  constructor(code, detail, inline = null) { super(detail ? `${code}: ${detail}` : code); this.code = code; this.inline = inline; }
}
// `inline` names the members the relying party does not hold and that were designated by digest: see INLINE_HEADER.
const refuse = (code, detail, inline = null) => { throw new Refusal(code, detail, inline); };

/**
 * The hint a relying party may give when it refuses a request because it does not hold a value designated by digest
 * (proposed for Draft 0.5, spec/proposals/0.5-by-digest.md): the members to send inline, among INLINE_MEMBERS. Over HTTP
 * it is the response field Agent-Trust-Inline, a list of tokens; over MCP it is `inline`, an array, in the data of the
 * JSON-RPC error. It says something about what the relying party holds, and nothing about the request.
 */
export const INLINE_HEADER = 'Agent-Trust-Inline', INLINE_MEMBERS = Object.freeze(['operator', 'mandate', 'principal']);
const isInt = (n) => Number.isInteger(n);
const isStr = (s) => typeof s === 'string' && s.length > 0;
const USE_RANK = { single: 0, budget: 1, repeat: 2 };
/** The terms a scope entry may carry (5.3). Draft 0.4 adds `payees`. A mandate with any other term is refused. */
export const SCOPE_TERMS = ['intent', 'maxAmount', 'currency', 'payees'];

/**
 * The entry that revokes one mandate in a revocation list (proposed for Draft 0.5, spec/proposals/0.5-mandate-revocation.md):
 * the issuer of the mandate and its identifier. A mandate identifier is unique only for its issuer, so the issuer is part
 * of the entry: one principal cannot revoke another's mandate by reusing its identifier. Revoking a mandate revokes every
 * mandate derived from it.
 */
export const MANDATE_REVOCATION_PREFIX = 'urn:atl:mandate:';
export const mandateRevocationId = (issuer, jti) => `${MANDATE_REVOCATION_PREFIX}${issuer}:${jti}`;
export const MAX_PAYEES = 16;
/** `payees`, when present: 1 to MAX_PAYEES distinct non-empty strings of at most 256 characters, compared exactly (5.3). */
const payeesOk = (p) => p === undefined || (Array.isArray(p) && p.length > 0 && p.length <= MAX_PAYEES && p.every((x) => isStr(x) && x.length <= 256) && new Set(p).size === p.length);
const B64U = /^[A-Za-z0-9_-]+$/;

/** Remembers accepted nonces until the signature that carried them expires. Replace it with a shared store when there are several processes. */
export function memoryNonceStore() {
  const seen = new Map();
  return {
    /** Returns false when the pair was already seen; records it otherwise. */
    add(keyId, nonce, expires, now) {
      for (const [k, exp] of seen) if (exp < now - MAX_SKEW) seen.delete(k);
      const k = `${keyId}\n${nonce}`;
      if (seen.has(k)) return false;
      seen.set(k, expires);
      return true;
    },
  };
}

/**
 * Remembers what each mandate has already been used for, so that a mandate is not spent twice (5.3).
 * `consume(entries, now)` takes one entry per mandate of a derivation chain and applies all of them or none:
 *   { jti, use, intent, amount, max, exp }
 * Replace it with a shared, transactional store when there are several processes.
 */
export function memoryMandateStore() {
  const state = new Map(); // jti -> { used, spent: { intent: amount }, exp }
  const spends = new Map(); // id of a spend -> { entries, exp }: what one accepted request cost, so that it can be given back
  const blocked = (e, s) => (e.use === 'single' ? s.used > 0 : e.use === 'budget' && e.max != null ? (s.spent[e.intent] ?? 0) + e.amount > e.max : false);
  return {
    /**
     * Spends every mandate of the chain or none. With `id`, the spend is recorded under it, so that release(id) can give
     * exactly this back; an id already recorded is refused.
     */
    consume(entries, now, id = null) {
      for (const [k, s] of state) if (s.exp < now) state.delete(k);
      for (const [k, r] of spends) if (r.exp < now) spends.delete(k);
      if (id != null && spends.has(id)) return false;
      const rows = entries.map((e) => [e, state.get(e.jti) ?? { used: 0, spent: {}, exp: e.exp }]);
      if (rows.some(([e, s]) => blocked(e, s))) return false;
      for (const [e, s] of rows) {
        s.used += 1;
        if (e.use === 'budget' && e.max != null) s.spent[e.intent] = (s.spent[e.intent] ?? 0) + e.amount;
        state.set(e.jti, s);
      }
      if (id != null) spends.set(id, { entries: entries.map((e) => ({ ...e })), exp: Math.max(now, ...entries.map((e) => e.exp)) });
      return true;
    },
    /**
     * Gives back the spend recorded under `id` (proposed for Draft 0.5, spec/proposals/0.5-release.md), and forgets it:
     * on every mandate of its chain or on none, at most once, never below zero. What comes back is what was RECORDED;
     * `entries` only names the mandates concerned, and an amount in it is ignored. False when no spend is recorded under
     * `id`: it never was, or it was already given back. Throws when the recorded mandates are not all named.
     * Call it only when the action is KNOWN not to have taken place; a request whose outcome is unknown stays spent.
     */
    release(id, entries, now) {
      const rec = spends.get(id);
      if (!rec) return false;
      const named = new Set(entries.map((e) => e.jti));
      if (!rec.entries.every((e) => named.has(e.jti))) throw new Error('the release does not name the mandates its spend was recorded on');
      spends.delete(id);
      for (const e of rec.entries) {
        const s = state.get(e.jti);
        if (!s) continue; // the mandate expired meanwhile: nothing is left to give back
        if (s.used > 0) s.used -= 1;
        if (e.use === 'budget' && e.max != null) s.spent[e.intent] = Math.max((s.spent[e.intent] ?? 0) - e.amount, 0);
      }
      return true;
    },
    /** What the store holds for a mandate, for tests and audits: { used, spent } or null. */
    peek(jti, intent) { const s = state.get(jti); return s ? { used: s.used, spent: s.spent[intent] ?? 0 } : null; },
  };
}

/**
 * The mandates and principal proofs this relying party has already verified, kept so that an agent may designate them by
 * digest afterwards (proposed for Draft 0.5, spec/proposals/0.5-by-digest.md). In memory, for one process; replace it
 * with a shared store when there are several: { get(kind, digestHex) -> text | null, put(kind, digestHex, text, exp) },
 * either may be asynchronous. `kind` is 'mandate' or 'principal'. An entry is dropped when its token expires.
 * The store is not trusted: a value is used only if it hashes to the digest asked for, and it is verified again in full.
 */
export function memoryHeldStore(max = 10000) {
  const held = new Map(); // "kind digest" -> { text, exp }
  return {
    get(kind, digest, now = null) { const e = held.get(kind + ' ' + digest); return e && (now == null || e.exp >= now) ? e.text : null; },
    put(kind, digest, text, exp) {
      if (held.size >= max) { const t = Math.floor(Date.now() / 1000); for (const [k, e] of held) if (e.exp < t) held.delete(k); if (held.size >= max) held.clear(); }
      held.set(kind + ' ' + digest, { text, exp });
    },
    size: () => held.size,
  };
}

/** What accepting a request spent, carried on its result without being part of it: it does not serialize. */
const SPENT = Symbol('atl.spent');

/**
 * options:
 *   origin            this relying party's PUBLIC origin, e.g. "https://hotel.example". It is used for @target-uri, for the
 *                     audience of MCP signatures and for the mandate audience, so a proxy in front changes nothing (6.3).
 *   trustAnchors      DIDs of the trust anchors this relying party accepts
 *   minAnchors        number of distinct accepted anchors an operator needs (default 1; 7.3 recommends 2 at L3 and above)
 *   principalIssuers  DIDs of the services whose principal proofs this relying party accepts
 *   policy            { [intent]: { minLevel, confirm?, limits? }, '*': fallback }  (7.2)
 *   classify          (request) => { intent, amount?, currency?, payee? }: how the relying party ITSELF qualifies the action (5.4 b).
 *                     `payee` is the beneficiary in the exact form the relying party publishes, compared with a mandate's `payees`.
 *                     For a tool call it receives { kind: 'mcp', name, arguments, message }.
 *   isRevoked         async (id) => boolean, answered from the relying party's own cached status list (5.2). It is asked
 *                     about the agent, the operator, and each mandate of the chain as mandateRevocationId(issuer, jti)
 *   identity          this relying party's key, to sign receipts (8.3); without it no receipt is issued
 *   receiptOnRefuse   sign a receipt for refusals too (default false: signing for whoever asks is a way to exhaust a server)
 *   statelessL1       do not track nonces for safe L1 requests whose validity is at most 60 s (6.4)
 *   webBotAuth        { resolveKey(keyid, signatureAgent) => { publicKey, operator } | null }: accept a signature made
 *                     under the IETF Web Bot Auth drafts, from a key the relying party has registered, as level L1
 *   inlineHint        say, in a refusal caused by a digest this relying party does not hold, which members to send
 *                     inline (result.inline). Default true. False makes such a refusal look like any other, at the
 *                     price of a blind retry by the agent.
 *   heldStore         the mandates and principal proofs already verified, by digest (see memoryHeldStore). Pass a shared
 *                     one to every verifier of one relying party, or an agent sending by digest is refused by the others.
 *   operatorCache     a Map of the operator bundles already verified, by digest. Pass the same Map to every verifier of
 *                     one relying party: a verifier that starts with an empty one accepts no operator by digest.
 *   nonceStore, mandateStore, now, resolve   replaceable parts.
 *
 * Build ONE verifier per relying party and keep it. The default stores live in memory inside it: a verifier built for
 * each request forgets which nonces and which mandates were used.
 */
export function createVerifier(options) {
  const {
    origin, trustAnchors = [], minAnchors = 1, principalIssuers = [], policy = {}, classify,
    isRevoked = async () => false, identity = null, receiptOnRefuse = false, statelessL1 = false, webBotAuth = null,
    nonceStore = memoryNonceStore(), mandateStore = memoryMandateStore(), operatorCache = new Map(), heldStore = memoryHeldStore(), inlineHint = true,
    now: clock = () => Math.floor(Date.now() / 1000), resolve = resolveDid,
  } = options;
  if (!/^https?:\/\/[^/\s]+$/.test(origin ?? '')) throw new Error('origin must be scheme://host[:port] without a path');
  if (typeof classify !== 'function') throw new Error('classify is required: the relying party qualifies each action itself (5.4 b)');
  const anchors = new Set(trustAnchors), issuers = new Set(principalIssuers);
  const operators = operatorCache; // digest (hex) -> operator bundle already verified once
  const canRelease = typeof mandateStore.release === 'function';

  const token = (text, type, code) => {
    let p;
    try { p = verifyToken(text, resolve); } catch (e) { if (e instanceof TokenError) refuse(code, e.message); throw e; }
    if (p.type !== type) refuse(code, `token type is ${p.type}`);
    return p;
  };

  function operatorOf(bundle, agentId, jkt, now) {
    const [first, ...rest] = bundle.split('~');
    const att = token(first, TYPES.operator, 'operator-invalid');
    if (att.sub !== agentId) refuse('operator-invalid', 'attestation is for another agent');
    if (att.cnf?.jkt !== jkt) refuse('operator-invalid', 'attestation is for another key');
    if (!isInt(att.exp) || now > att.exp) refuse('operator-invalid', 'attestation expired');
    const accepted = new Set();
    for (const a of rest.slice(0, 16)) {
      let p;
      try { p = verifyToken(a, resolve); } catch { continue; }
      if (p.type === TYPES.anchor && p.sub === att.iss && p.iss !== att.iss && anchors.has(p.iss) && isInt(p.exp) && now <= p.exp) accepted.add(p.iss);
    }
    if (accepted.size < minAnchors) refuse('untrusted-operator');
    return att.iss;
  }

  /** Returns the chain from the mandate signed by the principal down to the one presented. */
  function mandateChain(text, now, n = 0) {
    if (n >= MAX_CHAIN) refuse('mandate-invalid', 'derivation chain too long');
    const m = token(text, TYPES.mandate, 'mandate-invalid');
    const shapeOk = isStr(m.sub) && isStr(m.cnf?.jkt) && isStr(m.aud) && isStr(m.jti) && USES.includes(m.use)
      && Array.isArray(m.scope) && m.scope.length > 0
      && m.scope.every((s) => s && isStr(s.intent) && (s.maxAmount == null || (isInt(s.maxAmount) && s.maxAmount >= 0 && isStr(s.currency))) && payeesOk(s.payees)
        // A term this verifier does not implement could be a limit it would silently ignore: the mandate is refused (5.3).
        && Object.keys(s).every((k) => SCOPE_TERMS.includes(k)))
      && isInt(m.nbf) && isInt(m.exp) && isInt(m.depth ?? 0) && (m.depth ?? 0) >= 0;
    if (!shapeOk) refuse('mandate-invalid', 'missing or malformed term');
    m.depth ??= 0;
    if (now < m.nbf || now > m.exp) refuse('mandate-expired');
    if (m.parent === undefined) return [{ ...m, principal: m.iss }];
    const chain = mandateChain(m.parent, now, n + 1), parent = chain.at(-1);
    if (m.iss !== parent.sub) refuse('mandate-invalid', 'derived mandate not issued by the holder of its parent');
    if (parent.depth <= 0 || m.depth >= parent.depth) refuse('mandate-widened', 'sub-delegation depth');
    if (m.nbf < parent.nbf || m.exp > parent.exp) refuse('mandate-widened', 'validity period');
    if (m.aud !== parent.aud) refuse('mandate-widened', 'audience');
    if (USE_RANK[m.use] > USE_RANK[parent.use]) refuse('mandate-widened', 'use');
    for (const s of m.scope) {
      const p = parent.scope.find((x) => x.intent === s.intent);
      if (!p) refuse('mandate-widened', `intent ${s.intent}`);
      if (p.maxAmount != null && (s.maxAmount == null || s.maxAmount > p.maxAmount || s.currency !== p.currency)) refuse('mandate-widened', `limit of ${s.intent}`);
      if (p.payees != null && (s.payees == null || s.payees.some((x) => !p.payees.includes(x)))) refuse('mandate-widened', `payees of ${s.intent}`);
    }
    return [...chain, { ...m, principal: parent.principal }];
  }

  function checkFreshness({ created, expires }, now, max) {
    if (!isInt(created) || !isInt(expires)) refuse('malformed', 'created and expires must be integers');
    if (expires <= created || expires - created > max) refuse('stale', 'validity interval');
    if (now > expires) refuse('stale', 'expired');
    if (created > now + MAX_SKEW) refuse('stale', 'created in the future');
  }

  /** Members common to the HTTP header and the MCP object, after their transport-specific parsing. */
  function checkMembers(m, ctx) {
    if (!isStr(m.version) || !isStr(m.agentId) || !isInt(m.level) || (!m.operator && !m.operatorDigest) || (m.operator && m.operatorDigest)) refuse('malformed', 'a required member is absent, or the operator is given twice');
    if ((m.mandate && m.mandateDigest) || (m.principal && m.principalDigest)) refuse('malformed', 'a member is given both inline and by digest');
    for (const d of [m.mandateDigest, m.principalDigest]) if (d && d.length !== 32) refuse('malformed', 'a digest is not a SHA-256 digest');
    if (m.version !== ATL_VERSION) refuse('unsupported-version', m.version);
    if (m.level < 1 || m.level > 4) refuse('malformed', 'trust-level out of range');
    ctx.claimed = m.level; ctx.agent = m.agentId;
    ctx.provenance = m.provenance;
  }

  /** Steps 4 to 10, once the signature of the agent has verified. `jkt` is the thumbprint of the key that signed. */
  async function afterSignature(m, jkt, now, action, ctx, edgeOnly) {
    // Step 4 — operator (5.2), inline or by digest of a bundle this relying party already holds
    let bundle = m.operator;
    if (!bundle) {
      bundle = operators.get(m.operatorDigest.toString('hex'));
      if (!bundle) refuse('operator-unknown', 'send the operator attestation inline once', ['operator']);
    }
    ctx.operator = operatorOf(bundle, m.agentId, jkt, now);
    if (m.operator) { if (operators.size >= 10000) operators.clear(); operators.set(sha256(bundle).toString('hex'), bundle); }
    // From here the request is known to come from this agent, attested by an accepted operator, whatever happens next.
    ctx.identified = true;

    // Step 5 — revocation (5.2)
    if (await isRevoked(m.agentId) || await isRevoked(ctx.operator)) refuse('revoked');
    ctx.level = 1;
    if (edgeOnly) return;

    ctx.intent = m.intent ?? null;
    // 5.4 b: the action, as the relying party qualifies it, corresponds to the declared intent.
    if (m.intent !== undefined && m.intent !== action.intent) refuse('intent-mismatch');
    if (ctx.claimed < 2) return;

    // Steps 6 to 8 — mandate, principal, intent (L2 and above)
    if ((!m.mandate && !m.mandateDigest) || (!m.principal && !m.principalDigest) || !m.intent) refuse('malformed', 'level 2 and above needs mandate, principal and intent');
    // By digest: the value this relying party already holds, if it holds it and it hashes to the digest. It is then
    // verified exactly as if it had arrived inline: a held value earns no trust by being held.
    const heldValue = async (kind, digest) => {
      if (digest.length !== 32) refuse('malformed', `the ${kind} digest is not a SHA-256 digest`);
      const text = await heldStore.get(kind, digest.toString('hex'), now);
      return isStr(text) && sha256(text).equals(digest) ? text : null;
    };
    const mandateText = m.mandate ?? await heldValue('mandate', m.mandateDigest);
    const principalText = m.principal ?? await heldValue('principal', m.principalDigest);
    // Both are looked up before refusing, so that the hint names every member to resend and one retry is enough.
    const unknown = [...(mandateText == null ? ['mandate'] : []), ...(principalText == null ? ['principal'] : [])];
    if (unknown.length) refuse(`${unknown[0]}-unknown`, `send inline once: ${unknown.join(', ')}`, unknown);
    const chain = mandateChain(mandateText, now), mandate = chain.at(-1);
    // A mandate its principal (or a holder up the chain) has revoked is refused, and so is every mandate derived from it.
    for (const x of chain) if (await isRevoked(mandateRevocationId(x.iss, x.jti))) refuse('revoked', 'mandate revoked');
    if (mandate.sub !== m.agentId) refuse('mandate-invalid', 'mandate names another agent');
    if (mandate.cnf.jkt !== jkt) refuse('mandate-invalid', 'mandate is bound to another key');
    if (mandate.aud !== origin) refuse('wrong-audience');
    const proof = token(principalText, TYPES.principal, 'principal-invalid');
    if (!issuers.has(proof.iss)) refuse('principal-invalid', 'issuer not accepted');
    if (proof.sub !== mandate.principal || proof.attr !== 'verified-principal') refuse('principal-invalid', 'proof is not about the principal of the mandate');
    if (proof.aud !== origin) refuse('principal-invalid', 'proof issued for another relying party');
    if (!isInt(proof.exp) || now > proof.exp) refuse('principal-invalid', 'proof expired');
    // Both verified for this agent and this relying party: they are kept, until they expire, so that the agent may
    // designate them by digest from now on. What the rest of the request does (its amount, its payee) plays no part.
    if (m.mandate) await heldStore.put('mandate', sha256(m.mandate).toString('hex'), m.mandate, Math.min(...chain.map((x) => x.exp)));
    if (m.principal) await heldStore.put('principal', sha256(m.principal).toString('hex'), m.principal, proof.exp);
    const entry = mandate.scope.find((x) => x.intent === m.intent);
    if (!entry) refuse('out-of-scope'); // 5.4 a
    if (entry.maxAmount != null) { // 5.4 c
      if (!isInt(action.amount) || action.amount < 0) refuse('limit-unverifiable', 'the mandate sets a limit and the action has no amount');
      if (action.currency !== entry.currency || action.amount > entry.maxAmount) refuse('limit-exceeded');
    }
    if (entry.payees != null) { // 5.4 c: the payee, as the relying party itself qualifies it, is one the principal named
      if (!isStr(action.payee) || action.payee === '') refuse('limit-unverifiable', 'the mandate names payees and the action has none');
      if (!entry.payees.includes(action.payee)) refuse('payee-not-allowed');
    }
    // What accepting this action will consume, on every mandate of the chain (5.3).
    ctx.consumption = chain.map((x) => ({ jti: x.jti, use: x.use, intent: m.intent, amount: action.amount ?? 0, max: x.scope.find((y) => y.intent === m.intent)?.maxAmount ?? null, exp: x.exp }));
    ctx.level = Math.min(ctx.claimed, MAX_LEVEL);
  }

  // ---------------------------------------------------------------- HTTP (clause 6)

  function parseSignature(headers, tag, body) {
    let sigInputs, sigs;
    try { sigInputs = parseDictionary(headers['signature-input'] ?? ''); sigs = parseDictionary(headers['signature'] ?? ''); } catch (e) { if (e instanceof SfError) refuse('malformed', e.message); throw e; }
    const [label, input] = [...sigInputs].find(([, x]) => x.items && x.params.tag === tag) ?? [];
    if (!input) refuse('malformed', `no signature with tag "${tag}"`);
    const sig = sigs.get(label)?.value;
    if (!Buffer.isBuffer(sig)) refuse('malformed', 'signature value absent');
    const components = input.items.map((it) => it.value);
    if (!components.every((c) => typeof c === 'string' && SUPPORTED_COMPONENTS.includes(c)) || new Set(components).size !== components.length) refuse('malformed', 'unsupported or repeated covered component');
    if (body.length && !components.includes('content-digest')) refuse('not-covered', 'content-digest');
    const { created, expires, nonce, keyid, alg } = input.params;
    if (!isInt(created) || !isInt(expires) || !isStr(keyid)) refuse('malformed', 'signature parameters');
    if (alg !== undefined && alg !== 'ed25519') refuse('unsupported-algorithm', String(alg));
    return { input, sig, components, created, expires, nonce, keyid };
  }

  function checkSignature(request, headers, body, s, key) {
    if (s.components.includes('content-digest') && headers['content-digest'] !== contentDigest(body)) refuse('bad-digest');
    const target = request.url.startsWith('/') ? origin + request.url : request.url;
    if (target !== origin && !target.startsWith(origin + '/') && !target.startsWith(origin + '?')) refuse('wrong-target');
    let base;
    try { base = signatureBase({ method: request.method, targetUri: target, headers, components: s.components, paramsRaw: s.input.raw }); } catch (e) { refuse('malformed', e.message); }
    if (!edVerify(key, base, s.sig)) refuse('bad-signature');
  }

  async function checkHttp(request, headers, body, now, action, ctx, edgeOnly) {
    // Step 1 — syntax, size and version (6.1, 6.2)
    if (headers['agent-trust'].length > MAX_HEADER) refuse('too-large');
    let dict;
    try { dict = parseDictionary(headers['agent-trust'], { rejectDuplicates: true }); } catch (e) { if (e instanceof SfError) refuse('malformed', e.message); throw e; }
    const get = (name, kind) => {
      const x = dict.get(name);
      if (!x) return undefined;
      const v = x.value;
      const ok = kind === 'string' ? isStr(v) : kind === 'int' ? isInt(v) : kind === 'bytes' ? Buffer.isBuffer(v) : kind === 'token' ? isStr(v?.token)
        : kind === 'byteslist' ? Array.isArray(x.items) && x.items.length > 0 && x.items.length <= 16 && x.items.every((i) => Buffer.isBuffer(i.value)) : false;
      if ((kind !== 'byteslist' && x.items) || !ok) refuse('malformed', `member ${name} has the wrong type`);
      return kind === 'byteslist' ? x.items.map((i) => i.value) : kind === 'token' ? v.token : v;
    };
    const m = {
      version: get('atl-version', 'string'), agentId: get('agent-id', 'string'), level: get('trust-level', 'int'),
      operator: get('operator', 'string'), operatorDigest: get('operator-digest', 'bytes'),
      principal: get('principal', 'string'), mandate: get('mandate', 'string'), intent: get('intent', 'token'),
      principalDigest: get('principal-digest', 'bytes'), mandateDigest: get('mandate-digest', 'bytes'),
      provenance: (get('provenance', 'byteslist') ?? []).map((b) => b.toString('base64')),
    };
    checkMembers(m, ctx);
    ctx.requestDigest = sha256([headers['agent-trust'], headers['signature-input'] ?? '', headers['signature'] ?? ''].join('\n')).toString('base64');

    const s = parseSignature(headers, 'atl', body);
    for (const c of ['@method', '@target-uri', 'agent-trust']) if (!s.components.includes(c)) refuse('not-covered', c);
    const safe = ['GET', 'HEAD'].includes(String(request.method).toUpperCase());
    const stateless = statelessL1 && ctx.claimed === 1 && safe;
    if (!stateless && !isStr(s.nonce)) refuse('malformed', 'nonce required');

    // Step 2 — freshness (6.4)
    checkFreshness(s, now, stateless ? STATELESS_VALIDITY : MAX_VALIDITY);

    // Step 3 — agent signature (6.3)
    if (s.keyid.split('#')[0] !== m.agentId) refuse('bad-signature', 'keyid is not a verification method of the agent');
    let agentKey;
    try { agentKey = resolve(s.keyid); } catch (e) { refuse('unresolvable-agent', e.message); }
    checkSignature(request, headers, body, s, agentKey);
    // The nonce is recorded only once the signature has verified, so that forged requests cannot burn nonces.
    if (!stateless && !(await nonceStore.add(s.keyid, s.nonce, s.expires, now))) refuse('replay');
    await afterSignature(m, thumbprintOf(agentKey), now, action, ctx, edgeOnly);
  }

  /** A request signed under the IETF Web Bot Auth drafts, from a registered key, is an identified agent: level L1. */
  async function checkWebBotAuth(request, headers, body, now, ctx) {
    const s = parseSignature(headers, 'web-bot-auth', body);
    if (!s.components.includes('@authority')) refuse('not-covered', '@authority');
    if (!s.components.includes('signature-agent')) refuse('not-covered', 'signature-agent');
    checkFreshness(s, now, MAX_VALIDITY);
    const entry = await webBotAuth.resolveKey(s.keyid, headers['signature-agent']);
    if (!entry) refuse('untrusted-operator', 'key not registered');
    checkSignature(request, headers, body, s, entry.publicKey);
    if (isStr(s.nonce) && !(await nonceStore.add(s.keyid, s.nonce, s.expires, now))) refuse('replay');
    ctx.agent = headers['signature-agent']; ctx.operator = entry.operator; ctx.identified = true;
    if (await isRevoked(ctx.agent) || await isRevoked(ctx.operator)) refuse('revoked');
    ctx.claimed = 1; ctx.level = 1; ctx.via = 'web-bot-auth';
  }

  // ---------------------------------------------------------------- MCP (Annex G)

  async function checkMcp(message, now, action, ctx) {
    const at = message.params._meta?.agentTrust;
    if (!at || typeof at !== 'object' || Array.isArray(at)) return; // no ATL members: an anonymous call, level L0
    ctx.via = 'atl-mcp';
    if (JSON.stringify(at).length > MAX_HEADER) refuse('too-large');
    const str = (k) => { const v = at[k]; if (v !== undefined && !isStr(v)) refuse('malformed', `member ${k} has the wrong type`); return v; };
    const b64 = (k, len) => { const v = str(k); if (v === undefined) return undefined; if (!B64U.test(v)) refuse('malformed', `member ${k} is not base64url`); const b = Buffer.from(v, 'base64url'); if (len && b.length !== len) refuse('malformed', `member ${k} has the wrong length`); return b; };
    if (at.provenance !== undefined && (!Array.isArray(at.provenance) || at.provenance.length === 0 || at.provenance.length > 16 || !at.provenance.every((p) => isStr(p) && B64U.test(p)))) refuse('malformed', 'member provenance');
    const m = {
      version: str('atlVersion'), agentId: str('agentId'), level: at.trustLevel,
      operator: str('operator'), operatorDigest: b64('operatorDigest', 32),
      principal: str('principal'), mandate: str('mandate'), intent: str('intent'),
      principalDigest: b64('principalDigest', 32), mandateDigest: b64('mandateDigest', 32),
      provenance: (at.provenance ?? []).map((p) => Buffer.from(p, 'base64url').toString('base64')),
    };
    checkMembers(m, ctx);
    ctx.requestDigest = sha256(canonicalize({ method: message.method, params: message.params })).toString('base64');
    if (!isStr(at.nonce)) refuse('malformed', 'nonce required');
    const sig = b64('signature', 64);
    if (!sig) refuse('malformed', 'signature absent');

    // Step 2 — freshness (6.4)
    checkFreshness(at, now, MAX_VALIDITY);
    // Step 3 — signature over the JCS of method, tool, audience and members; the arguments are covered by their digest
    let agentKey;
    try { agentKey = resolve(m.agentId); } catch (e) { refuse('unresolvable-agent', e.message); }
    if (at.argumentsDigest !== argumentsDigest(message.params.arguments)) refuse('bad-digest');
    let input;
    try { input = mcpSigningInput({ tool: message.params.name, audience: origin, agentTrust: at }); } catch (e) { refuse('malformed', e.message); }
    if (!edVerify(agentKey, input, sig)) refuse('bad-signature');
    if (!(await nonceStore.add(m.agentId + '#mcp', at.nonce, at.expires, now))) refuse('replay');
    await afterSignature(m, thumbprintOf(agentKey), now, action, ctx, false);
  }

  // ---------------------------------------------------------------- decision

  async function decide(ctx, action, refusal, now) {
    const rule = policy[action.intent] ?? policy['*'];
    let spendId = null;
    const result = { decision: 'refuse', level: ctx.level, reason: null, required: null, intent: action.intent ?? null, agent: ctx.agent ?? null, operator: ctx.operator ?? null, limits: null, receipt: null, via: ctx.via ?? null };
    // `agent` and `operator` are what the request CLAIMS. `identified` says the claim was verified (signature and operator
    // attestation), and stays true when the request is refused afterwards, for example for a revoked agent or a bad mandate.
    result.identified = ctx.identified === true;
    // Unlike `reason`, this may be relayed to the agent: it names what to send inline, not which verification failed.
    result.inline = inlineHint && refusal?.inline?.length ? [...refusal.inline] : null;
    if (refusal) { result.level = 0; result.reason = refusal.code; result.detail = refusal.message; }
    else if (!rule || !isInt(rule.minLevel)) result.reason = 'no-policy';
    else if (ctx.level < rule.minLevel) { result.reason = 'insufficient-level'; result.required = rule.minLevel; }
    // Everything else passed: only now is the mandate spent, all mandates of the chain or none (5.3).
    else if (ctx.consumption && !(await mandateStore.consume(ctx.consumption, now, (spendId = canRelease ? randomBytes(16).toString('hex') : null)))) { result.level = 0; result.reason = 'mandate-exhausted'; }
    else if (rule.confirm) result.decision = 'confirm';
    else if (rule.limits) { result.decision = 'accept-with-limits'; result.limits = rule.limits; }
    else result.decision = 'accept';
    // Any decision other than a refusal got past the spend above: remember what it cost, so that it can be given back.
    if (ctx.consumption && result.decision !== 'refuse') result[SPENT] = { id: spendId, entries: ctx.consumption };
    // 8.3: a signed receipt for every accepted or confirmation-pending request at L2 or above.
    if (identity && ctx.claimed >= 2 && ctx.requestDigest && (result.decision !== 'refuse' || receiptOnRefuse)) {
      result.receipt = signToken(TYPES.receipt, { request: ctx.requestDigest, decision: result.decision, level: result.level, time: now, prev: ctx.provenance ?? [] }, identity);
    }
    return result;
  }

  /** request: { method, url (path or absolute), headers, body? }. Returns the decision of clause 8.2. */
  async function verify(request) {
    const headers = normalizeHeaders(request.headers);
    const body = request.body == null ? Buffer.alloc(0) : Buffer.from(request.body);
    const now = clock();
    const action = classify(request) ?? {};
    const ctx = { claimed: 0, level: 0 }; let refusal = null;
    // 7.3: an absent header is L0; a header that is present and does not verify is refused, never downgraded to L0.
    try {
      if ('agent-trust' in headers) { ctx.via = 'atl'; await checkHttp(request, headers, body, now, action, ctx, false); }
      else if (webBotAuth && 'signature-agent' in headers) await checkWebBotAuth(request, headers, body, now, ctx);
    } catch (e) { if (!(e instanceof Refusal)) throw e; refusal = e; }
    return decide(ctx, action, refusal, now);
  }

  /**
   * message: a JSON-RPC "tools/call" request object. Returns the decision of clause 8.2; when it carries a receipt, the
   * MCP server returns it in result._meta.agentTrustReceipt.
   */
  async function verifyToolCall(message) {
    const now = clock(), ctx = { claimed: 0, level: 0 }; let refusal = null, action = {};
    try {
      if (!message || typeof message !== 'object' || message.method !== MCP_METHOD || !message.params || typeof message.params !== 'object') refuse('malformed', 'not a tools/call request');
      const { name, arguments: args } = message.params;
      if (!isStr(name) || (args !== undefined && (typeof args !== 'object' || args === null || Array.isArray(args)))) refuse('malformed', 'tool name or arguments');
      action = classify({ kind: 'mcp', name, arguments: args ?? {}, message }) ?? {};
      await checkMcp(message, now, action, ctx);
    } catch (e) { if (!(e instanceof Refusal)) throw e; refusal = e; }
    return decide(ctx, action, refusal, now);
  }

  /**
   * Steps 1 to 5 only (Annex F, edge): { decision: 'pass' | 'refuse', level (0 or 1), reason, identified, agent, operator, via }.
   * A request with no header passes at L0. A header that does not verify is refused, never passed as L0 (7.3).
   */
  async function verifyEdge(request) {
    const headers = normalizeHeaders(request.headers);
    const body = request.body == null ? Buffer.alloc(0) : Buffer.from(request.body);
    const now = clock(), ctx = { claimed: 0, level: 0 }; let refusal = null;
    try {
      if ('agent-trust' in headers) { ctx.via = 'atl'; await checkHttp(request, headers, body, now, {}, ctx, true); }
      else if (webBotAuth && 'signature-agent' in headers) await checkWebBotAuth(request, headers, body, now, ctx);
    } catch (e) { if (!(e instanceof Refusal)) throw e; refusal = e; }
    // The hint is present only when there is one: the shape of an edge result is otherwise what it was in Draft 0.4.
    return { ...(inlineHint && refusal?.inline?.length ? { inline: [...refusal.inline] } : {}), decision: refusal ? 'refuse' : 'pass', level: refusal ? 0 : ctx.level, reason: refusal?.code ?? null, claimed: ctx.claimed, identified: ctx.identified === true, agent: ctx.agent ?? null, operator: ctx.operator ?? null, via: ctx.via ?? null };
  }

  /**
   * Gives back what accepting `result` spent on its mandate. Step 10 spends before the action runs; when the relying party
   * KNOWS the action did not take place (it refused it itself, it could not start it, a confirmation was required and none
   * was obtained), it calls this. A request that may have been carried out stays spent: giving a budget back for an action
   * that did happen is the worse error. Resolves to false when there was nothing to give back or it was already given back.
   */
  async function release(result) {
    const spent = result?.[SPENT];
    if (!spent) return false;
    if (!canRelease || spent.id == null) throw new Error('the mandate store does not implement release');
    return (await mandateStore.release(spent.id, spent.entries, clock())) === true;
  }

  /** The machine-readable policy that 7.2 a) asks the relying party to publish. */
  const policyDocument = () => ({ 'atl-version': ATL_VERSION, origin, 'max-level': MAX_LEVEL, actions: Object.fromEntries(Object.entries(policy).map(([k, r]) => [k, { 'min-level': r.minLevel, confirm: !!r.confirm }])) });

  /** Makes an operator bundle known in advance, so that agents may refer to it by digest from their first request. */
  const learnOperator = (bundle) => { const d = sha256(bundle).toString('hex'); operators.set(d, bundle); return d; };

  return { verify, verifyToolCall, verifyEdge, policyDocument, learnOperator, release };
}

async function readBody(req, max) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > max) throw new Refusal('too-large'); chunks.push(c); }
  return Buffer.concat(chunks);
}

/**
 * Middleware for Node's http server and for Express-style frameworks.
 * On acceptance it sets req.atl (the result) and req.rawBody, then calls next().
 * onConfirm(req, res, result) handles the "confirm" decision; without it the middleware answers 202 and does not call next().
 * POLICY_PATH is a provisional location: the specification does not yet say where the policy is published.
 */
export const POLICY_PATH = '/.well-known/atl-policy';
export function middleware(verifier, { onConfirm, maxBody = 1 << 20 } = {}) {
  return async function atl(req, res, next) {
    const send = (status, obj, extra = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...extra }); res.end(JSON.stringify(obj)); };
    try {
      if (req.method === 'GET' && req.url === POLICY_PATH) return send(200, verifier.policyDocument());
      const body = Buffer.isBuffer(req.body) ? req.body : await readBody(req, maxBody);
      const result = await verifier.verify({ method: req.method, url: req.url, headers: req.headers, body });
      if (result.receipt) res.setHeader('Agent-Trust-Receipt', `"${result.receipt}"`);
      if (result.decision === 'refuse') {
        // 8.2: say which level is required; do not say which verification failed.
        return send(403, { error: 'refused' }, { ...(result.required != null ? { 'Agent-Trust-Required': `level=${result.required}` } : {}), ...(result.inline ? { [INLINE_HEADER]: result.inline.join(', ') } : {}) });
      }
      req.atl = result; req.rawBody = body;
      // What the application calls when it knows the action did not take place: the mandate's spend is given back.
      req.atlRelease = () => verifier.release(result);
      if (result.decision === 'confirm') {
        if (onConfirm) return onConfirm(req, res, result);
        // No confirmation channel: nothing will run, so nothing stays spent.
        const released = await verifier.release(result);
        return send(202, { status: 'confirmation-required' }, released ? { 'Agent-Trust-Released': '?1' } : {});
      }
      return next();
    } catch (e) {
      if (e instanceof Refusal) return send(e.code === 'too-large' ? 413 : 403, { error: 'refused' });
      return next ? next(e) : send(500, { error: 'internal' });
    }
  };
}

/**
 * The JSON-RPC answer an MCP server gives when a tool call is not accepted. The code is in the range JSON-RPC leaves to
 * applications. As for HTTP, it says which level is required and never which verification failed.
 */
export const MCP_REFUSED = -32001;

/**
 * The statement that an action did NOT take place, and the acknowledgement that its spend was given back, as they travel
 * inside a JSON-RPC answer (proposed for Draft 0.5). META_ACTION is the SERVER's: in result._meta of a result, or in
 * error.data of an error, with the value NOT_PERFORMED. META_RELEASED is the RELYING PARTY's, set to true in the same place.
 * Over HTTP the same two are the headers Atl-Action: not-performed and Agent-Trust-Released: ?1.
 */
export const NOT_PERFORMED = 'not-performed', META_ACTION = 'agentTrustAction', META_RELEASED = 'agentTrustReleased';

/**
 * Whether a JSON-RPC answer carries the server's own statement that it did not carry the call out. An answer that is
 * merely an error (a JSON-RPC error, a result with isError) says nothing: the tool may have failed after acting.
 */
export function answerNotPerformed(answer) {
  if (answer?.result && typeof answer.result === 'object') return answer.result._meta?.[META_ACTION] === NOT_PERFORMED;
  if (answer?.error && typeof answer.error === 'object') return answer.error.data !== null && typeof answer.error.data === 'object' && answer.error.data[META_ACTION] === NOT_PERFORMED;
  return false;
}

/**
 * The outcomes a relying party can observe for an action it accepted, and whether each gives the spend back. This table
 * IS the rule of the proposal: only what is KNOWN not to have taken place is given back.
 */
export const OUTCOMES = Object.freeze({
  performed: false, // it ran
  'not-sent': true, // the relying party could not deliver the request to what performs it
  'not-performed': true, // what performs it said, itself, that it did not
  'confirmation-unavailable': true, // a confirmation was required and none could be obtained: the relying party stopped it
  'unknown-error': false, // an error with no statement: it may have run
  'timeout': false, // delivered, no answer: it may have run
});
export const releasesOn = (outcome) => { if (!(outcome in OUTCOMES)) throw new Error('unknown outcome: ' + outcome); return OUTCOMES[outcome]; };
export function mcpRefusal(id, result) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code: MCP_REFUSED, message: result.decision === 'confirm' ? 'confirmation-required' : 'refused', ...(result.required != null || result.inline ? { data: { ...(result.required != null ? { requiredLevel: result.required } : {}), ...(result.inline ? { inline: result.inline } : {}) } } : {}) } };
}
