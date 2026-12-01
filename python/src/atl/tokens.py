"""ATL tokens: JSON Web Tokens in compact serialization, signed with EdDSA, with an explicit type (specification 5.7)."""
from __future__ import annotations

import json

from cryptography.exceptions import InvalidSignature

from .keys import Identity, b64u, b64u_decode, resolve_did


class TokenError(ValueError):
    pass


def _b64json(obj) -> str:
    return b64u(json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))


def sign_token(kind: str, claims: dict, identity: Identity) -> str:
    """kind: for example "atl-mandate". The iss claim is set to the signer."""
    signing_input = _b64json({"alg": "EdDSA", "typ": kind + "+jwt", "kid": identity.key_id}) + "." + _b64json({**claims, "iss": identity.did})
    return signing_input + "." + b64u(identity.sign(signing_input))


def verify_token(token: str) -> dict:
    """Verifies the signature and returns the claims, with "type" set from the header. Does not check validity periods."""
    parts = token.split(".") if isinstance(token, str) else []
    if len(parts) != 3:
        raise TokenError("malformed token")
    try:
        header, claims = json.loads(b64u_decode(parts[0])), json.loads(b64u_decode(parts[1]))
    except ValueError as e:
        raise TokenError("token does not decode") from e
    if header.get("alg") != "EdDSA":
        raise TokenError("unsupported algorithm")
    if not str(header.get("typ", "")).endswith("+jwt"):
        raise TokenError("token has no explicit type")
    if not isinstance(claims.get("iss"), str) or str(header.get("kid", "")).split("#")[0] != claims["iss"]:
        raise TokenError("kid is not a key of the issuer")
    try:
        resolve_did(header["kid"]).verify(b64u_decode(parts[2]), (parts[0] + "." + parts[1]).encode("ascii"))
    except (InvalidSignature, ValueError) as e:
        raise TokenError("signature does not verify") from e
    return {**claims, "type": header["typ"][:-4]}
