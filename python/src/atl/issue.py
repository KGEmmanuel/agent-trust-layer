"""What an operator, a trust anchor, a principal and a principal-verification service issue (specification 5.2, 5.3)."""
from __future__ import annotations

import os

from .keys import Identity, b64u, public_raw, resolve_did, thumbprint_of_raw
from .tokens import sign_token

OPERATOR, ANCHOR, MANDATE, PRINCIPAL, RECEIPT = "atl-operator-attestation", "atl-anchor-attestation", "atl-mandate", "atl-principal-proof", "atl-receipt"
USES = ("single", "budget", "repeat")


def jkt_of(did: str) -> str:
    return thumbprint_of_raw(public_raw(resolve_did(did)))


def operator_attestation(operator: Identity, *, agent: str, iat: int, exp: int, agent_type: str = "assistant", model_family: str = "unspecified", version: str = "0") -> str:
    """The operator binds an agent identifier, and the key that signs for it, to itself."""
    return sign_token(OPERATOR, {"sub": agent, "cnf": {"jkt": jkt_of(agent)}, "agentType": agent_type, "modelFamily": model_family, "version": version, "iat": iat, "exp": exp}, operator)


def anchor_attestation(anchor: Identity, *, operator: str, iat: int, exp: int) -> str:
    if operator == anchor.did:
        raise ValueError("a trust anchor shall not attest itself as an operator")
    return sign_token(ANCHOR, {"sub": operator, "iat": iat, "exp": exp}, anchor)


def operator_bundle(operator_attestation_token: str, anchor_attestations: list[str]) -> str:
    """The value of the operator member: the operator attestation, then the anchor attestations, joined by "~"."""
    return "~".join([operator_attestation_token, *anchor_attestations])


def mandate(principal: Identity, *, agent: str, audience: str, scope: list[dict], nbf: int, exp: int, use: str = "single", depth: int = 0, jti: str | None = None) -> str:
    """A mandate for ONE relying party, bound to the agent's key. Amounts in scope are integers in minor units."""
    if not isinstance(audience, str):
        raise ValueError("a mandate names exactly one relying party")
    if use not in USES:
        raise ValueError(f"use must be one of {USES}")
    claims = {"sub": agent, "cnf": {"jkt": jkt_of(agent)}, "aud": audience, "nbf": nbf, "exp": exp, "jti": jti or b64u(os.urandom(16)), "scope": scope, "use": use, "depth": depth}
    return sign_token(MANDATE, claims, principal)


def principal_proof(issuer: Identity, *, principal: str, audience: str, exp: int) -> str:
    """Placeholder proof that the principal is verified. It does not meet clauses 9.2 and 9.3 against its issuer."""
    return sign_token(PRINCIPAL, {"sub": principal, "attr": "verified-principal", "aud": audience, "exp": exp}, issuer)
