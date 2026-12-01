// Issuing side: what an operator, a trust anchor, a principal and a principal-verification service produce.
import { randomBytes } from 'node:crypto';
import { signToken } from './token.js';
import { resolveDid, thumbprintOf } from './keys.js';

export const TYPES = {
  operator: 'atl-operator-attestation',
  anchor: 'atl-anchor-attestation',
  mandate: 'atl-mandate',
  principal: 'atl-principal-proof',
  receipt: 'atl-receipt',
};

/** How a mandate may be used (specification 5.3 c). The helper below defaults to the narrowest. */
export const USES = ['single', 'budget', 'repeat'];

const jktOfDid = (did) => thumbprintOf(resolveDid(did));
const newJti = () => randomBytes(16).toString('base64url');

/** The operator binds an agent identity, and the exact key that signs for it, to itself (specification 5.2). */
export const issueOperatorAttestation = (operator, { agent, agentType = 'assistant', modelFamily = 'unspecified', version = '0', iat, exp }) =>
  signToken(TYPES.operator, { sub: agent, cnf: { jkt: jktOfDid(agent) }, agentType, modelFamily, version, iat, exp }, operator);

/** A trust anchor attests an operator (5.2). An anchor shall not attest itself (4.2). */
export function issueAnchorAttestation(anchor, { operator, iat, exp }) {
  if (operator === anchor.did) throw new Error('a trust anchor shall not attest itself as an operator');
  return signToken(TYPES.anchor, { sub: operator, iat, exp }, anchor);
}

/** The value of the `operator` header member: the operator attestation, then each anchor attestation, joined by "~". */
export const operatorBundle = (operatorAttestation, anchorAttestations) => [operatorAttestation, ...anchorAttestations].join('~');

/**
 * A mandate signed by the principal (5.3).
 *   agent     DID of the agent; the mandate is also bound to that agent's key (cnf.jkt)
 *   scope     [{ intent, maxAmount?, currency? }], amounts in minor units
 *   audience  ONE relying party origin. A principal who authorizes several sites issues one mandate per site,
 *             so that no two sites ever see the same bytes (9.3).
 *   use       'single' (one accepted action), 'budget' (accepted amounts add up to at most maxAmount per intent),
 *             or 'repeat' (any number of actions, each within the per-action limit)
 *   depth     sub-delegation depth, zero when absent
 */
export function issueMandate(principal, { agent, scope, audience, nbf, exp, depth = 0, use = 'single', jti = newJti(), cnf }) {
  if (typeof audience !== 'string') throw new Error('a mandate names exactly one relying party');
  return signToken(TYPES.mandate, { sub: agent, cnf: cnf ?? { jkt: jktOfDid(agent) }, aud: audience, nbf, exp, jti, scope, use, depth }, principal);
}

/** A derived mandate, signed by the agent that holds the parent (5.3). Narrowing is checked by the verifier, not here. */
export function deriveMandate(parentHolder, parentToken, { agent, scope, audience, nbf, exp, depth = 0, use = 'single', jti = newJti() }) {
  return signToken(TYPES.mandate, { sub: agent, cnf: { jkt: jktOfDid(agent) }, aud: audience, nbf, exp, jti, scope, use, depth, parent: parentToken }, parentHolder);
}

/**
 * Proof that the principal is a verified person or organization.
 * LIMITATION: the specification (9.2, 9.3) asks for a proof that reveals nothing else and cannot be linked across services.
 * This placeholder is a plain signed statement about a per-service principal key. The relying party learns no identity,
 * but the issuing service knows which key it attested. It does not meet 9.2 and 9.3 against the issuer.
 */
export const issuePrincipalProof = (issuer, { principal, audience, exp }) =>
  signToken(TYPES.principal, { sub: principal, attr: 'verified-principal', aud: audience, exp }, issuer);
