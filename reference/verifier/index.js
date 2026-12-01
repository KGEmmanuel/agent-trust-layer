// ATL reference verifier for a relying party: the verification procedure of clause 8 of the specification,
// for trust levels L0 to L2. Levels L3 and L4 are not implemented: a request claiming them is evaluated as L2 at most.
import { parseDictionary, SfError } from '../core/sf.js';
import { resolveDidKey, verify as edVerify, sha256 } from '../core/keys.js';
import { contentDigest, normalizeHeaders, signatureBase, SUPPORTED_COMPONENTS } from '../core/httpsig.js';
import { signToken, verifyToken, TokenError } from '../core/token.js';
import { TYPES } from '../core/issue.js';

export const ATL_VERSION = '0.2';
export const MAX_VALIDITY = 300; // seconds between created and expires (6.4)
export const MAX_SKEW = 60; // tolerance for a creation time in the future (6.4)
export const MAX_CHAIN = 8; // longest chain of derived mandates this verifier follows
export const MAX_LEVEL = 2; // highest level this implementation can establish

/** A verification that failed. `code` is for the relying party's own logs; it is not sent to the client (8.2). */
export class Refusal extends Error {
  constructor(code, detail) { super(detail ? `${code}: ${detail}` : code); this.code = code; }
}
const refuse = (code, detail) => { throw new Refusal(code, detail); };
const isInt = (n) => Number.isInteger(n);
const isStr = (s) => typeof s === 'string' && s.length > 0;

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
 * options:
 *   origin            this relying party's origin, e.g. "https://hotel.example" (used for @target-uri and for the mandate audience)
 *   trustAnchors      DIDs of the trust anchors this relying party accepts
 *   minAnchors        number of distinct accepted anchors an operator needs (default 1; 7.3 recommends 2 at L3 and above)
 *   principalIssuers  DIDs of the services whose principal proofs this relying party accepts
 *   policy            { [intent]: { minLevel, confirm?, limits? }, '*': fallback }  (7.2)
 *   classify          (request) => { intent, amount?, currency? }: how the relying party ITSELF qualifies the action (5.4 b)
 *   isRevoked         async (did) => boolean, for agents and operators (5.2)
 *   identity          this relying party's key, to sign receipts (8.3); without it no receipt is issued
 *   nonceStore, now, resolve   replaceable parts
 */
export function createVerifier(options) {
  const {
    origin, trustAnchors = [], minAnchors = 1, principalIssuers = [], policy = {}, classify,
    isRevoked = async () => false, identity = null, nonceStore = memoryNonceStore(),
    now: clock = () => Math.floor(Date.now() / 1000), resolve = resolveDidKey,
  } = options;
  if (!/^https?:\/\/[^/\s]+$/.test(origin ?? '')) throw new Error('origin must be scheme://host[:port] without a path');
  if (typeof classify !== 'function') throw new Error('classify is required: the relying party qualifies each action itself (5.4 b)');
  const anchors = new Set(trustAnchors), issuers = new Set(principalIssuers);

  const token = (text, type, code) => {
    let p;
    try { p = verifyToken(text, resolve); } catch (e) { if (e instanceof TokenError) refuse(code, e.message); throw e; }
    if (p.type !== type) refuse(code, `token type is ${p.type}`);
    return p;
  };

  function mandateChain(text, now, n = 0) {
    if (n >= MAX_CHAIN) refuse('mandate-invalid', 'derivation chain too long');
    const m = token(text, TYPES.mandate, 'mandate-invalid');
    const shapeOk = isStr(m.agent) && Array.isArray(m.scope) && m.scope.length > 0
      && m.scope.every((s) => s && isStr(s.intent) && (s.maxAmount == null || (isInt(s.maxAmount) && s.maxAmount >= 0 && isStr(s.currency))))
      && Array.isArray(m.audience) && m.audience.every(isStr) && isInt(m.nbf) && isInt(m.exp) && isInt(m.depth ?? 0) && (m.depth ?? 0) >= 0;
    if (!shapeOk) refuse('mandate-invalid', 'missing or malformed term');
    m.depth ??= 0;
    if (now < m.nbf || now > m.exp) refuse('mandate-expired');
    if (m.parent === undefined) return { ...m, principal: m.iss };
    const parent = mandateChain(m.parent, now, n + 1);
    if (m.iss !== parent.agent) refuse('mandate-invalid', 'derived mandate not issued by the holder of its parent');
    if (parent.depth <= 0 || m.depth >= parent.depth) refuse('mandate-widened', 'sub-delegation depth');
    if (m.nbf < parent.nbf || m.exp > parent.exp) refuse('mandate-widened', 'validity period');
    if (!m.audience.every((a) => parent.audience.includes(a))) refuse('mandate-widened', 'audience');
    for (const s of m.scope) {
      const p = parent.scope.find((x) => x.intent === s.intent);
      if (!p) refuse('mandate-widened', `intent ${s.intent}`);
      if (p.maxAmount != null && (s.maxAmount == null || s.maxAmount > p.maxAmount || s.currency !== p.currency)) refuse('mandate-widened', `limit of ${s.intent}`);
    }
    return { ...m, principal: parent.principal };
  }

  async function checkHeader(request, headers, body, now, action, ctx) {

    // Step 1 — syntax and version (6.1, 6.2)
    let dict, sigInputs, sigs;
    try {
      dict = parseDictionary(headers['agent-trust'], { rejectDuplicates: true });
      sigInputs = parseDictionary(headers['signature-input'] ?? '');
      sigs = parseDictionary(headers['signature'] ?? '');
    } catch (e) { if (e instanceof SfError) refuse('malformed', e.message); throw e; }
    const get = (name, kind) => {
      const m = dict.get(name);
      if (!m) return undefined;
      const v = m.value;
      const ok = kind === 'string' ? typeof v === 'string' : kind === 'int' ? isInt(v) : kind === 'bytes' ? Buffer.isBuffer(v) : kind === 'token' ? isStr(v?.token) : false;
      if (m.items || !ok) refuse('malformed', `member ${name} has the wrong type`);
      return m;
    };
    const version = get('atl-version', 'string')?.value, agentId = get('agent-id', 'string')?.value;
    const operatorM = get('operator', 'bytes'), levelM = get('trust-level', 'int');
    if (!version || !agentId || !operatorM || !levelM) refuse('malformed', 'a required member is absent');
    if (version !== ATL_VERSION) refuse('unsupported-version', version);
    if (levelM.value < 1 || levelM.value > 4) refuse('malformed', 'trust-level out of range');
    ctx.claimed = levelM.value; ctx.agent = agentId;
    const principalM = get('principal', 'bytes'), mandateM = get('mandate', 'bytes'), intentM = get('intent', 'token'), provenanceM = get('provenance', 'bytes');
    ctx.provenance = provenanceM ? provenanceM.value.toString('base64') : null;
    ctx.requestDigest = sha256([headers['agent-trust'], headers['signature-input'] ?? '', headers['signature'] ?? ''].join('\n')).toString('base64');

    const [label, input] = [...sigInputs].find(([, m]) => m.items && m.params.tag === 'atl') ?? [];
    if (!input) refuse('malformed', 'no signature with tag "atl"');
    const sig = sigs.get(label)?.value;
    if (!Buffer.isBuffer(sig)) refuse('malformed', 'signature value absent');
    const components = input.items.map((it) => it.value);
    if (!components.every((c) => typeof c === 'string' && SUPPORTED_COMPONENTS.includes(c)) || new Set(components).size !== components.length) refuse('malformed', 'unsupported or repeated covered component');
    for (const c of ['@method', '@target-uri', 'agent-trust']) if (!components.includes(c)) refuse('not-covered', c);
    if (body.length && !components.includes('content-digest')) refuse('not-covered', 'content-digest');
    const { created, expires, nonce, keyid, alg } = input.params;
    if (!isInt(created) || !isInt(expires) || !isStr(nonce) || !isStr(keyid)) refuse('malformed', 'signature parameters');
    if (alg !== undefined && alg !== 'ed25519') refuse('unsupported-algorithm', String(alg));

    // Step 2 — freshness (6.4)
    if (expires <= created || expires - created > MAX_VALIDITY) refuse('stale', 'validity interval');
    if (now > expires) refuse('stale', 'expired');
    if (created > now + MAX_SKEW) refuse('stale', 'created in the future');

    // Step 3 — agent signature (6.3)
    if (keyid.split('#')[0] !== agentId) refuse('bad-signature', 'keyid is not a verification method of the agent');
    let agentKey;
    try { agentKey = resolve(keyid); } catch (e) { refuse('unresolvable-agent', e.message); }
    if (components.includes('content-digest') && headers['content-digest'] !== contentDigest(body)) refuse('bad-digest');
    const path = request.url.startsWith('/') ? origin + request.url : request.url;
    if (path !== origin && !path.startsWith(origin + '/') && !path.startsWith(origin + '?')) refuse('wrong-target');
    let base;
    try { base = signatureBase({ method: request.method, targetUri: path, headers, components, paramsRaw: input.raw }); } catch (e) { refuse('malformed', e.message); }
    if (!edVerify(agentKey, base, sig)) refuse('bad-signature');
    // The nonce is recorded only once the signature has verified, so that forged requests cannot burn nonces.
    if (!(await nonceStore.add(keyid, nonce, expires, now))) refuse('replay');

    // Step 4 — operator (5.2)
    let bundle;
    try { bundle = JSON.parse(operatorM.value.toString('utf8')); } catch { refuse('operator-invalid', 'bundle is not JSON'); }
    if (!bundle || !isStr(bundle.operator) || !Array.isArray(bundle.anchors)) refuse('operator-invalid', 'bundle shape');
    const att = token(bundle.operator, TYPES.operator, 'operator-invalid');
    if (att.agent !== agentId) refuse('operator-invalid', 'attestation is for another agent');
    if (!isInt(att.exp) || now > att.exp) refuse('operator-invalid', 'attestation expired');
    ctx.operator = att.iss;
    const accepted = new Set();
    for (const a of bundle.anchors.slice(0, 16)) {
      let p;
      try { p = verifyToken(a, resolve); } catch { continue; }
      if (p.type === TYPES.anchor && p.operator === att.iss && p.iss !== att.iss && anchors.has(p.iss) && isInt(p.exp) && now <= p.exp) accepted.add(p.iss);
    }
    if (accepted.size < minAnchors) refuse('untrusted-operator');
    // From here the request is known to come from this agent, attested by an accepted operator, whatever happens next.
    ctx.identified = true;

    // Step 5 — revocation (5.2)
    if (await isRevoked(agentId) || await isRevoked(att.iss)) refuse('revoked');
    ctx.level = 1;

    const declared = intentM?.value.token;
    ctx.intent = declared ?? null;
    // 5.4 b: the action, as the relying party qualifies it, corresponds to the declared intent.
    if (declared !== undefined && declared !== action.intent) refuse('intent-mismatch');
    if (ctx.claimed < 2) return ctx;

    // Steps 6 to 8 — mandate, principal, intent (L2 and above)
    if (!mandateM || !principalM || !intentM) refuse('malformed', 'level 2 and above needs mandate, principal and intent');
    const mandate = mandateChain(mandateM.value.toString('utf8'), now);
    if (mandate.agent !== agentId) refuse('mandate-invalid', 'mandate names another agent');
    if (!mandate.audience.includes(origin)) refuse('wrong-audience');
    const proof = token(principalM.value.toString('utf8'), TYPES.principal, 'principal-invalid');
    if (!issuers.has(proof.iss)) refuse('principal-invalid', 'issuer not accepted');
    if (proof.sub !== mandate.principal || proof.attr !== 'verified-principal') refuse('principal-invalid', 'proof is not about the principal of the mandate');
    if (proof.aud !== origin) refuse('principal-invalid', 'proof issued for another relying party');
    if (!isInt(proof.exp) || now > proof.exp) refuse('principal-invalid', 'proof expired');
    const entry = mandate.scope.find((s) => s.intent === declared);
    if (!entry) refuse('out-of-scope'); // 5.4 a
    if (entry.maxAmount != null) { // 5.4 c
      if (!isInt(action.amount)) refuse('limit-unverifiable', 'the mandate sets a limit and the action has no amount');
      if (action.currency !== entry.currency || action.amount > entry.maxAmount) refuse('limit-exceeded');
    }
    ctx.level = Math.min(ctx.claimed, MAX_LEVEL);
    return ctx;
  }

  /** request: { method, url (path or absolute), headers, body? }. Returns the decision of clause 8.2. */
  async function verify(request) {
    const headers = normalizeHeaders(request.headers);
    const body = request.body == null ? Buffer.alloc(0) : Buffer.from(request.body);
    const now = clock();
    const action = classify(request) ?? {};
    const rule = policy[action.intent] ?? policy['*'];
    const ctx = { claimed: 0, level: 0 }; let refusal = null;
    // 7.3: an absent header is L0; a header that is present and does not verify is refused, never downgraded to L0.
    if ('agent-trust' in headers) {
      try { await checkHeader(request, headers, body, now, action, ctx); } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        refusal = e;
      }
    }
    const result = { decision: 'refuse', level: ctx.level, reason: null, required: null, intent: action.intent ?? null, agent: ctx.agent ?? null, operator: ctx.operator ?? null, limits: null, receipt: null };
    // `agent` and `operator` are what the header CLAIMS. `identified` says the claim was verified (signature and operator
    // attestation), and stays true when the request is refused afterwards, for example for a revoked agent or a bad mandate.
    result.identified = ctx.identified === true;
    if (refusal) { result.level = 0; result.reason = refusal.code; result.detail = refusal.message; }
    else if (!rule || !isInt(rule.minLevel)) result.reason = 'no-policy';
    else if (ctx.level < rule.minLevel) { result.reason = 'insufficient-level'; result.required = rule.minLevel; }
    else if (rule.confirm) result.decision = 'confirm';
    else if (rule.limits) { result.decision = 'accept-with-limits'; result.limits = rule.limits; }
    else result.decision = 'accept';
    // 8.3: a signed receipt for every request at L2 or above.
    if (identity && ctx.claimed >= 2 && ctx.requestDigest) {
      result.receipt = signToken({ type: TYPES.receipt, request: ctx.requestDigest, decision: result.decision, level: result.level, time: now, prev: ctx.provenance }, identity);
    }
    return result;
  }

  /** The machine-readable policy that 7.2 a) asks the relying party to publish. */
  const policyDocument = () => ({ 'atl-version': ATL_VERSION, origin, 'max-level': MAX_LEVEL, actions: Object.fromEntries(Object.entries(policy).map(([k, r]) => [k, { 'min-level': r.minLevel, confirm: !!r.confirm }])) });

  return { verify, policyDocument };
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
      if (result.receipt) res.setHeader('Agent-Trust-Receipt', `:${Buffer.from(result.receipt).toString('base64')}:`);
      if (result.decision === 'refuse') {
        // 8.2: say which level is required; do not say which verification failed.
        return send(403, { error: 'refused' }, result.required != null ? { 'Agent-Trust-Required': `level=${result.required}` } : {});
      }
      req.atl = result; req.rawBody = body;
      if (result.decision === 'confirm') return onConfirm ? onConfirm(req, res, result) : send(202, { status: 'confirmation-required' });
      return next();
    } catch (e) {
      if (e instanceof Refusal) return send(e.code === 'too-large' ? 413 : 403, { error: 'refused' });
      return next ? next(e) : send(500, { error: 'internal' });
    }
  };
}
