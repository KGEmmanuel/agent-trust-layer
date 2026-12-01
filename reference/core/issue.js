// Issuing side: what an operator, a trust anchor, a principal and a principal-verification service produce.
// All tokens use the PROVISIONAL format of token.js.
import { signToken } from './token.js';

export const TYPES = {
  operator: 'atl-operator-attestation',
  anchor: 'atl-anchor-attestation',
  mandate: 'atl-mandate',
  principal: 'atl-principal-proof',
  receipt: 'atl-receipt',
};

/** The operator binds an agent identity to itself (specification, 5.2). */
export const issueOperatorAttestation = (operator, { agent, agentType = 'assistant', modelFamily = 'unspecified', version = '0', iat, exp }) =>
  signToken({ type: TYPES.operator, agent, agentType, modelFamily, version, iat, exp }, operator);

/** A trust anchor attests an operator (5.2). An anchor shall not attest itself (4.2). */
export function issueAnchorAttestation(anchor, { operator, iat, exp }) {
  if (operator === anchor.did) throw new Error('a trust anchor shall not attest itself as an operator');
  return signToken({ type: TYPES.anchor, operator, iat, exp }, anchor);
}

/** The value of the `operator` header member: the operator attestation and the anchor attestations that support it. */
export const operatorBundle = (operatorAttestation, anchorAttestations) =>
  Buffer.from(JSON.stringify({ operator: operatorAttestation, anchors: anchorAttestations }));

/**
 * A mandate signed by the principal (5.3).
 * scope: [{ intent, maxAmount?, currency? }] with amounts in minor units; audience: list of origins; depth: sub-delegation depth, zero when absent.
 */
export function issueMandate(principal, { agent, scope, audience, nbf, exp, depth = 0 }) {
  return signToken({ type: TYPES.mandate, agent, scope, audience, nbf, exp, depth }, principal);
}

/** A derived mandate, signed by the agent that holds the parent mandate (5.3). Narrowing is checked by the verifier, not here. */
export function deriveMandate(parentHolder, parentToken, { agent, scope, audience, nbf, exp, depth = 0 }) {
  return signToken({ type: TYPES.mandate, agent, scope, audience, nbf, exp, depth, parent: parentToken }, parentHolder);
}

/**
 * Proof that the principal is a verified person or organization.
 * LIMITATION: the specification (9.2, 9.3) asks for a proof that reveals nothing else and cannot be linked across services.
 * This placeholder is a plain signed statement about a per-service principal key. The relying party learns no identity,
 * but the issuing service knows which key it attested. It does not meet 9.2 and 9.3 against the issuer.
 */
export const issuePrincipalProof = (issuer, { principal, audience, exp }) =>
  signToken({ type: TYPES.principal, sub: principal, attr: 'verified-principal', aud: audience, exp }, issuer);
