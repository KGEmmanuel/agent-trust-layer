"""Ed25519 keys (RFC 8032), JWK thumbprints (RFC 7638), and the self-certifying DID methods did:key and did:jwk.

Both methods carry the public key in the identifier, so resolving one never touches the network (specification 5.2).
"""
from __future__ import annotations

import base64
import hashlib
import json
import os

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

_B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
_RAW = serialization.Encoding.Raw, serialization.PublicFormat.Raw


def b64u(data: bytes) -> str:
    """base64url without padding."""
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64u_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def sha256(data: bytes | str) -> bytes:
    return hashlib.sha256(data.encode("utf-8") if isinstance(data, str) else data).digest()


def base58_encode(data: bytes) -> str:
    n, out = int.from_bytes(data, "big"), ""
    while n:
        n, r = divmod(n, 58)
        out = _B58[r] + out
    return "1" * (len(data) - len(data.lstrip(b"\0"))) + out


def base58_decode(text: str) -> bytes:
    n = 0
    for c in text:
        i = _B58.find(c)
        if i < 0:
            raise ValueError("bad base58 character")
        n = n * 58 + i
    body = n.to_bytes((n.bit_length() + 7) // 8, "big") if n else b""
    return b"\0" * (len(text) - len(text.lstrip("1"))) + body


def thumbprint_of_raw(raw: bytes) -> str:
    """RFC 7638 thumbprint of an Ed25519 public key, base64url. This is the value of cnf.jkt."""
    return b64u(sha256('{"crv":"Ed25519","kty":"OKP","x":"%s"}' % b64u(raw)))


def did_key(raw: bytes) -> str:
    return "did:key:z" + base58_encode(b"\xed\x01" + raw)


def did_jwk(raw: bytes) -> str:
    jwk = json.dumps({"kty": "OKP", "crv": "Ed25519", "x": b64u(raw)}, separators=(",", ":"))
    return "did:jwk:" + b64u(jwk.encode("utf-8"))


def key_id_of(did: str) -> str:
    return did + "#0" if did.startswith("did:jwk:") else did + "#" + did[len("did:key:"):]


class Identity:
    """An Ed25519 key and the identifier that names it. method: "key" (did:key) or "jwk" (did:jwk)."""

    def __init__(self, seed: bytes | None = None, method: str = "key"):
        seed = os.urandom(32) if seed is None else seed
        if len(seed) != 32:
            raise ValueError("seed must be 32 octets")
        self._private = Ed25519PrivateKey.from_private_bytes(seed)
        self.public_raw = self._private.public_key().public_bytes(*_RAW)
        self.did = did_jwk(self.public_raw) if method == "jwk" else did_key(self.public_raw)
        self.key_id = key_id_of(self.did)
        self.jkt = thumbprint_of_raw(self.public_raw)

    def sign(self, data: bytes | str) -> bytes:
        return self._private.sign(data.encode("utf-8") if isinstance(data, str) else data)


def test_identity(label: str, method: str = "key") -> Identity:
    """A TEST identity: its seed is derived from a public label, so its private key is public. Same keys as the JavaScript reference."""
    return Identity(sha256("atl-test-key:" + label), method)


test_identity.__test__ = False  # not a pytest test


def pairwise_identity(master_seed: bytes, origin: str, method: str = "key") -> Identity:
    """A different, stable identity for each relying party, derived from one secret (specification 5.2 and 9.3)."""
    seed = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=("atl-pairwise-agent:" + origin).encode("utf-8")).derive(master_seed)
    return Identity(seed, method)


def resolve_did(did_or_url: str) -> Ed25519PublicKey:
    """The Ed25519 public key named by a did:key or did:jwk identifier, or a DID URL of one."""
    did = did_or_url.split("#")[0]
    if did.startswith("did:key:z"):
        data = base58_decode(did[len("did:key:z"):])
        if len(data) != 34 or data[:2] != b"\xed\x01":
            raise ValueError("did:key is not an Ed25519 key")
        raw = data[2:]
    elif did.startswith("did:jwk:"):
        jwk = json.loads(b64u_decode(did[len("did:jwk:"):]))
        if jwk.get("kty") != "OKP" or jwk.get("crv") != "Ed25519" or "d" in jwk or not isinstance(jwk.get("x"), str):
            raise ValueError("did:jwk is not an Ed25519 public key")
        raw = b64u_decode(jwk["x"])
        if len(raw) != 32:
            raise ValueError("did:jwk key has the wrong length")
    else:
        raise ValueError("unsupported DID method (did:key and did:jwk only)")
    return Ed25519PublicKey.from_public_bytes(raw)


def public_raw(key: Ed25519PublicKey) -> bytes:
    return key.public_bytes(*_RAW)
