// Writes ../test-vectors/vectors.json. The output is deterministic: fixed test keys, fixed clock, fixed nonces.
// Each vector: a request as received by the relying party, how the relying party qualifies the action, and the expected decision.
// Each vector is checked by a verifier with no memory of the others; what depends on memory (replay, a mandate already
// spent, an operator known by its digest) is covered by the behaviour tests.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createAgent } from '../agent/index.js';
import { issueMandate, issueAnchorAttestation, operatorBundle, TYPES } from '../core/issue.js';
import { signToken } from '../core/token.js';
import { sign, testIdentity } from '../core/keys.js';
import { serializeInnerList } from '../core/sf.js';
import { signatureBase, normalizeHeaders } from '../core/httpsig.js';
import { scenario, NOW, ORIGIN, POLICY, DAY } from './scenario.js';
import { createPublicKey } from 'node:crypto';
import { resolveDid, verify as edVerify } from '../core/keys.js';
import { parseDictionary } from '../core/sf.js';
import { contentDigest } from '../core/httpsig.js';
import { canonicalize } from '../core/jcs.js';
import { argumentsDigest, mcpSigningInput } from '../core/mcp.js';
import { createVerifier, OUTCOMES, mandateRevocationId } from '../verifier/index.js';

/** Raw checks of one HTTP vector, independent of any decision: does the signature verify, does the digest match. */
function rawChecks(request, origin, wbaKeys) {
  const h = normalizeHeaders(request.headers ?? {});
  const body = request.body == null ? Buffer.alloc(0) : Buffer.from(request.body);
  const contentDigestValid = 'content-digest' in h ? h['content-digest'] === contentDigest(body) : null;
  let signatureValid = null;
  try {
    const inputs = parseDictionary(h['signature-input'] ?? ''), sigs = parseDictionary(h['signature'] ?? '');
    const [label, input] = [...inputs].find(([, x]) => x.items) ?? [];
    if (input) {
      const tag = input.params.tag, keyid = input.params.keyid;
      const key = tag === 'atl' ? resolveDid(keyid) : wbaKeys[keyid] ? createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: wbaKeys[keyid].x }, format: 'jwk' }) : null;
      if (key) {
        const base = signatureBase({ method: request.method, targetUri: origin + request.url, headers: h, components: input.items.map((i) => i.value), paramsRaw: input.raw });
        signatureValid = edVerify(key, base, sigs.get(label).value);
      }
    }
  } catch { signatureValid = null; }
  return { signatureValid, contentDigestValid };
}

/** A request signed the way the IETF Web Bot Auth drafts describe: tag "web-bot-auth", keyid = JWK thumbprint. */
export function signWebBotAuth(identity, request, { now = NOW, ttl = 60, nonce, signatureAgent = '"https://crawler.example"' } = {}) {
  const headers = normalizeHeaders({ ...request.headers, 'signature-agent': signatureAgent });
  const components = ['@authority', 'signature-agent'];
  const paramsRaw = serializeInnerList(components.map((c) => ({ value: c })), { created: now, expires: now + ttl, ...(nonce ? { nonce } : {}), keyid: identity.jkt, alg: 'ed25519', tag: 'web-bot-auth' });
  headers['signature-input'] = `sig1=${paramsRaw}`;
  headers['signature'] = `sig1=:${sign(identity.privateKey, signatureBase({ method: request.method, targetUri: request.url, headers, components, paramsRaw })).toString('base64')}:`;
  return { method: request.method, url: request.url, headers, body: null };
}

export function buildVectors() {
  const s = scenario();
  const vectors = [];
  const bookBody = JSON.stringify({ room: 'double', nights: 2, amount: 28000, currency: 'EUR' });
  const book = { intent: 'book', amount: 28000, currency: 'EUR' };
  const post = (path, body = bookBody) => ({ method: 'POST', url: ORIGIN + path, headers: { 'content-type': 'application/json' }, body });
  const add = (name, about, request, action, expect) => vectors.push({
    name, about, action,
    request: { method: request.method, url: request.url.replace(ORIGIN, ''), headers: request.headers ?? {}, body: request.body == null ? null : Buffer.from(request.body).toString('utf8') },
    expect: { decision: expect.decision, level: expect.level ?? 0, reason: expect.reason ?? null, required: expect.required ?? null },
  });
  const sign_ = (agent, request, o, name) => agent.signRequest(request, { now: NOW, nonce: 'vector-' + name, ...o });
  const l2 = (o = {}) => ({ level: 2, intent: { verb: 'book', params: { object: 'lodging' } }, mandate: s.mandate(), principal: s.proof(), ...o });
  const l2v = (name, about, o, action, expect, agent = s.agent, request = post('/reservations')) => add(name, about, sign_(agent, request, l2(o), name), action, expect);

  add('l0-read', 'No header: level L0, public reading is accepted', { method: 'GET', url: ORIGIN + '/rooms' }, { intent: 'read' }, { decision: 'accept' });
  add('l0-book', 'No header on an action that needs L2', post('/reservations'), book, { decision: 'refuse', reason: 'insufficient-level', required: 2 });
  add('l1-search', 'Identified agent searching', sign_(s.agent, { method: 'GET', url: ORIGIN + '/search?q=lyon' }, { level: 1, intent: { verb: 'search' } }, 'l1-search'), { intent: 'search' }, { decision: 'accept', level: 1 });
  add('l1-book', 'Identified agent without a mandate on an action that needs L2', sign_(s.agent, post('/reservations'), { level: 1, intent: { verb: 'book' } }, 'l1-book'), book, { decision: 'refuse', level: 1, reason: 'insufficient-level', required: 2 });
  l2v('l2-book', 'Mandated booking within the limit', {}, book, { decision: 'accept', level: 2 });
  l2v('l2-book-single-use', 'A single-use mandate, used once', { mandate: s.mandate({ use: 'single' }) }, book, { decision: 'accept', level: 2 });
  l2v('l2-book-provenance', 'A request that follows from two earlier records', { provenance: [Buffer.alloc(32, 1), Buffer.alloc(32, 2)] }, book, { decision: 'accept', level: 2 });
  l2v('l2-book-idempotency', 'An Idempotency-Key is sent and covered by the signature', { idempotencyKey: '9b2d8f14-6c3a-41e0-9e4f-8812a4c71b09' }, book, { decision: 'accept', level: 2 });
  l2v('l2-submit-limits', 'Policy applies volume limits', { intent: { verb: 'submit' } }, { intent: 'submit' }, { decision: 'accept-with-limits', level: 2 });
  l2v('l2-contact-confirm', 'Policy asks for a human confirmation', { intent: { verb: 'contact' } }, { intent: 'contact' }, { decision: 'confirm', level: 2 });
  l2v('l3-claimed-pay', 'Level 3 is claimed; this implementation establishes L2 at most', { level: 3, intent: { verb: 'pay' } }, { intent: 'pay', amount: 28000, currency: 'EUR' }, { decision: 'refuse', level: 2, reason: 'insufficient-level', required: 3 });

  const jwkId = testIdentity('agent-jwk', 'jwk');
  const jwkAgent = createAgent({ identity: jwkId, operator: s.bundleFor(jwkId.did) });
  l2v('l2-book-did-jwk', 'An agent identified by did:jwk', { mandate: s.mandate({ agent: jwkId.did }) }, book, { decision: 'accept', level: 2 }, jwkAgent);

  const tamperedBody = sign_(s.agent, post('/reservations'), l2(), 'tampered-body');
  tamperedBody.body = bookBody.replace('28000', '280');
  add('tampered-body', 'Body changed after signature', tamperedBody, book, { decision: 'refuse', reason: 'bad-digest' });
  const tamperedLevel = sign_(s.agent, { method: 'GET', url: ORIGIN + '/search?q=lyon' }, { level: 1, intent: { verb: 'search' } }, 'tampered-header');
  tamperedLevel.headers['agent-trust'] = tamperedLevel.headers['agent-trust'].replace('trust-level=1', 'trust-level=2');
  add('tampered-header', 'Header changed after signature: refused, not downgraded to L0', tamperedLevel, { intent: 'search' }, { decision: 'refuse', reason: 'bad-signature' });
  add('other-target', 'Signature made for another path', { ...sign_(s.agent, post('/reservations'), l2(), 'other-target'), url: ORIGIN + '/reservations/priority' }, book, { decision: 'refuse', reason: 'bad-signature' });
  add('expired', 'Signature older than its validity', s.agent.signRequest(post('/reservations'), { ...l2(), now: NOW - 400, nonce: 'vector-expired' }), book, { decision: 'refuse', reason: 'stale' });
  add('malformed', 'Header that does not parse', { method: 'GET', url: ORIGIN + '/rooms', headers: { 'agent-trust': 'atl-version="0.3",, agent-id' } }, { intent: 'read' }, { decision: 'refuse', reason: 'malformed' });
  const dup = sign_(s.agent, { method: 'GET', url: ORIGIN + '/rooms' }, { level: 1 }, 'duplicate');
  dup.headers['agent-trust'] += ', trust-level=1';
  add('duplicate-member', 'A member appears twice', dup, { intent: 'read' }, { decision: 'refuse', reason: 'malformed' });
  add('oversize', 'An Agent-Trust field above 8192 octets', { method: 'GET', url: ORIGIN + '/rooms', headers: { 'agent-trust': 'atl-version="0.3", agent-id="' + 'a'.repeat(8200) + '"' } }, { intent: 'read' }, { decision: 'refuse', reason: 'too-large' });
  const old = sign_(s.agent, { method: 'GET', url: ORIGIN + '/rooms' }, { level: 1 }, 'old-version');
  old.headers['agent-trust'] = old.headers['agent-trust'].replace('atl-version="0.3"', 'atl-version="0.2"');
  add('unsupported-version', 'A header of draft 0.2', old, { intent: 'read' }, { decision: 'refuse', reason: 'unsupported-version' });
  add('operator-by-digest-unknown', 'The operator is given by digest to a relying party that does not hold it', sign_(s.agent, { method: 'GET', url: ORIGIN + '/search' }, { level: 1, operatorByDigest: true }, 'by-digest'), { intent: 'search' }, { decision: 'refuse', reason: 'operator-unknown' });

  l2v('intent-mismatch', 'Declared intent "book", action qualified as "pay"', {}, { intent: 'pay', amount: 28000, currency: 'EUR' }, { decision: 'refuse', reason: 'intent-mismatch' });
  l2v('limit-exceeded', 'Amount above the limit of the mandate', {}, { intent: 'book', amount: 45000, currency: 'EUR' }, { decision: 'refuse', reason: 'limit-exceeded' });
  l2v('other-currency', 'Amount in another currency than the mandate', {}, { intent: 'book', amount: 28000, currency: 'USD' }, { decision: 'refuse', reason: 'limit-exceeded' });
  l2v('out-of-scope', 'Intent absent from the scope of the mandate', { mandate: s.mandate({ scope: [{ intent: 'contact' }] }) }, book, { decision: 'refuse', reason: 'out-of-scope' });
  l2v('wrong-audience', 'Mandate issued for another relying party', { mandate: s.mandate({ audience: 'https://other.example' }) }, book, { decision: 'refuse', reason: 'wrong-audience' });
  l2v('mandate-expired', 'Mandate past its validity period', { mandate: s.mandate({ nbf: NOW - 2 * DAY, exp: NOW - DAY }) }, book, { decision: 'refuse', reason: 'mandate-expired' });
  l2v('mandate-other-agent', 'Mandate granted to another agent', { mandate: s.mandate({ agent: s.id.subAgent.did }) }, book, { decision: 'refuse', reason: 'mandate-invalid' });
  // The mandate names this agent but is bound to another key: the name alone is not enough.
  l2v('mandate-other-key', 'Mandate naming this agent but bound to another key', { mandate: s.mandate({ cnf: { jkt: s.id.subAgent.jkt } }) }, book, { decision: 'refuse', reason: 'mandate-invalid' });
  const noUse = issueMandate(s.id.principal, { agent: s.id.agent.did, audience: ORIGIN, scope: [{ intent: 'book' }], nbf: NOW - 60, exp: NOW + 60, use: 'forever', jti: 'x' });
  l2v('mandate-unknown-use', 'Mandate whose way of use is not one the specification defines', { mandate: noUse }, book, { decision: 'refuse', reason: 'mandate-invalid' });
  l2v('principal-unknown-issuer', 'Principal proof from an issuer the relying party does not accept', { principal: s.proof({}, s.id.rogueIssuer) }, book, { decision: 'refuse', reason: 'principal-invalid' });
  l2v('principal-other-audience', 'Principal proof issued for another relying party', { principal: s.proof({ audience: 'https://other.example' }) }, book, { decision: 'refuse', reason: 'principal-invalid' });
  // A token of one kind presented as another is refused on its type, whatever it says.
  l2v('token-confusion', 'A principal proof presented in place of the mandate', { mandate: s.proof() }, book, { decision: 'refuse', reason: 'mandate-invalid' });

  const untrusted = createAgent({ identity: s.id.agent, operator: s.bundleFor(s.id.agent.did, [s.id.anchorB]) });
  l2v('untrusted-anchor', 'Operator attested only by an anchor the relying party does not accept', {}, book, { decision: 'refuse', reason: 'untrusted-operator' }, untrusted);
  const borrowed = createAgent({ identity: s.id.subAgent, operator: s.bundleFor(s.id.agent.did) });
  add('operator-other-key', 'An operator attestation issued for another agent and key', sign_(borrowed, { method: 'GET', url: ORIGIN + '/search' }, { level: 1 }, 'borrowed'), { intent: 'search' }, { decision: 'refuse', reason: 'operator-invalid' });
  // Names this very agent, but binds another key: only the key binding stands in the way.
  const misboundAtt = signToken(TYPES.operator, { sub: s.id.agent.did, cnf: { jkt: s.id.subAgent.jkt }, iat: NOW - DAY, exp: NOW + 30 * DAY }, s.id.operator);
  const misbound = createAgent({ identity: s.id.agent, operator: operatorBundle(misboundAtt, [issueAnchorAttestation(s.id.anchorA, { operator: s.id.operator.did, iat: NOW - DAY, exp: NOW + 30 * DAY })]) });
  add('operator-misbound', 'An operator attestation naming this agent but bound to another key', sign_(misbound, { method: 'GET', url: ORIGIN + '/search' }, { level: 1 }, 'misbound'), { intent: 'search' }, { decision: 'refuse', reason: 'operator-invalid' });

  // Draft 0.4: a mandate may name the payees an intent may benefit; the relying party qualifies the payee itself (5.3, 5.4 c).
  const HOTEL = 'payee:hotel-lyon-centre', OTHER = 'payee:hotel-other';
  const toPayees = (payees, extra = {}) => s.mandate({ scope: [{ intent: 'book', maxAmount: 30000, currency: 'EUR', payees, ...extra }] });
  l2v('payee-allowed', 'The payee is one the mandate names', { mandate: toPayees([HOTEL]) }, { ...book, payee: HOTEL }, { decision: 'accept', level: 2 });
  l2v('payee-not-allowed', 'The payee is not one the mandate names', { mandate: toPayees([HOTEL]) }, { ...book, payee: OTHER }, { decision: 'refuse', reason: 'payee-not-allowed' });
  l2v('payee-unverifiable', 'The mandate names payees and the relying party cannot tell the payee of the action', { mandate: toPayees([HOTEL]) }, book, { decision: 'refuse', reason: 'limit-unverifiable' });
  l2v('payee-not-required', 'A mandate without payees accepts any payee', {}, { ...book, payee: OTHER }, { decision: 'accept', level: 2 });
  l2v('mandate-unknown-term', 'A scope term this verifier does not implement: refused, not ignored', { mandate: toPayees(undefined, { weekdaysOnly: true }) }, book, { decision: 'refuse', reason: 'mandate-invalid' });
  l2v('payees-malformed', 'Payees given twice the same, so the list is malformed', { mandate: toPayees([HOTEL, HOTEL]) }, { ...book, payee: HOTEL }, { decision: 'refuse', reason: 'mandate-invalid' });

  const parent = s.mandate({ depth: 1 });
  const sub = { intent: 'book', amount: 18000, currency: 'EUR' };
  const payParent = s.mandate({ depth: 1, scope: [{ intent: 'book', maxAmount: 30000, currency: 'EUR', payees: [HOTEL, OTHER] }] });
  const subScope = (payees) => ({ scope: [{ intent: 'book', maxAmount: 30000, currency: 'EUR', ...(payees ? { payees } : {}) }] });
  l2v('derived-narrower-payees', 'A derived mandate keeps one of its parent\'s two payees', { mandate: s.derived(payParent, subScope([HOTEL])) }, { ...sub, payee: HOTEL }, { decision: 'accept', level: 2 }, s.subAgent);
  l2v('derived-widened-payees', 'A derived mandate adds a payee its parent does not name', { mandate: s.derived(payParent, subScope([HOTEL, 'payee:elsewhere'])) }, { ...sub, payee: HOTEL }, { decision: 'refuse', reason: 'mandate-widened' }, s.subAgent);
  l2v('derived-dropped-payees', 'A derived mandate drops its parent\'s payees, which would allow any', { mandate: s.derived(payParent, subScope(null)) }, { ...sub, payee: HOTEL }, { decision: 'refuse', reason: 'mandate-widened' }, s.subAgent);
  l2v('derived-ok', 'Sub-agent with a narrower derived mandate', { mandate: s.derived(parent) }, sub, { decision: 'accept', level: 2 }, s.subAgent);
  l2v('derived-widened-limit', 'Derived mandate raises the limit of its parent', { mandate: s.derived(parent, { scope: [{ intent: 'book', maxAmount: 90000, currency: 'EUR' }] }) }, sub, { decision: 'refuse', reason: 'mandate-widened' }, s.subAgent);
  l2v('derived-other-audience', 'Derived mandate names another relying party than its parent', { mandate: s.derived(s.mandate({ depth: 1, audience: 'https://other.example' })) }, sub, { decision: 'refuse', reason: 'mandate-widened' }, s.subAgent);
  l2v('derived-widened-use', 'Derived mandate is repeatable though its parent is single-use', { mandate: s.derived(s.mandate({ depth: 1, use: 'single' })) }, sub, { decision: 'refuse', reason: 'mandate-widened' }, s.subAgent);
  l2v('derived-no-depth', 'Parent mandate does not allow sub-delegation', { mandate: s.derived(s.mandate()) }, sub, { decision: 'refuse', reason: 'mandate-widened' }, s.subAgent);

  const wba = (name, about, request, expect, action = { intent: 'search' }) => add(name, about, request, action, expect);
  wba('wba-l1-search', 'A request signed under IETF Web Bot Auth, from a registered key, is level L1', signWebBotAuth(s.id.crawler, { method: 'GET', url: ORIGIN + '/search?q=lyon' }), { decision: 'accept', level: 1 });
  wba('wba-l1-book', 'Web Bot Auth identifies the agent; it carries no mandate, so it cannot book', signWebBotAuth(s.id.crawler, post('/reservations', null)), { decision: 'refuse', level: 1, reason: 'insufficient-level', required: 2 }, book);
  wba('wba-unregistered', 'Web Bot Auth signature from a key the relying party has not registered', signWebBotAuth(s.id.rogueIssuer, { method: 'GET', url: ORIGIN + '/search' }), { decision: 'refuse', reason: 'untrusted-operator' });
  const moved = signWebBotAuth(s.id.crawler, { method: 'GET', url: 'https://other.example/search' });
  wba('wba-other-site', 'Web Bot Auth signature made for another site', { ...moved, url: ORIGIN + '/search' }, { decision: 'refuse', reason: 'bad-signature' });

  const relyingParty = {
    origin: ORIGIN, trustAnchors: [s.id.anchorA.did], principalIssuers: [s.id.personhood.did], policy: POLICY,
    webBotAuthKeys: { [s.id.crawler.jkt]: { x: s.id.crawler.publicRaw.toString('base64url'), operator: 'https://crawler.example' } },
  };
  return { note: 'ATL-0001/D0.4 test vectors for the reference implementation. All keys are public test keys.', now: NOW, relyingParty, vectors };
}

/** What an edge verifier (steps 1 to 5) must conclude for each HTTP vector, and the raw checks. Added after the fact so that
 *  every implementation, whatever its language, is held to the same answers. */
export async function annotate(data) {
  const { webBotAuthKeys, ...rp } = data.relyingParty;
  const webBotAuth = { resolveKey: (k) => (webBotAuthKeys[k] ? { publicKey: createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: webBotAuthKeys[k].x }, format: 'jwk' }), operator: webBotAuthKeys[k].operator } : null) };
  for (const v of data.vectors) {
    const edge = await createVerifier({ ...rp, webBotAuth, now: () => data.now, classify: () => ({}) }).verifyEdge(v.request);
    v.expectEdge = { decision: edge.decision, level: edge.level, reason: edge.reason, identified: edge.identified };
    v.checks = rawChecks(v.request, rp.origin, webBotAuthKeys);
  }
  return data;
}

/** MCP tool calls (Annex G). */
export function buildMcpVectors() {
  const s = scenario();
  const vectors = [];
  const SERVER = ORIGIN;
  const args = { city: 'Lyon', nights: 1, amount: 28000, currency: 'EUR' };
  const book = { intent: 'book', amount: 28000, currency: 'EUR' };
  const call = (n, o = {}, agent = s.agent, a = args, server = SERVER) => agent.signToolCall({ server, name: 'book_hotel_room', arguments: a, id: 'req-' + n }, { now: NOW, nonce: 'mcp-' + n, ...o });
  const l2 = (o = {}) => ({ level: 2, intent: 'book', mandate: s.mandate(), principal: s.proof(), ...o });
  const add = (name, about, message, action, expect) => vectors.push({ name, about, message, action, expect: { decision: expect.decision, level: expect.level ?? 0, reason: expect.reason ?? null, required: expect.required ?? null } });

  add('mcp-l2-book', 'A mandated tool call within the limit', call('l2', l2()), book, { decision: 'accept', level: 2 });
  add('mcp-l2-provenance', 'A mandated tool call that follows from two earlier records', call('prov', l2({ provenance: [Buffer.alloc(32, 7), Buffer.alloc(32, 8)] })), book, { decision: 'accept', level: 2 });
  add('mcp-l1-search', 'An identified agent calling a search tool', s.agent.signToolCall({ server: SERVER, name: 'search_rooms', arguments: { city: 'Lyon' }, id: 'req-l1' }, { level: 1, intent: 'search', now: NOW, nonce: 'mcp-l1' }), { intent: 'search' }, { decision: 'accept', level: 1 });
  add('mcp-anonymous', 'A tool call without agentTrust is level L0', { jsonrpc: '2.0', id: 'req-anon', method: 'tools/call', params: { name: 'book_hotel_room', arguments: args } }, book, { decision: 'refuse', reason: 'insufficient-level', required: 2 });
  const tampered = call('tampered', l2()); tampered.params.arguments = { ...args, amount: 100 };
  add('mcp-tampered-arguments', 'Arguments changed after signing', tampered, { ...book, amount: 100 }, { decision: 'refuse', reason: 'bad-digest' });
  const renamed = call('renamed', l2()); renamed.params.name = 'pay_invoice';
  add('mcp-other-tool', 'Tool name changed after signing', renamed, book, { decision: 'refuse', reason: 'bad-signature' });
  add('mcp-other-server', 'Signed for another MCP server', call('server', l2(), s.agent, args, 'https://other.example'), book, { decision: 'refuse', reason: 'bad-signature' });
  const upLevel = call('uplevel', { level: 1, intent: 'book' }); upLevel.params._meta.agentTrust.trustLevel = 2;
  add('mcp-member-changed', 'A member changed after signing', upLevel, book, { decision: 'refuse', reason: 'bad-signature' });
  add('mcp-expired', 'Signature past its validity', s.agent.signToolCall({ server: SERVER, name: 'book_hotel_room', arguments: args, id: 'req-exp' }, { ...l2(), now: NOW - 400, nonce: 'mcp-exp' }), book, { decision: 'refuse', reason: 'stale' });
  add('mcp-limit-exceeded', 'Amount above the limit of the mandate', call('over', l2(), s.agent, { ...args, amount: 45000 }), { ...book, amount: 45000 }, { decision: 'refuse', reason: 'limit-exceeded' });
  add('mcp-intent-mismatch', 'Declared "book", the server classifies the tool as "pay"', call('mismatch', l2()), { intent: 'pay', amount: 28000, currency: 'EUR' }, { decision: 'refuse', reason: 'intent-mismatch' });
  const payMandate = s.mandate({ scope: [{ intent: 'book', maxAmount: 30000, currency: 'EUR', payees: ['payee:hotel-lyon-centre'] }] });
  add('mcp-payee-allowed', 'A tool call whose payee the mandate names', call('payee-ok', l2({ mandate: payMandate }), s.agent, { ...args, payee: 'payee:hotel-lyon-centre' }), { ...book, payee: 'payee:hotel-lyon-centre' }, { decision: 'accept', level: 2 });
  add('mcp-payee-not-allowed', 'A tool call whose payee the mandate does not name', call('payee-no', l2({ mandate: payMandate }), s.agent, { ...args, payee: 'payee:hotel-other' }), { ...book, payee: 'payee:hotel-other' }, { decision: 'refuse', reason: 'payee-not-allowed' });
  add('mcp-wrong-audience', 'Mandate for another relying party', call('aud', l2({ mandate: s.mandate({ audience: 'https://other.example' }) })), book, { decision: 'refuse', reason: 'wrong-audience' });
  add('mcp-mandate-other-key', 'Mandate bound to another key', call('key', l2({ mandate: s.mandate({ cnf: { jkt: s.id.subAgent.jkt } }) })), book, { decision: 'refuse', reason: 'mandate-invalid' });
  const old = call('old', { level: 1, intent: 'book' }); old.params._meta.agentTrust.atlVersion = '0.2';
  add('mcp-unsupported-version', 'An agentTrust object of another version', old, book, { decision: 'refuse', reason: 'unsupported-version' });
  add('mcp-not-tools-call', 'Another JSON-RPC method', { jsonrpc: '2.0', id: 'x', method: 'tools/list', params: {} }, {}, { decision: 'refuse', reason: 'malformed' });

  const { webBotAuthKeys, ...relyingParty } = buildVectors().relyingParty;
  for (const v of vectors) {
    const at = v.message.params?._meta?.agentTrust;
    let signatureValid = null;
    if (at?.signature && at.agentId) { try { signatureValid = edVerify(resolveDid(at.agentId), mcpSigningInput({ tool: v.message.params.name, audience: SERVER, agentTrust: at }), Buffer.from(at.signature, 'base64url')); } catch { signatureValid = null; } }
    v.checks = { signatureValid, argumentsDigestValid: at ? at.argumentsDigest === argumentsDigest(v.message.params.arguments) : null };
  }
  return { note: 'ATL-0001/D0.4 MCP tool-call vectors (Annex G). All keys are public test keys.', now: NOW, server: SERVER, relyingParty, vectors };
}

/**
 * Release vectors (proposed for Draft 0.5, spec/proposals/0.5-release.md). The other vector files hold one request and its
 * verdict. These hold SEQUENCES: several requests to one relying party, in order, each with the outcome the relying party
 * then observes for the action, because what a release does is only visible in the request that comes after.
 *
 * To run a sequence: build ONE verifier with the relying party below and keep it for the whole sequence. For each step,
 * in order: verify `message` (the relying party classifies it as `action`); the decision, level and reason must be
 * `expect`. If the decision is not a refusal, the relying party observes `outcome` and gives the spend back if and only
 * if `outcomes[outcome]` is true; whether a spend was in fact given back must equal `expect.released`. A step with
 * `releaseAgain` sends no request: it asks again for the release of the step at that index, and must get `expect.released`.
 */
export function buildReleaseVectors() {
  const s = scenario();
  const SERVER = ORIGIN;
  const book = { intent: 'book', amount: 18000, currency: 'EUR' }; // EUR 180: one fits a EUR 300 budget, two do not
  const args = { city: 'Lyon', nights: 1, amount: 18000, currency: 'EUR' };
  let n = 0;
  const call = (mandate, agent = s.agent) => agent.signToolCall({ server: SERVER, name: 'book_hotel_room', arguments: args, id: 'rel-' + (++n) }, { level: 2, intent: 'book', mandate, principal: s.proof(), now: NOW, nonce: 'rel-' + n });
  const contact = (mandate) => s.agent.signToolCall({ server: SERVER, name: 'send_message', arguments: { to: 'reception' }, id: 'rel-' + (++n) }, { level: 2, intent: 'contact', mandate, principal: s.proof(), now: NOW, nonce: 'rel-' + n });
  const step = (about, message, outcome, expect, action = book) => ({ about, message, action, outcome, expect: { decision: expect.decision, level: expect.level ?? (expect.decision === 'refuse' ? 0 : 2), reason: expect.reason ?? null, released: expect.released ?? false } });
  const accept = { decision: 'accept' }, back = { decision: 'accept', released: true }, exhausted = { decision: 'refuse', reason: 'mandate-exhausted' };
  const sequences = [];
  const seq = (name, about, steps) => sequences.push({ name, about, steps });

  let m = s.mandate({ use: 'budget', jti: 'rel-budget-1' });
  seq('budget-not-performed', 'An action the server says it did not carry out is given back: the budget then covers one action, and only one', [
    step('EUR 180; the server states it did not carry it out', call(m), 'not-performed', back),
    step('EUR 180 again, freshly signed: it fits, because the first was given back', call(m), 'performed', accept),
    step('a third EUR 180 does not fit: the one that ran still counts', call(m), 'performed', exhausted),
  ]);
  m = s.mandate({ use: 'budget', jti: 'rel-budget-2' });
  seq('budget-timeout', 'A request that was delivered and never answered may have run: it stays spent', [
    step('EUR 180; delivered, no answer', call(m), 'timeout', accept),
    step('EUR 180 again does not fit', call(m), 'performed', exhausted),
  ]);
  m = s.mandate({ use: 'budget', jti: 'rel-budget-3' });
  seq('budget-unknown-error', 'An error with no statement (a bare 500, a tool error) may follow a partial effect: it stays spent', [
    step('EUR 180; the server answers an error and says nothing about the action', call(m), 'unknown-error', accept),
    step('EUR 180 again does not fit', call(m), 'performed', exhausted),
  ]);
  m = s.mandate({ use: 'budget', jti: 'rel-budget-4' });
  seq('budget-not-sent', 'A request the relying party could not deliver to what performs it is given back', [
    step('EUR 180; never delivered', call(m), 'not-sent', back),
    step('EUR 180 again fits', call(m), 'performed', accept),
  ]);
  m = s.mandate({ use: 'single', jti: 'rel-single-1' });
  const failed = call(m);
  seq('single-replay-after-release', 'A released request is still a replay: only a freshly signed request can use what was given back', [
    step('a single-use mandate; the server states it did not carry the action out', failed, 'not-performed', back),
    step('the SAME signed bytes again: a replay, whatever was given back', failed, 'performed', { decision: 'refuse', reason: 'replay' }),
    step('a freshly signed request: accepted', call(m), 'performed', accept),
    step('and the mandate is used once', call(m), 'performed', exhausted),
  ]);
  m = s.mandate({ use: 'budget', jti: 'rel-budget-5' });
  seq('release-at-most-once', 'Asking twice for the same release gives back once', [
    step('EUR 180; not carried out', call(m), 'not-performed', back),
    { about: 'the release of step 0, asked a second time: nothing more comes back', releaseAgain: 0, expect: { released: false } },
    step('EUR 180 fits once', call(m), 'performed', accept),
    step('and not twice: two requests for one release did not make room for two', call(m), 'performed', exhausted),
  ]);
  const parent = s.mandate({ depth: 1, use: 'budget', jti: 'rel-parent' }); // EUR 300 in all
  const child = (k) => s.derived(parent, { use: 'budget', jti: 'rel-child-' + k }); // each child is allowed EUR 200
  seq('derived-chain', 'A release gives back on the whole derivation chain: the parent gets its amount back with the child', [
    step('a sub-agent spends EUR 180 on a derived mandate; not carried out', call(child(1), s.subAgent), 'not-performed', back),
    step('another derived mandate spends EUR 180: the parent has room again', call(child(2), s.subAgent), 'performed', accept),
    step('a third does not fit the parent', call(child(3), s.subAgent), 'performed', exhausted),
    step('the first child spends its own EUR 180 only if the parent had room: it has not', call(child(1), s.subAgent), 'performed', exhausted),
  ]);
  m = s.mandate({ use: 'single', jti: 'rel-confirm' });
  const confirm = { decision: 'confirm', released: true };
  seq('confirmation-unavailable', 'A request stopped for a confirmation nobody can give does not use up a single-use mandate', [
    step('the policy asks for a person\'s confirmation; the relying party has no way to obtain one', contact(m), 'confirmation-unavailable', confirm, { intent: 'contact' }),
    step('the same mandate, freshly signed: still not used up', contact(m), 'confirmation-unavailable', confirm, { intent: 'contact' }),
  ]);

  const { webBotAuthKeys, ...relyingParty } = buildVectors().relyingParty;
  return {
    note: 'Release vectors, PROPOSED for ATL-0001 Draft 0.5 (spec/proposals/0.5-release.md): not part of Draft 0.4. Sequences of MCP tool calls to one relying party, with the outcome it observes for each accepted action. All keys are public test keys.',
    now: NOW, server: SERVER, relyingParty, outcomes: { ...OUTCOMES }, sequences,
  };
}

/**
 * By-digest vectors (proposed for Draft 0.5, spec/proposals/0.5-by-digest.md): the mandate and the principal proof
 * designated by their SHA-256 digest, as Draft 0.4 already allows for the operator attestation. Like the release vectors
 * these are SEQUENCES, because a digest means something only after a request that carried the value inline.
 *
 * To run a sequence: build ONE verifier with the relying party below and keep it for the whole sequence. For each step,
 * in order, verify `message` (binding "mcp") or `request` (binding "http"), classified as `action`; the decision,
 * level and reason must be `expect`, and so must `inline`: the members the relying party tells the agent to send inline
 * (null when it gives no such hint).
 */
export function buildByDigestVectors() {
  const s = scenario();
  const SERVER = ORIGIN;
  const book = { intent: 'book', amount: 18000, currency: 'EUR' }; // EUR 180: one fits a EUR 300 budget, two do not
  const args = { city: 'Lyon', nights: 1, amount: 18000, currency: 'EUR' };
  const all = { operatorByDigest: true, mandateByDigest: true, principalByDigest: true };
  let n = 0;
  const call = (mandate, o = {}, agent = s.agent) => agent.signToolCall({ server: SERVER, name: 'book_hotel_room', arguments: args, id: 'dig-' + (++n) }, { level: 2, intent: 'book', mandate, principal: s.proof(), now: NOW, nonce: 'dig-' + n, ...o });
  const http = (mandate, o = {}) => { const r = s.agent.signRequest({ method: 'POST', url: ORIGIN + '/reservations', body: JSON.stringify({ amount: 18000, currency: 'EUR' }) }, { level: 2, intent: { verb: 'book' }, mandate, principal: s.proof(), now: NOW, nonce: 'dig-' + (++n), ...o }); return { method: r.method, url: r.url, headers: r.headers, body: Buffer.from(r.body).toString('utf8') }; };
  const step = (about, what, expect, action = book) => ({ about, ...('jsonrpc' in what ? { message: what } : { request: what }), action, expect: { decision: expect.decision, level: expect.level ?? (expect.decision === 'refuse' ? 0 : 2), reason: expect.reason ?? null, inline: expect.inline ?? null } });
  // `inline`: the members the relying party says to send inline, when the refusal is for a digest it does not hold.
  const accept = { decision: 'accept' }, refuse = (reason, inline = null) => ({ decision: 'refuse', reason, inline });
  const sequences = [];
  const seq = (name, binding, about, steps) => sequences.push({ name, binding, about, steps });

  let m = s.mandate({ jti: 'dig-repeat-1' });
  seq('unknown-inline-digest', 'mcp', 'A digest is refused until the relying party has verified the value inline once; then it is enough', [
    step('mandate and principal proof by digest, never seen here', call(m, { mandateByDigest: true, principalByDigest: true }), refuse('mandate-unknown', ['mandate', 'principal'])),
    step('the same, inline', call(m), accept),
    step('operator, mandate and principal proof by digest', call(m, all), accept),
    step('and again: a repeatable mandate, three digests each time', call(m, all), accept),
  ]);
  m = s.mandate({ jti: 'dig-principal' });
  seq('principal-unknown', 'mcp', 'Each value is held on its own: a known mandate does not make an unknown principal proof known', [
    step('inline', call(m), accept),
    step('the mandate by digest, with the digest of a principal proof this relying party never saw', call(m, { mandateByDigest: true, principalByDigest: true, principal: s.proof({ exp: NOW + 7200 }) }), refuse('principal-unknown', ['principal'])),
  ]);
  m = s.mandate({ use: 'budget', jti: 'dig-budget' });
  seq('budget-across-forms', 'mcp', 'By digest or inline, it is the same mandate: its budget is one budget', [
    step('EUR 180 inline, on a EUR 300 budget', call(m), accept),
    step('EUR 180 by digest: the budget is spent', call(m, all), refuse('mandate-exhausted')),
  ]);
  m = s.mandate({ jti: 'dig-other-agent' });
  seq('held-is-verified-again', 'mcp', 'A held mandate is verified again for each request: another agent that knows its digest gains nothing', [
    step('the agent the mandate names sends it inline', call(m), accept),
    step('another agent of the same operator sends the digest of that mandate', call(m, { mandateByDigest: true, principalByDigest: true }, s.subAgent), refuse('mandate-invalid')),
  ]);
  m = s.mandate({ jti: 'dig-wrong-audience', audience: 'https://other.example' });
  seq('refused-inline-is-not-held', 'mcp', 'A mandate that did not verify is not held: its digest stays unknown', [
    step('a mandate issued for another relying party, inline', call(m), refuse('wrong-audience')),
    step('the same mandate by digest', call(m, { mandateByDigest: true, principalByDigest: true }), refuse('mandate-unknown', ['mandate', 'principal'])),
  ]);
  m = s.mandate({ jti: 'dig-both' });
  const both = call(m);
  both.params._meta.agentTrust.mandateDigest = Buffer.alloc(32, 1).toString('base64url');
  seq('inline-and-digest', 'mcp', 'A member given both inline and by digest is malformed', [
    step('mandate and mandateDigest together', both, refuse('malformed')),
  ]);
  const parent = s.mandate({ depth: 1, use: 'budget', jti: 'dig-parent' });
  const child = s.derived(parent, { use: 'budget', jti: 'dig-child' });
  seq('derived-by-digest', 'mcp', 'A derived mandate is designated by the digest of the member as sent, parent included, and still spends its parent', [
    step('a sub-agent sends its derived mandate inline', call(child, {}, s.subAgent), accept),
    step('then by digest: the child holds EUR 200, of which EUR 180 are spent', call(child, all, s.subAgent), refuse('mandate-exhausted')),
  ]);
  m = s.mandate({ jti: 'dig-http' });
  seq('http-unknown-inline-digest', 'http', 'The same over HTTP: mandate-digest and principal-digest in the Agent-Trust field', [
    step('by digest, never seen here', http(m, { mandateByDigest: true, principalByDigest: true }), refuse('mandate-unknown', ['mandate', 'principal'])),
    step('inline', http(m), accept),
    step('operator, mandate and principal proof by digest', http(m, all), accept),
  ]);

  const { webBotAuthKeys, ...relyingParty } = buildVectors().relyingParty;
  const sizes = { inline: http(s.mandate({ jti: 'dig-size' })).headers['agent-trust'].length, byDigest: http(s.mandate({ jti: 'dig-size' }), all).headers['agent-trust'].length };
  return {
    note: 'By-digest vectors, PROPOSED for ATL-0001 Draft 0.5 (spec/proposals/0.5-by-digest.md): not part of Draft 0.4. Sequences of requests to one relying party. All keys are public test keys.',
    now: NOW, server: SERVER, relyingParty, agentTrustOctets: sizes, sequences,
  };
}

/** JSON Canonicalization Scheme (RFC 8785) cases, as JSON text in and canonical text out. */
/**
 * Mandate revocation, proposed for Draft 0.5 (spec/proposals/0.5-mandate-revocation.md). Each vector is independent; the
 * relying party's revocation list is in relyingParty.revoked.
 */
export function buildMandateRevocationVectors() {
  const s = scenario();
  const book = { intent: 'book', amount: 18000, currency: 'EUR' };
  const body = JSON.stringify({ amount: 18000, currency: 'EUR' });
  const vectors = [];
  const add = (name, about, binding, what, expect) => vectors.push({ name, about, binding, ...(binding === 'mcp' ? { message: what } : { request: { method: what.method, url: what.url.replace(ORIGIN, ''), headers: what.headers, body: what.body == null ? null : Buffer.from(what.body).toString('utf8') } }), action: book, expect: { decision: expect.decision, level: expect.level ?? (expect.decision === 'refuse' ? 0 : 2), reason: expect.reason ?? null, identified: true } });
  const http = (name, mandate, agent = s.agent) => agent.signRequest({ method: 'POST', url: ORIGIN + '/reservations', body }, { level: 2, intent: { verb: 'book' }, mandate, principal: s.proof(), now: NOW, nonce: 'rev-' + name });
  const accept = { decision: 'accept' }, revoked = { decision: 'refuse', reason: 'revoked' };
  const m = (jti, over = {}) => s.mandate({ jti, ...over });
  const d = (parent, jti) => s.derived(parent, { jti });
  const revokedList = [
    mandateRevocationId(s.id.principal.did, 'rev-revoked'),
    mandateRevocationId(s.id.principal.did, 'rev-parent'),
    mandateRevocationId(s.id.agent.did, 'rev-child-revoked'),
    mandateRevocationId(s.id.rogueIssuer.did, 'rev-collide'),
    'rev-bare',
  ];
  add('mandate-revoked', 'A mandate its principal revoked', 'http', http('a', m('rev-revoked')), revoked);
  add('mandate-not-revoked', 'Another mandate of the same principal and agent, not revoked', 'http', http('b', m('rev-other')), accept);
  add('parent-revoked', 'A derived mandate whose parent was revoked', 'http', http('c', d(m('rev-parent', { depth: 1 }), 'rev-child'), s.subAgent), revoked);
  add('child-revoked', 'A derived mandate revoked by its own issuer, the agent that derived it', 'http', http('d', d(m('rev-parent-ok', { depth: 1 }), 'rev-child-revoked'), s.subAgent), revoked);
  add('other-issuer-same-identifier', 'An entry with the same identifier but another issuer does not revoke this mandate', 'http', http('e', m('rev-collide')), accept);
  add('bare-identifier', 'A bare identifier is not a mandate revocation entry', 'http', http('f', m('rev-bare')), accept);
  add('mcp-mandate-revoked', 'The same rule over MCP', 'mcp', s.agent.signToolCall({ server: ORIGIN, name: 'book_hotel_room', arguments: { amount: 18000, currency: 'EUR' }, id: 'rev-mcp' }, { level: 2, intent: 'book', mandate: m('rev-revoked'), principal: s.proof(), now: NOW, nonce: 'rev-mcp' }), revoked);
  const { webBotAuthKeys, ...relyingParty } = buildVectors().relyingParty;
  return {
    note: 'Mandate revocation vectors, PROPOSED for ATL-0001 Draft 0.5 (spec/proposals/0.5-mandate-revocation.md): not part of Draft 0.4. Each vector is independent. relyingParty.revoked is the revocation list the relying party holds. All keys are public test keys.',
    now: NOW, relyingParty: { ...relyingParty, revoked: revokedList }, vectors,
  };
}

export function buildJcsVectors() {
  const inputs = [
    '{"b":2,"a":1}', '{"a":{"d":[3,{"z":1,"y":2}],"c":null}}', '[]', '{}', 'true', 'null', '"x"',
    '[0, -0, 1, -1, 1.5, 0.1, 100, 1E2, 1e21, 1e20, 1e-6, 1e-7, -1e-7, 123456789012345678000, 5e-324, 1.7976931348623157e308, 333333333.3333333, 0.000001234, 9007199254740991]',
    String.raw`["\u0000\u001f\b\f\n\r\t", "\"\\/", "€", "😀", "  ", "\u007f"]`,
    String.raw`{"":1,"😀":2,"a":3,"A":4,"":5,"é":6}`,
    String.raw`{"numbers":[1.0,2.50,-0.0],"text":"café"}`,
  ];
  return { note: 'RFC 8785 canonicalization cases. Numbers above 2^53 are excluded: languages read them differently.', vectors: inputs.map((input) => ({ input, canonical: canonicalize(JSON.parse(input)) })) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = (n) => fileURLToPath(new URL('../../test-vectors/' + n, import.meta.url));
  const out = dir('vectors.json');
  const data = await annotate(buildVectors());
  writeFileSync(dir('mcp-vectors.json'), JSON.stringify(buildMcpVectors(), null, 2) + '\n');
  writeFileSync(dir('jcs-vectors.json'), JSON.stringify(buildJcsVectors(), null, 2) + '\n');
  writeFileSync(dir('release-vectors.json'), JSON.stringify(buildReleaseVectors(), null, 2) + '\n');
  writeFileSync(dir('by-digest-vectors.json'), JSON.stringify(buildByDigestVectors(), null, 2) + '\n');
  writeFileSync(dir('mandate-revocation-vectors.json'), JSON.stringify(buildMandateRevocationVectors(), null, 2) + '\n');
  writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
  const sizes = data.vectors.map((v) => (v.request.headers['agent-trust'] ?? '').length).filter(Boolean);
  console.log(`${data.vectors.length} vectors written to ${out}; Agent-Trust field: ${Math.min(...sizes)} to ${Math.max(...sizes.filter((n) => n < 8000))} octets`);
}
