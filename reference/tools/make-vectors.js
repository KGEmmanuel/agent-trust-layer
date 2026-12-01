// Writes ../test-vectors/vectors.json. The output is deterministic: fixed test keys, fixed clock, fixed nonces.
// Each vector: a request as received by the relying party, how the relying party qualifies the action, and the expected decision.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createAgent } from '../agent/index.js';
import { scenario, NOW, ORIGIN, POLICY, DAY } from './scenario.js';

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
  const sign = (agent, request, o, name) => agent.signRequest(request, { now: NOW, nonce: 'vector-' + name, ...o });
  const l2 = (o = {}) => ({ level: 2, intent: { verb: 'book', params: { object: 'lodging' } }, mandate: s.mandate(), principal: s.proof(), ...o });
  const l2v = (name, about, o, action, expect, agent = s.agent, request = post('/reservations')) => add(name, about, sign(agent, request, l2(o), name), action, expect);

  add('l0-read', 'No header: level L0, public reading is accepted', { method: 'GET', url: ORIGIN + '/rooms' }, { intent: 'read' }, { decision: 'accept' });
  add('l0-book', 'No header on an action that needs L2', post('/reservations'), book, { decision: 'refuse', reason: 'insufficient-level', required: 2 });
  add('l1-search', 'Identified agent searching', sign(s.agent, { method: 'GET', url: ORIGIN + '/search?q=lyon' }, { level: 1, intent: { verb: 'search' } }, 'l1-search'), { intent: 'search' }, { decision: 'accept', level: 1 });
  add('l1-book', 'Identified agent without a mandate on an action that needs L2', sign(s.agent, post('/reservations'), { level: 1, intent: { verb: 'book' } }, 'l1-book'), book, { decision: 'refuse', level: 1, reason: 'insufficient-level', required: 2 });
  l2v('l2-book', 'Mandated booking within the limit', {}, book, { decision: 'accept', level: 2 });
  l2v('l2-submit-limits', 'Policy applies volume limits', { intent: { verb: 'submit' } }, { intent: 'submit' }, { decision: 'accept-with-limits', level: 2 });
  l2v('l2-contact-confirm', 'Policy asks for a human confirmation', { intent: { verb: 'contact' } }, { intent: 'contact' }, { decision: 'confirm', level: 2 });
  l2v('l3-claimed-pay', 'Level 3 is claimed; this implementation establishes L2 at most', { level: 3, intent: { verb: 'pay' } }, { intent: 'pay', amount: 28000, currency: 'EUR' }, { decision: 'refuse', level: 2, reason: 'insufficient-level', required: 3 });

  const tamperedBody = sign(s.agent, post('/reservations'), l2(), 'tampered-body');
  tamperedBody.body = bookBody.replace('28000', '280');
  add('tampered-body', 'Body changed after signature', tamperedBody, book, { decision: 'refuse', reason: 'bad-digest' });
  const tamperedLevel = sign(s.agent, { method: 'GET', url: ORIGIN + '/search?q=lyon' }, { level: 1, intent: { verb: 'search' } }, 'tampered-header');
  tamperedLevel.headers['agent-trust'] = tamperedLevel.headers['agent-trust'].replace('trust-level=1', 'trust-level=2');
  add('tampered-header', 'Header changed after signature: refused, not downgraded to L0', tamperedLevel, { intent: 'search' }, { decision: 'refuse', reason: 'bad-signature' });
  add('other-target', 'Signature made for another path', { ...sign(s.agent, post('/reservations'), l2(), 'other-target'), url: ORIGIN + '/reservations/priority' }, book, { decision: 'refuse', reason: 'bad-signature' });
  add('expired', 'Signature older than its validity', s.agent.signRequest(post('/reservations'), { ...l2(), now: NOW - 400, nonce: 'vector-expired' }), book, { decision: 'refuse', reason: 'stale' });
  add('malformed', 'Header that does not parse', { method: 'GET', url: ORIGIN + '/rooms', headers: { 'agent-trust': 'atl-version="0.2",, agent-id' } }, { intent: 'read' }, { decision: 'refuse', reason: 'malformed' });
  const dup = sign(s.agent, { method: 'GET', url: ORIGIN + '/rooms' }, { level: 1 }, 'duplicate');
  dup.headers['agent-trust'] += ', trust-level=1';
  add('duplicate-member', 'A member appears twice', dup, { intent: 'read' }, { decision: 'refuse', reason: 'malformed' });

  l2v('intent-mismatch', 'Declared intent "book", action qualified as "pay"', {}, { intent: 'pay', amount: 28000, currency: 'EUR' }, { decision: 'refuse', reason: 'intent-mismatch' });
  l2v('limit-exceeded', 'Amount above the limit of the mandate', {}, { intent: 'book', amount: 45000, currency: 'EUR' }, { decision: 'refuse', reason: 'limit-exceeded' });
  l2v('other-currency', 'Amount in another currency than the mandate', {}, { intent: 'book', amount: 28000, currency: 'USD' }, { decision: 'refuse', reason: 'limit-exceeded' });
  l2v('out-of-scope', 'Intent absent from the scope of the mandate', { mandate: s.mandate({ scope: [{ intent: 'contact' }] }) }, book, { decision: 'refuse', reason: 'out-of-scope' });
  l2v('wrong-audience', 'Mandate issued for another relying party', { mandate: s.mandate({ audience: ['https://other.example'] }) }, book, { decision: 'refuse', reason: 'wrong-audience' });
  l2v('mandate-expired', 'Mandate past its validity period', { mandate: s.mandate({ nbf: NOW - 2 * DAY, exp: NOW - DAY }) }, book, { decision: 'refuse', reason: 'mandate-expired' });
  l2v('mandate-other-agent', 'Mandate granted to another agent', { mandate: s.mandate({ agent: s.id.subAgent.did }) }, book, { decision: 'refuse', reason: 'mandate-invalid' });
  l2v('principal-unknown-issuer', 'Principal proof from an issuer the relying party does not accept', { principal: s.proof({}, s.id.rogueIssuer) }, book, { decision: 'refuse', reason: 'principal-invalid' });
  l2v('principal-other-audience', 'Principal proof issued for another relying party', { principal: s.proof({ audience: 'https://other.example' }) }, book, { decision: 'refuse', reason: 'principal-invalid' });

  const untrusted = createAgent({ identity: s.id.agent, operator: s.bundleFor(s.id.agent.did, [s.id.anchorB]) });
  l2v('untrusted-anchor', 'Operator attested only by an anchor the relying party does not accept', {}, book, { decision: 'refuse', reason: 'untrusted-operator' }, untrusted);

  const parent = s.mandate({ depth: 1 });
  const sub = { intent: 'book', amount: 18000, currency: 'EUR' };
  l2v('derived-ok', 'Sub-agent with a narrower derived mandate', { mandate: s.derived(parent) }, sub, { decision: 'accept', level: 2 }, s.subAgent);
  l2v('derived-widened-limit', 'Derived mandate raises the limit of its parent', { mandate: s.derived(parent, { scope: [{ intent: 'book', maxAmount: 90000, currency: 'EUR' }] }) }, sub, { decision: 'refuse', reason: 'mandate-widened' }, s.subAgent);
  l2v('derived-widened-audience', 'Derived mandate adds a relying party', { mandate: s.derived(parent, { audience: [ORIGIN, 'https://other.example'] }) }, sub, { decision: 'refuse', reason: 'mandate-widened' }, s.subAgent);
  l2v('derived-no-depth', 'Parent mandate does not allow sub-delegation', { mandate: s.derived(s.mandate()) }, sub, { decision: 'refuse', reason: 'mandate-widened' }, s.subAgent);

  return {
    note: 'ATL-0001/D0.2 test vectors for the reference implementation. Token formats are provisional. All keys are public test keys.',
    now: NOW,
    relyingParty: { origin: ORIGIN, trustAnchors: [s.id.anchorA.did], principalIssuers: [s.id.personhood.did], policy: POLICY },
    vectors,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = fileURLToPath(new URL('../../test-vectors/vectors.json', import.meta.url));
  const data = buildVectors();
  writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
  console.log(`${data.vectors.length} vectors written to ${out}`);
}
