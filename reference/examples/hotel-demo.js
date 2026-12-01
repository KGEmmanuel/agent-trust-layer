// End-to-end demonstration on one machine: a relying party (a hotel site) and an agent, over real HTTP.
// Run: node examples/hotel-demo.js
import http from 'node:http';
import { identityFromSeed } from '../core/keys.js';
import { issueOperatorAttestation, issueAnchorAttestation, operatorBundle, issueMandate, issuePrincipalProof } from '../core/issue.js';
import { verifyToken } from '../core/token.js';
import { createAgent, receiptFromResponse } from '../agent/index.js';
import { createVerifier, middleware } from '../verifier/index.js';

const [agentKey, operator, anchor, marie, personhood, hotel] = Array.from({ length: 6 }, () => identityFromSeed());
const now = Math.floor(Date.now() / 1000);

// --- The hotel: a policy, a way to qualify each request, and the middleware in front of its handlers.
let origin;
// ONE verifier for the life of the server: it remembers which mandates have been used. A verifier built for each
// request would forget, and a single-use mandate could then be spent again.
let verifier;
const server = http.createServer((req, res) => {
  verifier ??= createVerifier({
    origin, identity: hotel, trustAnchors: [anchor.did], principalIssuers: [personhood.did],
    policy: { read: { minLevel: 0 }, book: { minLevel: 2 }, pay: { minLevel: 3, confirm: true } },
    classify: (r) => {
      if (r.method === 'GET') return { intent: 'read' };
      const b = JSON.parse(r.body.toString() || '{}');
      return { intent: r.url === '/transfers' ? 'pay' : 'book', amount: b.amount, currency: b.currency };
    },
  });
  middleware(verifier)(req, res, () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, level: req.atl.level })); });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
origin = `http://127.0.0.1:${server.address().port}`;

// --- The operator attests its agent; an anchor attests the operator.
const agent = createAgent({
  identity: agentKey,
  operator: operatorBundle(
    issueOperatorAttestation(operator, { agent: agentKey.did, iat: now, exp: now + 3600 }),
    [issueAnchorAttestation(anchor, { operator: operator.did, iat: now, exp: now + 3600 })]),
});

// --- Marie delegates: book ONE hotel room, up to EUR 300, for 24 hours, with this site only, no sub-delegation.
const mandate = issueMandate(marie, { agent: agentKey.did, scope: [{ intent: 'book', maxAmount: 30000, currency: 'EUR' }], audience: origin, nbf: now - 60, exp: now + 86400, depth: 0, use: 'single' });
const principal = issuePrincipalProof(personhood, { principal: marie.did, audience: origin, exp: now + 86400 });
const l2 = { level: 2, intent: { verb: 'book', params: { object: 'lodging' } }, mandate, principal };

const run = async (label, request) => {
  const res = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body ?? undefined });
  const receipt = receiptFromResponse(Object.fromEntries(res.headers));
  const r = receipt ? verifyToken(receipt) : null;
  console.log(`${label.padEnd(58)} HTTP ${res.status}` + (res.headers.get('agent-trust-required') ? `  required: ${res.headers.get('agent-trust-required')}` : '') + (r ? `  receipt: ${r.decision}, level ${r.level}` : ''));
};
const booking = (amount) => ({ method: 'POST', url: origin + '/reservations', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount, currency: 'EUR' }) });

await run('1. Anonymous read of a public page', { method: 'GET', url: origin + '/rooms' });
await run('2. Anonymous booking attempt', booking(28000));
await run('3. Mandated booking, EUR 280 (limit EUR 300)', agent.signRequest(booking(28000), l2));
await run('4. Same mandate again, freshly signed: its single use is spent', agent.signRequest(booking(28000), l2));
const second = { ...l2, mandate: issueMandate(marie, { agent: agentKey.did, scope: [{ intent: 'book', maxAmount: 30000, currency: 'EUR' }], audience: origin, nbf: now - 60, exp: now + 86400, use: 'single' }) };
await run('4b. A new mandate, EUR 450: above its limit', agent.signRequest(booking(45000), second));
const hijacked = agent.signRequest({ ...booking(28000), url: origin + '/transfers' }, second);
await run('5. Hijacked agent declares "book" but targets a transfer', hijacked);
const signed = agent.signRequest(booking(28000), second);
signed.body = JSON.stringify({ amount: 1, currency: 'EUR' });
await run('6. Body altered after signature', signed);
server.close();
