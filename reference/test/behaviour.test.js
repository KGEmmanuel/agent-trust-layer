import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseDictionary, serializeDictionary, SfError } from '../core/sf.js';
import { identityFromSeed, pairwiseIdentity, resolveDid, base58Encode, base58Decode, sign, verify, sha256, thumbprintOfRaw } from '../core/keys.js';
import { signToken, verifyToken, decodeToken, TokenError } from '../core/token.js';
import { issueAnchorAttestation, issueOperatorAttestation, operatorBundle, issueMandate, TYPES } from '../core/issue.js';
import { createAgent, receiptFromResponse, inlineFromResponse, withInline } from '../agent/index.js';
import { createVerifier, middleware, mcpRefusal, POLICY_PATH, memoryMandateStore, memoryHeldStore, answerNotPerformed, OUTCOMES, releasesOn } from '../verifier/index.js';
import { scenario, NOW, ORIGIN, DAY } from '../tools/scenario.js';

const book = { intent: 'book', amount: 28000, currency: 'EUR' };
const body = JSON.stringify({ amount: 28000 });
const l2 = (s, o = {}) => ({ level: 2, intent: { verb: 'book' }, mandate: s.mandate(), principal: s.proof(), now: NOW, ...o });
const post = () => ({ method: 'POST', url: ORIGIN + '/reservations', body });

test('structured fields: a dictionary survives a round trip', () => {
  const text = serializeDictionary([['a', { value: 'x "y" \\' }], ['b', { value: Buffer.from('hi') }], ['c', { value: { token: 'book' }, params: { object: { token: 'lodging' }, n: 3 } }], ['d', { items: [{ value: '@method' }], params: { created: 5 } }], ['e', { items: [{ value: Buffer.from([1]) }, { value: Buffer.from([2]) }] }]]);
  const d = parseDictionary(text);
  assert.equal(d.get('a').value, 'x "y" \\');
  assert.equal(d.get('b').value.toString(), 'hi');
  assert.deepEqual(d.get('c').params, { object: { token: 'lodging' }, n: 3 });
  assert.equal(d.get('d').raw, '("@method");created=5');
  assert.deepEqual(d.get('e').items.map((i) => [...i.value]), [[1], [2]]);
});

test('structured fields: malformed input is an error, never a partial result', () => {
  for (const bad of ['a=', 'a=1,', 'a="x', 'a=:@@:', 'a=1.5', 'A=1', 'a=(1 2', 'a=1 b=2']) assert.throws(() => parseDictionary(bad), SfError, bad);
  assert.throws(() => parseDictionary('a=1, a=2', { rejectDuplicates: true }), SfError);
});

test('keys: the JWK thumbprint matches the published example, and did:key and did:jwk resolve to the same key', () => {
  // RFC 8037, Appendix A.3: the thumbprint of the Ed25519 public key used throughout that appendix.
  assert.equal(thumbprintOfRaw(Buffer.from('11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo', 'base64url')), 'kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k');
  const seed = Buffer.alloc(32, 7), a = identityFromSeed(seed), j = identityFromSeed(seed, 'jwk'), b = identityFromSeed(Buffer.alloc(32, 8));
  assert.match(a.did, /^did:key:z6Mk/); assert.match(j.did, /^did:jwk:/);
  assert.deepEqual([a.jkt === j.jkt, a.jkt === b.jkt, j.keyId.endsWith('#0')], [true, false, true]);
  const sig = sign(a.privateKey, 'message');
  assert.equal(verify(resolveDid(a.keyId), 'message', sig), true);
  assert.equal(verify(resolveDid(j.did), 'message', sig), true);
  assert.equal(verify(resolveDid(b.did), 'message', sig), false);
  for (const bad of ['did:web:example.com', 'did:jwk:bm90LWpzb24', 'did:jwk:' + Buffer.from(JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x: 'AA', d: 'AA' })).toString('base64url')]) assert.throws(() => resolveDid(bad), undefined, bad);
  const bytes = Buffer.from([0, 0, 1, 2, 255]);
  assert.deepEqual(base58Decode(base58Encode(bytes)), bytes);
});

test('pairwise identities: one secret gives a different, stable agent identifier for each site', () => {
  const seed = Buffer.alloc(32, 3);
  const a1 = pairwiseIdentity(seed, 'https://a.example'), a2 = pairwiseIdentity(seed, 'https://a.example'), b = pairwiseIdentity(seed, 'https://b.example');
  assert.equal(a1.did, a2.did);
  assert.notEqual(a1.did, b.did);
  assert.notEqual(pairwiseIdentity(Buffer.alloc(32, 4), 'https://a.example').did, a1.did);
});

test('tokens are typed JWTs: a changed payload, another signer, another type or another algorithm is rejected', () => {
  const a = identityFromSeed(Buffer.alloc(32, 1)), b = identityFromSeed(Buffer.alloc(32, 2));
  const t = signToken('atl-mandate', { n: 1 }, a);
  const { header } = decodeToken(t);
  assert.deepEqual([header.alg, header.typ, header.kid], ['EdDSA', 'atl-mandate+jwt', a.keyId]);
  assert.deepEqual([verifyToken(t).n, verifyToken(t).type, verifyToken(t).iss], [1, 'atl-mandate', a.did]);
  const [h, p, s] = t.split('.');
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), dec = (x) => JSON.parse(Buffer.from(x, 'base64url'));
  for (const forged of [
    `${h}.${enc({ ...dec(p), n: 2 })}.${s}`, // payload changed
    `${h}.${enc({ ...dec(p), iss: b.did })}.${s}`, // issuer swapped
    `${enc({ ...dec(h), typ: 'atl-receipt+jwt' })}.${p}.${s}`, // type changed
    `${enc({ ...dec(h), alg: 'none' })}.${p}.`, `${enc({ ...dec(h), alg: 'none' })}.${p}.${s}`, // algorithm "none"
    `${enc({ ...dec(h), kid: b.keyId })}.${p}.${s}`, // key of someone else
    `${p}.${s}`, 'x.y.z.w',
  ]) assert.throws(() => verifyToken(forged), TokenError, forged.slice(0, 40));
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

test('a single-use mandate is accepted once, however many fresh requests carry it', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => book });
  const mandate = s.mandate({ use: 'single' });
  assert.equal((await verifier.verify(s.agent.signRequest(post(), l2(s, { mandate })))).decision, 'accept');
  for (let i = 0; i < 3; i++) {
    const r = await verifier.verify(s.agent.signRequest(post(), l2(s, { mandate }))); // new nonce, new signature each time
    assert.deepEqual([r.decision, r.reason, r.level], ['refuse', 'mandate-exhausted', 0]);
  }
});

test('a budget mandate: twenty requests of EUR 299 against a EUR 300 mandate commit EUR 299, not EUR 5,980', async () => {
  const s = scenario();
  let committed = 0;
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'book', amount: 29900, currency: 'EUR' }) });
  const mandate = s.mandate({ use: 'budget' });
  for (let i = 0; i < 20; i++) if ((await verifier.verify(s.agent.signRequest(post(), l2(s, { mandate })))).decision === 'accept') committed += 29900;
  assert.equal(committed, 29900);
  // What is left of the budget can still be spent, to the cent and no further.
  const small = createVerifier({ ...s.verifierOptions(), classify: (r) => ({ intent: 'book', amount: JSON.parse(r.body).amount, currency: 'EUR' }) });
  const m2 = s.mandate({ use: 'budget', jti: 'budget-2' });
  const spend = async (amount) => (await small.verify(s.agent.signRequest({ ...post(), body: JSON.stringify({ amount }) }, l2(s, { mandate: m2 })))).reason ?? 'ok';
  assert.deepEqual([await spend(10000), await spend(15000), await spend(5001), await spend(5000), await spend(1)], ['ok', 'ok', 'mandate-exhausted', 'ok', 'mandate-exhausted']);
});

test('a refused request spends nothing, and a repeatable mandate is limited per action only', async () => {
  const s = scenario();
  let action = { intent: 'book', amount: 99999, currency: 'EUR' };
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => action });
  const single = s.mandate({ use: 'single' });
  assert.equal((await verifier.verify(s.agent.signRequest(post(), l2(s, { mandate: single })))).reason, 'limit-exceeded');
  action = book;
  assert.equal((await verifier.verify(s.agent.signRequest(post(), l2(s, { mandate: single })))).decision, 'accept', 'the refusal above did not use the mandate up');
  for (let i = 0; i < 3; i++) assert.equal((await verifier.verify(s.agent.signRequest(post(), l2(s)))).decision, 'accept');
});

test('sub-agents cannot multiply a budget: what a derived mandate spends is spent on its parent too', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'book', amount: 18000, currency: 'EUR' }) });
  const parent = s.mandate({ depth: 1, use: 'budget' }); // EUR 300 in all
  const child = (n) => s.derived(parent, { use: 'budget', jti: 'child-' + n }); // each child is allowed EUR 200
  const go = async (m) => (await verifier.verify(s.subAgent.signRequest(post(), l2(s, { mandate: m })))).reason ?? 'ok';
  assert.deepEqual([await go(child(1)), await go(child(2)), await go(child(3))], ['ok', 'mandate-exhausted', 'mandate-exhausted'], 'EUR 180 then EUR 360 would exceed the parent');
  const store = memoryMandateStore();
  assert.equal(store.consume([{ jti: 'a', use: 'single', intent: 'x', amount: 0, max: null, exp: NOW + 9 }, { jti: 'b', use: 'single', intent: 'x', amount: 0, max: null, exp: NOW + 9 }], NOW), true);
  assert.equal(store.consume([{ jti: 'c', use: 'single', intent: 'x', amount: 0, max: null, exp: NOW + 9 }, { jti: 'b', use: 'single', intent: 'x', amount: 0, max: null, exp: NOW + 9 }], NOW), false);
  assert.equal(store.consume([{ jti: 'c', use: 'single', intent: 'x', amount: 0, max: null, exp: NOW + 9 }], NOW), true, 'all or none: the failed attempt left "c" unused');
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
  const over = await mk({ classify: () => ({ intent: 'book', amount: 99999, currency: 'EUR' }) }).verify(s.agent.signRequest(post(), l2(s)));
  assert.deepEqual([over.decision, over.identified, over.agent], ['refuse', true, s.id.agent.did]);
  const revoked = await mk({ isRevoked: async (d) => d === s.id.agent.did }).verify(s.agent.signRequest(post(), l2(s)));
  assert.deepEqual([revoked.reason, revoked.identified], ['revoked', true]);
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

test('operator by digest: accepted once the relying party holds the bundle, and the header is then much smaller', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'search' }) });
  const get = (o) => s.agent.signRequest({ method: 'GET', url: ORIGIN + '/search' }, { level: 1, now: NOW, ...o });
  const byDigest = get({ operatorByDigest: true }), inline = get({});
  assert.equal((await verifier.verify(byDigest)).reason, 'operator-unknown');
  assert.equal((await verifier.verify(inline)).decision, 'accept');
  assert.equal((await verifier.verify(get({ operatorByDigest: true }))).decision, 'accept', 'learned from the inline request');
  assert.ok(byDigest.headers['agent-trust'].length < inline.headers['agent-trust'].length / 4, `${byDigest.headers['agent-trust'].length} vs ${inline.headers['agent-trust'].length}`);
  // A relying party can also be told about an operator in advance; an expired attestation is refused even from the cache.
  const fresh = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'search' }) });
  fresh.learnOperator(s.bundleFor(s.id.agent.did));
  assert.equal((await fresh.verify(get({ operatorByDigest: true }))).decision, 'accept');
  const later = createVerifier({ ...s.verifierOptions(), now: () => NOW + 40 * DAY, classify: () => ({ intent: 'search' }) });
  later.learnOperator(s.bundleFor(s.id.agent.did));
  assert.equal((await later.verify(s.agent.signRequest({ method: 'GET', url: ORIGIN + '/search' }, { level: 1, now: NOW + 40 * DAY, operatorByDigest: true }))).reason, 'operator-invalid');
});

test('what a verifier remembers lives in its stores: two verifiers that share them act as one, two that do not forget', async () => {
  const s = scenario();
  const single = s.mandate({ use: 'single', jti: 'shared-store' });
  const req = () => s.agent.signRequest(post(), l2(s, { mandate: single, operatorByDigest: true }));
  const shared = { mandateStore: memoryMandateStore(), operatorCache: new Map() };
  const a = createVerifier({ ...s.verifierOptions(), ...shared, classify: () => book }), b = createVerifier({ ...s.verifierOptions(), ...shared, classify: () => book });
  a.learnOperator(s.bundleFor(s.id.agent.did));
  assert.equal((await a.verify(req())).decision, 'accept');
  assert.equal((await b.verify(req())).reason, 'mandate-exhausted', 'the second verifier knows the operator and that the mandate is spent');
  // Separate verifiers, as a server that built one per request would have: nothing is remembered.
  const c = createVerifier({ ...s.verifierOptions(), classify: () => book });
  assert.equal((await c.verify(req())).reason, 'operator-unknown');
  const d = createVerifier({ ...s.verifierOptions(), classify: () => book });
  assert.equal((await d.verify(s.agent.signRequest(post(), l2(s, { mandate: single })))).decision, 'accept', 'a fresh verifier has no record of the use');
});

test('header size: a level 2 request fits the 4096-octet budget when the operator is sent by digest', () => {
  const s = scenario();
  const inline = s.agent.signRequest(post(), l2(s)).headers['agent-trust'].length;
  const compact = s.agent.signRequest(post(), l2(s, { operatorByDigest: true })).headers['agent-trust'].length;
  assert.ok(compact <= 4096, `by digest: ${compact} octets`);
  assert.ok(inline <= 8192, `inline: ${inline} octets`);
  const huge = createAgent({ identity: s.id.agent, operator: 'x'.repeat(9000) });
  assert.throws(() => huge.signRequest(post(), { level: 1, now: NOW }), /limit is 8192/);
});

test('stateless L1: a verifier that keeps no nonce accepts safe requests of at most 60 s, and nothing else', async () => {
  const s = scenario();
  const seen = []; const nonceStore = { add: (k, n) => { seen.push(n); return true; } };
  const verifier = createVerifier({ ...s.verifierOptions(), statelessL1: true, nonceStore, classify: (r) => ({ intent: r.method === 'GET' ? 'search' : 'book', amount: 28000, currency: 'EUR' }) });
  const get = (o) => s.agent.signRequest({ method: 'GET', url: ORIGIN + '/search' }, { level: 1, now: NOW, ...o });
  const req = get({ ttl: 60 });
  assert.equal((await verifier.verify(req)).decision, 'accept');
  assert.equal((await verifier.verify(req)).decision, 'accept', 'a replay within the window is tolerated for a safe request');
  assert.deepEqual(seen, []);
  assert.equal((await verifier.verify(get({ ttl: 61 }))).reason, 'stale');
  assert.equal((await verifier.verify(s.agent.signRequest(post(), l2(s)))).decision, 'accept');
  assert.equal(seen.length, 1, 'a level 2, state-changing request is still tracked');
});

test('receipt: signed by the relying party, bound to the request, and linked to every record it follows from', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => book });
  const first = await verifier.verify(s.agent.signRequest(post(), l2(s)));
  const receipt = verifyToken(first.receipt);
  assert.equal(receipt.iss, s.id.relyingParty.did);
  assert.deepEqual([receipt.type, receipt.decision, receipt.level, receipt.time, receipt.prev], [TYPES.receipt, 'accept', 2, NOW, []]);
  const parents = [sha256(first.receipt), sha256('a parallel branch')];
  const second = await verifier.verify(s.agent.signRequest(post(), l2(s, { provenance: parents })));
  const r2 = verifyToken(second.receipt);
  assert.deepEqual(r2.prev, parents.map((p) => p.toString('base64')));
  assert.notEqual(r2.request, receipt.request);
});

test('receipt: none is signed for a refusal unless the relying party asks for it, and none for level 1', async () => {
  const s = scenario();
  const over = () => ({ intent: 'book', amount: 99999, currency: 'EUR' });
  const quiet = await createVerifier({ ...s.verifierOptions(), classify: over }).verify(s.agent.signRequest(post(), l2(s)));
  assert.deepEqual([quiet.decision, quiet.receipt], ['refuse', null]);
  const loud = await createVerifier({ ...s.verifierOptions(), receiptOnRefuse: true, classify: over }).verify(s.agent.signRequest(post(), l2(s)));
  assert.equal(verifyToken(loud.receipt).decision, 'refuse');
  const v1 = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'search' }) });
  assert.equal((await v1.verify(s.agent.signRequest({ method: 'GET', url: ORIGIN + '/s' }, { level: 1, now: NOW }))).receipt, null);
  const confirm = await createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'contact' }) }).verify(s.agent.signRequest(post(), l2(s, { intent: { verb: 'contact' } })));
  assert.equal(verifyToken(confirm.receipt).decision, 'confirm');
});

test('an action the policy does not list is refused at every level', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'publish' }) });
  assert.equal((await verifier.verify({ method: 'GET', url: '/x', headers: {} })).reason, 'no-policy');
});

test('Web Bot Auth is ignored unless the relying party opts in, and a signed ATL header takes precedence', async () => {
  const s = scenario();
  const { signWebBotAuth } = await import('../tools/make-vectors.js');
  const req = signWebBotAuth(s.id.crawler, { method: 'GET', url: ORIGIN + '/search' });
  const off = await createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'search' }) }).verify(req);
  assert.deepEqual([off.decision, off.level, off.reason], ['refuse', 0, 'insufficient-level']);
  const { createPublicKey } = await import('node:crypto');
  const webBotAuth = { resolveKey: (k) => (k === s.id.crawler.jkt ? { publicKey: createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: s.id.crawler.publicRaw.toString('base64url') }, format: 'jwk' }), operator: 'https://crawler.example' } : null) };
  const on = await createVerifier({ ...s.verifierOptions(), webBotAuth, classify: () => ({ intent: 'search' }) }).verify(req);
  assert.deepEqual([on.decision, on.level, on.via, on.identified, on.operator], ['accept', 1, 'web-bot-auth', true, 'https://crawler.example']);
  const expired = signWebBotAuth(s.id.crawler, { method: 'GET', url: ORIGIN + '/search' }, { now: NOW - 500 });
  assert.equal((await createVerifier({ ...s.verifierOptions(), webBotAuth, classify: () => ({ intent: 'search' }) }).verify(expired)).reason, 'stale');
});

test('the agent library refuses to build what the specification forbids', () => {
  const s = scenario();
  assert.throws(() => s.agent.signRequest(post(), { level: 2, now: NOW }), /mandate/);
  assert.throws(() => s.agent.signRequest(post(), { level: 1, ttl: 301, now: NOW }), /ttl/);
  assert.throws(() => s.agent.signRequest({ method: 'GET', url: '/relative' }, { now: NOW }), /absolute/);
  assert.throws(() => issueMandate(s.id.principal, { agent: s.id.agent.did, audience: [ORIGIN, 'https://b.example'], scope: [{ intent: 'book' }], nbf: 0, exp: 1 }), /exactly one relying party/);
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
  const live = { mandate: s.mandate({ audience: origin, nbf: now - 60, exp: now + 600 }), principal: s.proof({ audience: origin, exp: now + 600 }) };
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
    assert.deepEqual([over.status, over.headers.get('agent-trust-required'), over.headers.get('agent-trust-receipt')], [403, null, null]);

    const confirm = await send(agent.signRequest({ method: 'POST', url: origin + '/messages', body: '{}' }, { level: 2, intent: { verb: 'contact' }, ...live }));
    assert.equal(confirm.status, 202);

    const read = await fetch(origin + '/rooms');
    assert.equal(read.status, 200);
    const policy = await (await fetch(origin + POLICY_PATH)).json();
    assert.deepEqual([policy.actions.book['min-level'], policy['atl-version']], [2, '0.3']);
    assert.deepEqual(handled, [2, 0]);
  } finally { server.close(); }
});

test('only the check itself stands in the way: right content under the wrong type, the wrong key binding, or another algorithm', async () => {
  const s = scenario();
  const verifier = () => createVerifier({ ...s.verifierOptions(), classify: () => book });
  const claimsOf = (t) => { const { iss, type, ...c } = verifyToken(t); return c; };
  // A token with every claim of a valid mandate, signed by the principal, but typed as something else.
  const mistyped = signToken('atl-principal-proof', claimsOf(s.mandate()), s.id.principal);
  const r1 = await verifier().verify(s.agent.signRequest(post(), l2(s, { mandate: mistyped })));
  assert.deepEqual([r1.decision, r1.reason], ['refuse', 'mandate-invalid']);
  // An operator attestation that names this agent correctly but is bound to another key.
  const att = signToken(TYPES.operator, { sub: s.id.agent.did, cnf: { jkt: s.id.subAgent.jkt }, iat: NOW - 1, exp: NOW + DAY }, s.id.operator);
  const anchor = issueAnchorAttestation(s.id.anchorA, { operator: s.id.operator.did, iat: NOW - 1, exp: NOW + DAY });
  const misbound = createAgent({ identity: s.id.agent, operator: operatorBundle(att, [anchor]) });
  const r2 = await verifier().verify(misbound.signRequest(post(), l2(s)));
  assert.deepEqual([r2.decision, r2.reason, r2.identified], ['refuse', 'operator-invalid', false]);
  // A token whose Ed25519 signature is genuine over a header that announces another algorithm.
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const input = `${b64({ alg: 'HS256', typ: 'atl-mandate+jwt', kid: s.id.principal.keyId })}.${b64({ ...claimsOf(s.mandate()), iss: s.id.principal.did })}`;
  const otherAlg = `${input}.${sign(s.id.principal.privateKey, input).toString('base64url')}`;
  assert.throws(() => verifyToken(otherAlg), /unsupported algorithm/);
  const r3 = await verifier().verify(s.agent.signRequest(post(), l2(s, { mandate: otherAlg })));
  assert.deepEqual([r3.decision, r3.reason], ['refuse', 'mandate-invalid']);
  // Control: the same three constructions, done right, are accepted.
  assert.equal((await verifier().verify(s.agent.signRequest(post(), l2(s, { mandate: signToken(TYPES.mandate, claimsOf(s.mandate()), s.id.principal) })))).decision, 'accept');
});

test('MCP: a replayed tool call is refused, a single-use mandate is spent once, and an accepted call gets a receipt', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: (c) => (c.name === 'book_hotel_room' ? { intent: 'book', amount: c.arguments.amount, currency: 'EUR' } : {}) });
  const single = s.mandate({ use: 'single', jti: 'mcp-single' });
  const call = () => s.agent.signToolCall({ server: ORIGIN, name: 'book_hotel_room', arguments: { amount: 28000 } }, { level: 2, intent: 'book', mandate: single, principal: s.proof(), now: NOW });
  const first = call();
  const ok = await verifier.verifyToolCall(first);
  assert.deepEqual([ok.decision, ok.level, ok.via, verifyToken(ok.receipt).decision], ['accept', 2, 'atl-mcp', 'accept']);
  assert.equal((await verifier.verifyToolCall(first)).reason, 'replay');
  assert.equal((await verifier.verifyToolCall(call())).reason, 'mandate-exhausted');
  const { mcpRefusal } = await import('../verifier/index.js');
  assert.deepEqual(mcpRefusal('7', { decision: 'refuse', required: 2 }), { jsonrpc: '2.0', id: '7', error: { code: -32001, message: 'refused', data: { requiredLevel: 2 } } });
});

test('edge: steps 1 to 5 only - a valid header passes at L1 whatever the mandate says, a forged one is refused, none passes at L0', async () => {
  const s = scenario();
  const edge = createVerifier({ ...s.verifierOptions(), classify: () => ({}) });
  const over = s.agent.signRequest(post(), l2(s, { mandate: s.mandate({ scope: [{ intent: 'contact' }] }) }));
  assert.deepEqual(await edge.verifyEdge(over), { decision: 'pass', level: 1, reason: null, claimed: 2, identified: true, agent: s.id.agent.did, operator: s.id.operator.did, via: 'atl' });
  const forged = { ...over, headers: { ...over.headers, signature: 'atl=:' + Buffer.alloc(64).toString('base64') + ':' } };
  assert.deepEqual([(await edge.verifyEdge(forged)).decision, (await edge.verifyEdge(forged)).reason], ['refuse', 'bad-signature']);
  assert.deepEqual([(await edge.verifyEdge({ method: 'GET', url: '/', headers: {} })).decision, (await edge.verifyEdge({ method: 'GET', url: '/', headers: {} })).level], ['pass', 0]);
});

test('an intent may be given as a verb or as { verb, params }, with the same header either way', () => {
  const s = scenario();
  const a = s.agent.signRequest(post(), { level: 1, intent: 'book', now: NOW, nonce: 'n' });
  const b = s.agent.signRequest(post(), { level: 1, intent: { verb: 'book' }, now: NOW, nonce: 'n' });
  assert.equal(a.headers['agent-trust'], b.headers['agent-trust']);
  assert.match(a.headers['agent-trust'], /intent=book/);
});

// ---------------------------------------------------------------- giving a spend back (proposed for Draft 0.5)

test('release: what an accepted request spent is given back once, on the whole chain, and a refusal has nothing to give back', async () => {
  const s = scenario();
  const verifier = createVerifier({ ...s.verifierOptions(), classify: () => ({ intent: 'book', amount: 18000, currency: 'EUR' }) });
  const parent = s.mandate({ depth: 1, use: 'budget' }); // EUR 300 in all
  const child = (n) => s.derived(parent, { use: 'budget', jti: 'rel-child-' + n }); // each child is allowed EUR 200
  const go = (m) => verifier.verify(s.subAgent.signRequest(post(), l2(s, { mandate: m })));

  const first = await go(child(1));
  assert.equal(first.decision, 'accept');
  const second = await go(child(2));
  assert.equal(second.reason, 'mandate-exhausted', 'control: EUR 180 is spent on the parent, a second EUR 180 does not fit');
  assert.equal(await verifier.release(second), false, 'a refused request spent nothing');

  assert.equal(await verifier.release(first), true);
  assert.equal(await verifier.release(first), false, 'the same spend is not given back twice');
  const third = await go(child(2));
  assert.equal(third.decision, 'accept', 'the parent has its EUR 180 back');
  assert.equal((await go(child(3))).reason, 'mandate-exhausted', 'and only that: asking twice did not make room for two');
  // The child's own record came back as well: its EUR 200 holds EUR 180 again only if the first EUR 180 was given back.
  assert.equal(await verifier.release(third), true);
  assert.equal((await go(child(1))).decision, 'accept', 'the first child spends its own budget again');
  assert.equal((await go(child(1))).reason, 'mandate-exhausted', 'once: EUR 360 does not fit its EUR 200');

  // What was spent rides on the result without being part of it: it is never serialized to a caller.
  assert.ok(!JSON.stringify(first).includes('rel-child-1') && !('spent' in first) && Object.keys(first).every((k) => typeof k === 'string'));
  assert.equal(await verifier.release({ ...first }), false, 'a copy of the result gives nothing back');
  assert.equal(await verifier.release(null), false);
});

test('release: bound to one recorded spend - once, what was recorded, on the whole chain, never below zero, never invented', async () => {
  const store = memoryMandateStore();
  const parent = (amount) => ({ jti: 'p', use: 'budget', intent: 'pay', amount, max: 300, exp: NOW + 60 });
  const child = (amount) => ({ jti: 'c', use: 'budget', intent: 'pay', amount, max: 200, exp: NOW + 60 });
  const holds = (jti) => store.peek(jti, 'pay');

  assert.equal(store.consume([parent(180), child(180)], NOW, 'A'), true);
  assert.deepEqual([holds('p'), holds('c')], [{ used: 1, spent: 180 }, { used: 1, spent: 180 }]);
  assert.equal(store.consume([parent(180), child(180)], NOW, 'B'), false, 'control: neither has room for a second 180');

  assert.equal(store.release('never-spent', [parent(180), child(180)], NOW), false, 'a release cannot be invented');
  assert.throws(() => store.release('A', [{ ...parent(180), jti: 'someone-else' }], NOW), /does not name the mandates/);
  assert.throws(() => store.release('A', [parent(180)], NOW), /does not name the mandates/, 'part of the chain is not the chain');
  assert.deepEqual([holds('p'), holds('c')], [{ used: 1, spent: 180 }, { used: 1, spent: 180 }], 'a refused release changed nothing');

  assert.equal(store.release('A', [parent(999999), child(999999)], NOW), true, 'the amount the caller writes is ignored');
  assert.deepEqual([holds('p'), holds('c')], [{ used: 0, spent: 0 }, { used: 0, spent: 0 }]);
  for (let i = 0; i < 5; i++) assert.equal(store.release('A', [parent(180), child(180)], NOW), false, 'the same release again is a no-op');
  assert.deepEqual([holds('p'), holds('c')], [{ used: 0, spent: 0 }, { used: 0, spent: 0 }]);

  assert.equal(store.consume([parent(201), child(201)], NOW, 'C'), false, 'the child still stops at 200');
  assert.equal(store.consume([parent(200), child(200)], NOW, 'D'), true);
  assert.equal(store.consume([parent(101)], NOW, 'E'), false, '200 + 101 would pass the parent\'s 300');
  assert.equal(store.consume([parent(100)], NOW, 'F'), true);
  assert.equal(store.consume([{ jti: 'other', use: 'budget', intent: 'pay', amount: 1, max: 300, exp: NOW + 60 }], NOW, 'D'), false, 'an identifier is recorded once');
  assert.equal(holds('other'), null);

  assert.deepEqual([store.release('F', [parent(0)], NOW), store.release('D', [parent(0), child(0)], NOW), store.release('F', [parent(0)], NOW), store.release('D', [parent(0), child(0)], NOW)], [true, true, false, false]);
  assert.deepEqual([holds('p'), holds('c')], [{ used: 0, spent: 0 }, { used: 0, spent: 0 }]);

  // A single-use mandate: used once, given back once, used once. A refused attempt recorded nothing to give back.
  const one = { jti: 'one', use: 'single', intent: 'pay', amount: 0, max: null, exp: NOW + 60 };
  assert.deepEqual([store.consume([one], NOW, 's1'), store.consume([one], NOW, 's2'), store.release('s1', [one], NOW), store.release('s1', [one], NOW)], [true, false, true, false]);
  assert.deepEqual([store.consume([one], NOW, 's3'), store.consume([one], NOW, 's4'), store.release('s2', [one], NOW)], [true, false, false]);
  assert.deepEqual(holds('one'), { used: 1, spent: 0 });

  // A spend with no identifier is spent and cannot be given back (the two-argument form older stores implement).
  assert.equal(store.consume([{ jti: 'plain', use: 'single', intent: 'pay', amount: 0, max: null, exp: NOW + 60 }], NOW), true);
});

test('release: a released request is still a replay, and a store without release keeps the spend and says so', async () => {
  const s = scenario();
  for (const use of ['single', 'budget']) {
    const store = memoryMandateStore();
    const verifier = createVerifier({ ...s.verifierOptions(), mandateStore: store, classify: () => ({ intent: 'book', amount: 18000, currency: 'EUR' }) });
    const mandate = s.mandate({ use, jti: 'replay-' + use }); // EUR 300 in all
    const failed = s.agent.signRequest(post(), l2(s, { mandate }));
    const first = await verifier.verify(failed);
    assert.equal(first.decision, 'accept');
    assert.equal(await verifier.release(first), true);
    assert.deepEqual(store.peek('replay-' + use, 'book'), { used: 0, spent: 0 });
    // The exact bytes of the released request, sent again: a replay, and the attempt spends nothing.
    const again = await verifier.verify(failed);
    assert.deepEqual([again.decision, again.reason], ['refuse', 'replay']);
    assert.equal(await verifier.release(again), false);
    assert.deepEqual(store.peek('replay-' + use, 'book'), { used: 0, spent: 0 });
    // A freshly signed request uses what was given back.
    assert.equal((await verifier.verify(s.agent.signRequest(post(), l2(s, { mandate })))).decision, 'accept');
    assert.equal(await verifier.release(first), false, 'the first decision cannot be released a second time');
    assert.equal(store.peek('replay-' + use, 'book').used, 1);
  }

  const consumeOnly = { consume: () => true };
  const verifier = createVerifier({ ...s.verifierOptions(), mandateStore: consumeOnly, classify: () => book });
  const r = await verifier.verify(s.agent.signRequest(post(), l2(s)));
  assert.equal(r.decision, 'accept');
  await assert.rejects(() => verifier.release(r), /does not implement release/);
});

test('release: what a server says inside a JSON-RPC answer, and the outcomes that give a spend back', () => {
  for (const [answer, want] of [
    [{ id: 1, result: { _meta: { agentTrustAction: 'not-performed' } } }, true],
    [{ id: 1, error: { code: -32000, data: { agentTrustAction: 'not-performed' } } }, true],
    [{ id: 1, result: { isError: true } }, false],
    [{ id: 1, error: { code: -32602 } }, false],
    [{ id: 1, result: { _meta: { agentTrustAction: 'performed' } } }, false],
    [{ id: 1, error: { code: -32000, data: 'not-performed' } }, false],
    [null, false],
  ]) assert.equal(answerNotPerformed(answer), want, JSON.stringify(answer));
  assert.deepEqual(Object.entries(OUTCOMES).filter(([, back]) => back).map(([k]) => k).sort(), ['confirmation-unavailable', 'not-performed', 'not-sent']);
  assert.deepEqual([releasesOn('timeout'), releasesOn('unknown-error'), releasesOn('performed')], [false, false, false]);
  assert.throws(() => releasesOn('probably-fine'), /unknown outcome/);
});

test('middleware: a confirmation nobody can give does not use up a single-use mandate', async () => {
  const s = scenario();
  let origin;
  const classify = () => ({ intent: 'contact' }); // policy: contact needs a confirmation
  let verifier;
  const server = http.createServer((req, res) => middleware(verifier)(req, res, () => { res.writeHead(200); res.end('done'); }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  verifier = createVerifier({ ...s.verifierOptions(), origin, classify, now: undefined });
  try {
    const now = Math.floor(Date.now() / 1000);
    const bundle = operatorBundle(issueOperatorAttestation(s.id.operator, { agent: s.id.agent.did, iat: now, exp: now + 600 }), [issueAnchorAttestation(s.id.anchorA, { operator: s.id.operator.did, iat: now, exp: now + 600 })]);
    const agent = createAgent({ identity: s.id.agent, operator: bundle });
    const single = s.mandate({ audience: origin, nbf: now - 60, exp: now + 600, use: 'single', jti: 'confirm-single' });
    const principal = s.proof({ audience: origin, exp: now + 600 });
    const seen = [];
    for (let i = 0; i < 3; i++) {
      const r = agent.signRequest({ method: 'POST', url: origin + '/messages', body: '{}' }, { level: 2, intent: { verb: 'contact' }, mandate: single, principal });
      const res = await fetch(r.url, { method: 'POST', headers: r.headers, body: r.body });
      seen.push([res.status, res.headers.get('agent-trust-released')]);
    }
    assert.deepEqual(seen, [[202, '?1'], [202, '?1'], [202, '?1']], 'without the release the second attempt is refused: the mandate was used by a call that never ran');
  } finally { server.close(); }
});

// ---------------------------------------------------------------- mandate and principal proof by digest (proposed for Draft 0.5)

test('by digest: a held value is verified again each time - it expires, it stays bound to its agent, and a store that lies is not believed', async () => {
  const s = scenario();
  let clock = NOW;
  const held = memoryHeldStore();
  const options = (extra = {}) => ({ ...s.verifierOptions(), now: () => clock, heldStore: held, classify: () => ({ intent: 'book', amount: 18000, currency: 'EUR' }), ...extra });
  const verifier = createVerifier(options());
  const mandate = s.mandate({ jti: 'held-1' }), principal = s.proof(); // the mandate expires at NOW + 1 day
  const send = (agent, o) => verifier.verify(agent.signRequest(post(), { level: 2, intent: { verb: 'book' }, mandate, principal, now: clock, ...o }));
  const byDigest = { mandateByDigest: true, principalByDigest: true };

  assert.equal((await send(s.agent, byDigest)).reason, 'mandate-unknown', 'control: nothing is held yet');
  assert.equal((await send(s.agent, {})).decision, 'accept');
  assert.equal(held.size(), 2, 'the mandate and the principal proof are held');
  const r = await send(s.agent, { ...byDigest, operatorByDigest: true });
  assert.equal(r.decision, 'accept');
  assert.ok(r.receipt, 'a request by digest gets its receipt like any other');

  // Another agent that learned the digests gains nothing: the held mandate names its agent and its key.
  assert.equal((await send(s.subAgent, byDigest)).reason, 'mandate-invalid');

  // A second verifier of the same relying party knows them only if it shares the store.
  const alone = createVerifier(options({ heldStore: memoryHeldStore() }));
  assert.equal((await alone.verify(s.agent.signRequest(post(), { level: 2, intent: { verb: 'book' }, mandate, principal, now: clock, ...byDigest }))).reason, 'mandate-unknown');
  const sharing = createVerifier(options());
  assert.equal((await sharing.verify(s.agent.signRequest(post(), { level: 2, intent: { verb: 'book' }, mandate, principal, now: clock, ...byDigest }))).decision, 'accept');

  // A store that returns something else for a digest is not believed.
  const lying = createVerifier(options({ heldStore: { get: (kind) => (kind === 'mandate' ? s.mandate({ jti: 'another' }) : principal), put() {} } }));
  assert.equal((await lying.verify(s.agent.signRequest(post(), { level: 2, intent: { verb: 'book' }, mandate, principal, now: clock, ...byDigest }))).reason, 'mandate-unknown');
  const lyingAboutPrincipal = createVerifier(options({ heldStore: { get: (kind) => (kind === 'mandate' ? mandate : s.proof({ exp: NOW + 5 })), put() {} } }));
  assert.equal((await lyingAboutPrincipal.verify(s.agent.signRequest(post(), { level: 2, intent: { verb: 'book' }, mandate, principal, now: clock, ...byDigest }))).reason, 'principal-unknown');

  // Time passes. The memory store drops what has expired; a store that kept it anyway changes nothing, because the
  // mandate is verified again and it has expired.
  clock = NOW + DAY + 1;
  assert.equal((await send(s.agent, byDigest)).reason, 'mandate-unknown');
  const hoarding = createVerifier(options({ heldStore: { get: (kind) => (kind === 'mandate' ? mandate : principal), put() {} } }));
  assert.equal((await hoarding.verify(s.agent.signRequest(post(), { level: 2, intent: { verb: 'book' }, mandate, principal, now: clock, ...byDigest }))).reason, 'mandate-expired');
});

test('by digest: a member is given once, and a mandate that did not verify is not held', async () => {
  const s = scenario();
  const held = memoryHeldStore();
  const verifier = createVerifier({ ...s.verifierOptions(), heldStore: held, classify: () => ({ intent: 'book', amount: 18000, currency: 'EUR' }) });
  const sign = (o) => s.agent.signRequest(post(), l2(s, o));
  // Both forms of one member: malformed, whichever member it is.
  for (const extra of ['mandate-digest=:' + Buffer.alloc(32, 1).toString('base64') + ':', 'principal-digest=:' + Buffer.alloc(32, 1).toString('base64') + ':']) {
    const r = sign({});
    r.headers['agent-trust'] += ', ' + extra;
    assert.equal((await verifier.verify(r)).reason, 'malformed', extra);
  }
  // A digest of the wrong length is malformed, not unknown.
  const short = sign({ mandateByDigest: true });
  short.headers['agent-trust'] = short.headers['agent-trust'].replace(/mandate-digest=:[^:]+:/, 'mandate-digest=:' + Buffer.alloc(16, 1).toString('base64') + ':');
  assert.equal((await verifier.verify(short)).reason, 'malformed');
  assert.equal(held.size(), 0, 'control: nothing has been held so far');

  // Refused for its audience: not held. Refused for its amount only: held, because the mandate itself verified.
  const elsewhere = s.mandate({ audience: 'https://other.example', jti: 'elsewhere' });
  assert.equal((await verifier.verify(sign({ mandate: elsewhere }))).reason, 'wrong-audience');
  assert.equal(held.size(), 0);
  const small = s.mandate({ jti: 'small', scope: [{ intent: 'book', maxAmount: 100, currency: 'EUR' }] });
  assert.equal((await verifier.verify(sign({ mandate: small }))).reason, 'limit-exceeded');
  assert.equal(held.size(), 2);
  assert.equal((await verifier.verify(sign({ mandate: small, mandateByDigest: true, principalByDigest: true }))).reason, 'limit-exceeded', 'by digest it is the same mandate, with the same limit');

  // The store is bounded.
  const tiny = memoryHeldStore(2);
  for (let i = 0; i < 5; i++) tiny.put('mandate', 'd' + i, 'm' + i, NOW + DAY * 400);
  assert.ok(tiny.size() <= 2 && tiny.get('mandate', 'd4') === 'm4');
  assert.equal(tiny.get('principal', 'd4'), null, 'kinds are separate');
});

// ---------------------------------------------------------------- the hint: which members to send inline (proposed for Draft 0.5)

test('inline hint: a refusal for a digest this relying party does not hold names exactly the members to resend, and nothing else is hinted', async () => {
  const s = scenario();
  const classify = () => ({ intent: 'book', amount: 18000, currency: 'EUR' });
  const verifier = createVerifier({ ...s.verifierOptions(), classify });
  const mandate = s.mandate({ jti: 'hint-1' }), principal = s.proof();
  const send = (v, o) => v.verify(s.agent.signRequest(post(), { level: 2, intent: { verb: 'book' }, mandate, principal, now: NOW, ...o }));
  const pick = (r) => [r.decision, r.reason, r.inline];

  assert.deepEqual(pick(await send(verifier, { operatorByDigest: true, mandateByDigest: true, principalByDigest: true })), ['refuse', 'operator-unknown', ['operator']], 'the operator comes first: nothing later is looked at before the agent is identified');
  assert.deepEqual(pick(await send(verifier, { mandateByDigest: true, principalByDigest: true })), ['refuse', 'mandate-unknown', ['mandate', 'principal']], 'both are named, so that one retry is enough');
  assert.deepEqual(pick(await send(verifier, { principalByDigest: true })), ['refuse', 'principal-unknown', ['principal']]);
  assert.deepEqual(pick(await send(verifier, {})), ['accept', null, null]);
  assert.deepEqual(pick(await send(verifier, { mandateByDigest: true, principalByDigest: true, principal: s.proof({ exp: NOW + 7200 }) })), ['refuse', 'principal-unknown', ['principal']], 'the mandate is held now: only the principal proof is asked for');
  assert.deepEqual(pick(await send(verifier, { operatorByDigest: true, mandateByDigest: true, principalByDigest: true })), ['accept', null, null]);

  // Every other refusal says nothing: the hint is not a way to learn which verification failed.
  const elsewhere = s.mandate({ jti: 'hint-2', audience: 'https://other.example' });
  assert.deepEqual(pick(await verifier.verify(s.agent.signRequest(post(), l2(s, { mandate: elsewhere })))), ['refuse', 'wrong-audience', null]);
  const stranger = await verifier.verify(s.subAgent.signRequest(post(), { level: 2, intent: { verb: 'book' }, mandate, principal, now: NOW, mandateByDigest: true, principalByDigest: true }));
  assert.deepEqual(pick(stranger), ['refuse', 'mandate-invalid', null], 'a held mandate that is not this agent\'s: no hint');
  const tampered = s.agent.signRequest(post(), l2(s));
  tampered.headers['agent-trust'] = tampered.headers['agent-trust'].replace('trust-level=2', 'trust-level=3');
  assert.deepEqual(pick(await verifier.verify(tampered)), ['refuse', 'bad-signature', null]);

  // A relying party may decline to hint: the refusal then looks like any other.
  const silent = createVerifier({ ...s.verifierOptions(), classify, inlineHint: false });
  assert.deepEqual(pick(await send(silent, { mandateByDigest: true, principalByDigest: true })), ['refuse', 'mandate-unknown', null]);
  assert.deepEqual(pick(await send(createVerifier({ ...s.verifierOptions(), classify, inlineHint: false }), { operatorByDigest: true })), ['refuse', 'operator-unknown', null]);

  // The edge (steps 1 to 5) hints for the operator, and its result is otherwise unchanged.
  const edge = createVerifier({ ...s.verifierOptions(), classify });
  const e = await edge.verifyEdge(s.agent.signRequest({ method: 'GET', url: ORIGIN + '/search' }, { level: 1, now: NOW, operatorByDigest: true }));
  assert.deepEqual([e.decision, e.reason, e.inline], ['refuse', 'operator-unknown', ['operator']]);
  assert.ok(!('inline' in (await edge.verifyEdge(s.agent.signRequest({ method: 'GET', url: ORIGIN + '/search' }, { level: 1, now: NOW })))));
});

test('inline hint over the wire: the middleware and the MCP error carry it, the agent reads it and one retry is enough', async () => {
  const s = scenario();
  let origin, verifier;
  const server = http.createServer((req, res) => middleware(verifier)(req, res, () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  verifier = createVerifier({ ...s.verifierOptions(), origin, classify: () => ({ intent: 'book', amount: 18000, currency: 'EUR' }), now: undefined });
  try {
    const now = Math.floor(Date.now() / 1000);
    const agent = createAgent({ identity: s.id.agent, operator: operatorBundle(issueOperatorAttestation(s.id.operator, { agent: s.id.agent.did, iat: now, exp: now + 600 }), [issueAnchorAttestation(s.id.anchorA, { operator: s.id.operator.did, iat: now, exp: now + 600 })]) });
    const tokens = { mandate: s.mandate({ audience: origin, nbf: now - 60, exp: now + 600, jti: 'hint-wire' }), principal: s.proof({ audience: origin, exp: now + 600 }) };
    const attempt = async (options) => {
      const r = agent.signRequest({ method: 'POST', url: origin + '/reservations', body: JSON.stringify({ amount: 18000 }) }, { level: 2, intent: { verb: 'book' }, ...tokens, ...options });
      const res = await fetch(r.url, { method: 'POST', headers: r.headers, body: r.body });
      return { status: res.status, hint: inlineFromResponse(res.headers), body: await res.json(), octets: r.headers['agent-trust'].length };
    };
    // What an agent does: send by digest; if refused with a hint, send once more with those members inline.
    let options = { operatorByDigest: true, mandateByDigest: true, principalByDigest: true };
    const trail = [];
    for (let i = 0; i < 4; i++) {
      const r = await attempt(options);
      trail.push([r.status, r.hint]);
      assert.deepEqual(r.status === 403 ? r.body : {}, r.status === 403 ? { error: 'refused' } : {}, 'the body of a refusal says nothing more than before');
      if (r.status !== 403) break;
      options = withInline(options, r.hint);
    }
    assert.deepEqual(trail, [[403, ['operator']], [403, ['mandate', 'principal']], [200, null]], 'operator first (the agent is not yet identified), then both tokens, then accepted');
    const compact = await attempt({ operatorByDigest: true, mandateByDigest: true, principalByDigest: true });
    assert.deepEqual([compact.status, compact.hint], [200, null]);
    assert.ok(compact.octets < 400, compact.octets + ' octets');
  } finally { server.close(); }

  // The MCP error: the hint sits beside the required level, and only when there is one.
  assert.deepEqual(mcpRefusal(7, { decision: 'refuse', required: null, inline: ['mandate', 'principal'] }).error, { code: -32001, message: 'refused', data: { inline: ['mandate', 'principal'] } });
  assert.deepEqual(mcpRefusal(7, { decision: 'refuse', required: 2, inline: ['operator'] }).error.data, { requiredLevel: 2, inline: ['operator'] });
  assert.deepEqual(mcpRefusal(7, { decision: 'refuse', required: null, inline: null }).error, { code: -32001, message: 'refused' });

  // The agent reads the hint from headers of any shape and from a JSON-RPC error, and ignores anything else.
  assert.deepEqual(inlineFromResponse({ 'Agent-Trust-Inline': 'mandate, principal' }), ['mandate', 'principal']);
  assert.deepEqual(inlineFromResponse(new Headers({ 'agent-trust-inline': 'operator' })), ['operator']);
  assert.deepEqual(inlineFromResponse({ jsonrpc: '2.0', id: 1, error: { code: -32001, message: 'refused', data: { inline: ['principal'] } } }), ['principal']);
  for (const junk of [{}, null, { 'agent-trust-inline': '' }, { 'agent-trust-inline': 'mandate, password' }, { 'agent-trust-inline': 'mandate, mandate' }, { 'agent-trust-inline': 'operator, mandate, principal, operator' }, { error: { data: { inline: 'mandate' } } }, { error: { data: { inline: [] } } }, { error: { data: {} } }]) assert.equal(inlineFromResponse(junk), null, JSON.stringify(junk));
  // The retry options: what was asked for goes inline, the rest stays by digest; with no hint, everything goes inline.
  const byDigest = { level: 2, operatorByDigest: true, mandateByDigest: true, principalByDigest: true };
  assert.deepEqual(withInline(byDigest, ['mandate']), { level: 2, operatorByDigest: true, mandateByDigest: false, principalByDigest: true });
  assert.deepEqual(withInline(byDigest, null), { level: 2, operatorByDigest: false, mandateByDigest: false, principalByDigest: false });
});
