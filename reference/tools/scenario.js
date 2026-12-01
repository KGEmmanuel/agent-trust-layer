// A fixed, reproducible world for the test vectors and the tests: one relying party (a hotel), one agent,
// its operator, two anchors (one accepted, one not), a principal and a principal-verification service.
// Every key is a TEST key derived from a public label. Never use them outside tests.
import { testIdentity } from '../core/keys.js';
import { issueOperatorAttestation, issueAnchorAttestation, operatorBundle, issueMandate, deriveMandate, issuePrincipalProof } from '../core/issue.js';
import { createAgent } from '../agent/index.js';

export const NOW = 1796115600; // 2026-12-01T09:00:00Z
export const ORIGIN = 'https://hotel.example';
export const DAY = 86400;

export const POLICY = {
  read: { minLevel: 0 },
  search: { minLevel: 1 },
  book: { minLevel: 2 },
  submit: { minLevel: 2, limits: { perHour: 10 } },
  contact: { minLevel: 2, confirm: true },
  pay: { minLevel: 3, confirm: true },
};

export function scenario() {
  const id = Object.fromEntries(['agent', 'subAgent', 'operator', 'anchorA', 'anchorB', 'principal', 'personhood', 'rogueIssuer', 'relyingParty', 'crawler'].map((n) => [n, testIdentity(n)]));
  const validity = { iat: NOW - DAY, exp: NOW + 30 * DAY };
  const bundleFor = (agentDid, anchors = [id.anchorA]) => operatorBundle(
    issueOperatorAttestation(id.operator, { agent: agentDid, agentType: 'assistant', modelFamily: 'example', version: '1', ...validity }),
    anchors.map((a) => issueAnchorAttestation(a, { operator: id.operator.did, ...validity })),
  );
  const agent = createAgent({ identity: id.agent, operator: bundleFor(id.agent.did) });
  const subAgent = createAgent({ identity: id.subAgent, operator: bundleFor(id.subAgent.did) });
  const window = { nbf: NOW - 3600, exp: NOW + DAY };
  // The identifier of a mandate is fixed here so that the vectors are reproducible; a real mandate draws a random one.
  const mandate = (over = {}) => issueMandate(id.principal, {
    agent: id.agent.did, audience: ORIGIN, depth: 0, use: 'repeat', jti: 'mandate-' + JSON.stringify(over).length, ...window,
    scope: [{ intent: 'book', maxAmount: 30000, currency: 'EUR' }, { intent: 'submit' }, { intent: 'contact' }, { intent: 'pay', maxAmount: 30000, currency: 'EUR' }],
    ...over,
  });
  const derived = (parent, over = {}) => deriveMandate(id.agent, parent, {
    agent: id.subAgent.did, audience: ORIGIN, depth: 0, use: 'repeat', jti: 'derived-' + JSON.stringify(over).length, ...window,
    scope: [{ intent: 'book', maxAmount: 20000, currency: 'EUR' }], ...over,
  });
  const proof = (over = {}, issuer = id.personhood) => issuePrincipalProof(issuer, { principal: id.principal.did, audience: ORIGIN, exp: NOW + DAY, ...over });
  const verifierOptions = () => ({
    origin: ORIGIN, trustAnchors: [id.anchorA.did], principalIssuers: [id.personhood.did], policy: POLICY,
    identity: id.relyingParty, now: () => NOW,
  });
  return { id, agent, subAgent, bundleFor, mandate, derived, proof, verifierOptions };
}
