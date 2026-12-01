// Writes ../test-vectors/vectors.json. The output is deterministic: fixed test keys, fixed clock, fixed nonces.
// Each vector: a request as received by the relying party, how the relying party qualifies the action, and the expected decision.
// Each vector is checked by a verifier with no memory of the others; what depends on memory (replay, a mandate already
// spent, an operator known by its digest) is covered by the behaviour tests.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createAgent } from '../agent/index.js';
import { issueMandate } from '../core/issue.js';
import { sign, testIdentity } from '../core/keys.js';
import { serializeInnerList } from '../core/sf.js';
import { signatureBase, normalizeHeaders } from '../core/httpsig.js';
import { scenario, NOW, ORIGIN, POLICY, DAY } from './scenario.js';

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
    request: { method: request.method, url: request.url.replace(ORIGIN, ''), headers: request.headers ?? {}, body: request.body ?? null },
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

  const parent = s.mandate({ depth: 1 });
  const sub = { intent: 'book', amount: 18000, currency: 'EUR' };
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

  return {
    note: 'ATL-0001/D0.3 test vectors for the reference implementation. All keys are public test keys.',
    now: NOW,
    relyingParty: {
      origin: ORIGIN, trustAnchors: [s.id.anchorA.did], principalIssuers: [s.id.personhood.did], policy: POLICY,
      webBotAuthKeys: { [s.id.crawler.jkt]: { x: s.id.crawler.publicRaw.toString('base64url'), operator: 'https://crawler.example' } },
    },
    vectors,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = fileURLToPath(new URL('../../test-vectors/vectors.json', import.meta.url));
  const data = buildVectors();
  writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
  const sizes = data.vectors.map((v) => (v.request.headers['agent-trust'] ?? '').length).filter(Boolean);
  console.log(`${data.vectors.length} vectors written to ${out}; Agent-Trust field: ${Math.min(...sizes)} to ${Math.max(...sizes.filter((n) => n < 8000))} octets`);
}
