import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseDictionary, serializeDictionary, SfError } from '../core/sf.js';
import { identityFromSeed, resolveDidKey, base58Encode, base58Decode, sign, verify, sha256 } from '../core/keys.js';
import { signToken, verifyToken, TokenError } from '../core/token.js';
import { issueAnchorAttestation, TYPES } from '../core/issue.js';
import { receiptFromResponse } from '../agent/index.js';
import { createVerifier, middleware, POLICY_PATH } from '../verifier/index.js';
import { scenario, NOW, ORIGIN } from '../tools/scenario.js';

const book = { intent: 'book', amount: 28000, currency: 'EUR' };
const body = JSON.stringify({ amount: 28000 });
const l2 = (s, o = {}) => ({ level: 2, intent: { verb: 'book' }, mandate: s.mandate(), principal: s.proof(), now: NOW, ...o });
const post = () => ({ method: 'POST', url: ORIGIN + '/reservations', body });

test('structured fields: a dictionary survives a round trip', () => {
  const text = serializeDictionary([['a', { value: 'x "y" \\' }], ['b', { value: Buffer.from('hi') }], ['c', { value: { token: 'book' }, params: { object: { token: 'lodging' }, n: 3 } }], ['d', { items: [{ value: '@method' }], params: { created: 5 } }]]);
  const d = parseDictionary(text);
  assert.equal(d.get('a').value, 'x "y" \\');
  assert.equal(d.get('b').value.toString(), 'hi');
  assert.deepEqual(d.get('c').params, { object: { token: 'lodging' }, n: 3 });
  assert.equal(d.get('d').raw, '("@method");created=5');
});

test('structured fields: malformed input is an error, never a partial result', () => {
  for (const bad of ['a=', 'a=1,', 'a="x', 'a=:@@:', 'a=1.5', 'A=1', 'a=(1 2', 'a=1 b=2']) assert.throws(() => parseDictionary(bad), SfError, bad);
  assert.throws(() => parseDictionary('a=1, a=2', { rejectDuplicates: true }), SfError);
});

test('did:key: an identity resolves to the key that verifies its signatures, and to no other', () => {
  const a = identityFromSeed(Buffer.alloc(32, 7)), b = identityFromSeed(Buffer.alloc(32, 8));
  assert.match(a.did, /^did:key:z6Mk/);
  const sig = sign(a.privateKey, 'message');
  assert.equal(verify(resolveDidKey(a.keyId), 'message', sig), true);
  assert.equal(verify(resolveDidKey(b.did), 'message', sig), false);
  assert.throws(() => resolveDidKey('did:web:example.com'));
  const bytes = Buffer.from([0, 0, 1, 2, 255]);
  assert.deepEqual(base58Decode(base58Encode(bytes)), bytes);
});

test('tokens: a changed payload or a changed signer is rejected', () => {
  const a = identityFromSeed(Buffer.alloc(32, 1)), b = identityFromSeed(Buffer.alloc(32, 2));
  const t = signToken({ type: 'x', n: 1 }, a);
  assert.equal(verifyToken(t).n, 1);
  const [p, s] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), n: 2 })).toString('base64url');
  assert.throws(() => verifyToken(`${forged}.${s}`), TokenError);
  const other = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), iss: b.did })).toString('base64url');
  assert.throws(() => verifyToken(`${other}.${s}`), TokenError);
});

test('an anchor cannot attest itself', () => {
  const a = identityFromSeed(Buffer.alloc(32, 3));
  assert.throws(() => issueAnchorAttestation(a, { operator: a.did, iat: 0, exp: 1 }));
});

test('replay: the same signed request is accepted once', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => book });
  const req = s.agent.signRequest(post(), l2(s));
  assert.equal((await verifier.verify(req)).decision, 'accept');
  const again = await verifier.verify(req);
  assert.deepEqual([again.decision, again.reason], ['refuse', 'replay']);
});

test('replay: a forged request does not burn the nonce of the genuine one', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => book });
  const req = s.agent.signRequest(post(), l2(s, { nonce: 'shared' }));
  const forged = { ...req, headers: { ...req.headers, signature: 'atl=:' + Buffer.alloc(64).toString('base64') + ':' } };
  assert.equal((await verifier.verify(forged)).reason, 'bad-signature');
  assert.equal((await verifier.verify(req)).decision, 'accept');
});

test('revocation: a revoked agent and a revoked operator are refused', async () => {
  const s = scenario();
  for (const revoked of [s.id.agent.did, s.id.operator.did]) {
    const verifier = createVerifier({ ...s.verifierOptions(), classify: () => book, isRevoked: async (did) => did === revoked });
    const r = await verifier.verify(s.agent.signRequest(post(), l2(s)));
    assert.deepEqual([r.decision, r.reason], ['refuse', 'revoked']);
  }
});

test('identified: true only when signature and operator verified, and it survives a later refusal', async () => {
  const s = scenario();
  const mk = (o = {}) => createVerifier({ ...s.verifierOptions(), classify: () => book, ...o });
  const good = s.agent.signRequest(post(), l2(s));
  assert.equal((await mk().verify(good)).identified, true);
  // Refused for the amount, and refused as revoked: the agent is still the one that signed.
  const over = await mk({ classify: () => ({ intent: 'book', amount: 99999, currency: 'EUR' }) }).verify(s.agent.signRequest(post(), l2(s)));
  assert.deepEqual([over.decision, over.identified, over.agent], ['refuse', true, s.id.agent.did]);
  const revoked = await mk({ isRevoked: async (d) => d === s.id.agent.did }).verify(s.agent.signRequest(post(), l2(s)));
  assert.deepEqual([revoked.reason, revoked.identified], ['revoked', true]);
  // A forged signature names the agent but proves nothing; neither does an operator no accepted anchor attests; nor no header.
  const forged = { ...good, headers: { ...good.headers, signature: 'atl=:' + Buffer.alloc(64).toString('base64') + ':' } };
  const f = await mk().verify(forged);
  assert.deepEqual([f.reason, f.identified, f.agent], ['bad-signature', false, s.id.agent.did]);
  assert.equal((await mk({ trustAnchors: [] }).verify(s.agent.signRequest(post(), l2(s)))).identified, false);
  assert.equal((await mk().verify({ method: 'POST', url: '/reservations', headers: {}, body })).identified, false);
});

test('two anchors can be required, and one is then not enough', async () => {
  const s = scenario();
  const one = createVerifier({ ...s.verifierOptions(), minAnchors: 2, trustAnchors: [s.id.anchorA.did, s.id.anchorB.did], classify: () => book });
  assert.equal((await one.verify(s.agent.signRequest(post(), l2(s)))).reason, 'untrusted-operator');
});

test('receipt: signed by the relying party, bound to the request, and chained to the previous record', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => book });
  const first = await verifier.verify(s.agent.signRequest(post(), l2(s)));
  const receipt = verifyToken(first.receipt);
  assert.equal(receipt.iss, s.id.relyingParty.did);
  assert.deepEqual([receipt.type, receipt.decision, receipt.level, receipt.time, receipt.prev], [TYPES.receipt, 'accept', 2, NOW, null]);
  const provenance = sha256(first.receipt);
  const second = await verifier.verify(s.agent.signRequest(post(), l2(s, { provenance })));
  const r2 = verifyToken(second.receipt);
  assert.equal(r2.prev, provenance.toString('base64'));
  assert.notEqual(r2.request, receipt.request);
});

test('receipt: a refusal at L2 is receipted too; an L1 request is not', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'book', amount: 99999, currency: 'EUR' }) });
  const refused = await verifier.verify(s.agent.signRequest(post(), l2(s)));
  assert.equal(verifyToken(refused.receipt).decision, 'refuse');
  const v1 = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'search' }) });
  assert.equal((await v1.verify(s.agent.signRequest({ method: 'GET', url: ORIGIN + '/s' }, { level: 1, now: NOW }))).receipt, null);
});

test('an action the policy does not list is refused at every level', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'publish' }) });
  assert.equal((await verifier.verify({ method: 'GET', url: '/x', headers: {} })).reason, 'no-policy');
});

test('the agent library refuses to build what the specification forbids', () => {
  const s = scenario();
  assert.throws(() => s.agent.signRequest(post(), { level: 2, now: NOW }), /mandate/);
  assert.throws(() => s.agent.signRequest(post(), { level: 1, ttl: 301, now: NOW }), /ttl/);
  assert.throws(() => s.agent.signRequest({ method: 'GET', url: '/relative' }, { now: NOW }), /absolute/);
});

test('middleware over real HTTP: accept, refuse with the required level, confirm, and the published policy', async () => {
  const s = scenario();
  let origin;
  const handled = [];
  const server = http.createServer((req, res) => {
    const classify = (r) => (r.url.startsWith('/reservations') ? { intent: 'book', ...JSON.parse(r.body.toString() || '{}') } : r.url.startsWith('/messages') ? { intent: 'contact' } : { intent: 'read' });
    const verifier = createVerifier({ ...s.verifierOptions(), origin, trustAnchors: [s.id.anchorA.did], classify, now: undefined });
    middleware(verifier)(req, res, () => { handled.push(req.atl.level); res.writeHead(200); res.end('done'); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  const now = Math.floor(Date.now() / 1000);
  const live = { mandate: s.mandate({ audience: [origin], nbf: now - 60, exp: now + 600 }), principal: s.proof({ audience: origin, exp: now + 600 }) };
  // The scenario's attestations are dated around its fixed clock; with the real clock they are still within their 30 days only near that date,
  // so this test issues its own operator bundle.
  const { createAgent } = await import('../agent/index.js');
  const { issueOperatorAttestation, operatorBundle } = await import('../core/issue.js');
  const bundle = operatorBundle(issueOperatorAttestation(s.id.operator, { agent: s.id.agent.did, iat: now, exp: now + 600 }), [issueAnchorAttestation(s.id.anchorA, { operator: s.id.operator.did, iat: now, exp: now + 600 })]);
  const agent = createAgent({ identity: s.id.agent, operator: bundle });
  const send = (r) => fetch(r.url, { method: r.method, headers: r.headers, body: r.body ?? undefined });
  try {
    const payload = JSON.stringify({ amount: 28000, currency: 'EUR' });
    const ok = await send(agent.signRequest({ method: 'POST', url: origin + '/reservations', body: payload }, { level: 2, intent: { verb: 'book' }, ...live }));
    assert.equal(ok.status, 200);
    assert.equal(verifyToken(receiptFromResponse(Object.fromEntries(ok.headers))).decision, 'accept');
    assert.deepEqual(handled, [2]);

    const bare = await fetch(origin + '/reservations', { method: 'POST', body: payload });
    assert.deepEqual([bare.status, bare.headers.get('agent-trust-required')], [403, 'level=2']);
    assert.deepEqual(await bare.json(), { error: 'refused' });

    const over = await send(agent.signRequest({ method: 'POST', url: origin + '/reservations', body: JSON.stringify({ amount: 99000, currency: 'EUR' }) }, { level: 2, intent: { verb: 'book' }, ...live }));
    assert.deepEqual([over.status, over.headers.get('agent-trust-required')], [403, null]);

    const confirm = await send(agent.signRequest({ method: 'POST', url: origin + '/messages', body: '{}' }, { level: 2, intent: { verb: 'contact' }, ...live }));
    assert.equal(confirm.status, 202);

    const read = await fetch(origin + '/rooms');
    assert.equal(read.status, 200);
    const policy = await (await fetch(origin + POLICY_PATH)).json();
    assert.equal(policy.actions.book['min-level'], 2);
    assert.deepEqual(handled, [2, 0]);
  } finally { server.close(); }
});
