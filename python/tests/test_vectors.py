"""The Python library held to the vectors the JavaScript reference publishes: same identifiers, same canonical JSON, and
signature bases that verify exactly where the reference says they do."""
import base64
import json
import re
from pathlib import Path

import pytest
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from atl import Agent, canonicalize, resolve_did, signature_base, test_identity, verify_token
from atl.agent import arguments_digest, content_digest, mcp_signing_input
from atl.keys import b64u_decode, pairwise_identity

VECTORS = Path(__file__).resolve().parents[2] / "test-vectors"
http = json.loads((VECTORS / "vectors.json").read_text("utf-8"))
mcp = json.loads((VECTORS / "mcp-vectors.json").read_text("utf-8"))
jcs = json.loads((VECTORS / "jcs-vectors.json").read_text("utf-8"))


def ok(key: Ed25519PublicKey, sig: bytes, data: str) -> bool:
    try:
        key.verify(sig, data.encode("utf-8"))
        return True
    except InvalidSignature:
        return False


@pytest.mark.parametrize("v", jcs["vectors"], ids=lambda v: v["input"][:30])
def test_jcs(v):
    assert canonicalize(json.loads(v["input"])) == v["canonical"]


def test_jcs_refuses_what_it_cannot_represent():
    for bad in (float("inf"), float("nan"), object()):
        with pytest.raises((ValueError, TypeError)):
            canonicalize(bad)
    # Beyond 2**53 an integer is the double it rounds to, as ECMAScript reads it.
    assert canonicalize(2**60) == "1152921504606847000"
    assert canonicalize(9007199254740993) == "9007199254740992"


def test_identities_match_the_reference():
    rp = http["relyingParty"]
    assert test_identity("anchorA").did == rp["trustAnchors"][0]
    assert test_identity("personhood").did == rp["principalIssuers"][0]
    assert test_identity("crawler").jkt in rp["webBotAuthKeys"]
    jwk_vector = next(v for v in http["vectors"] if v["name"] == "l2-book-did-jwk")
    assert f'agent-id="{test_identity("agent-jwk", "jwk").did}"' in jwk_vector["request"]["headers"]["agent-trust"]
    a, b = pairwise_identity(b"\x03" * 32, "https://a.example"), pairwise_identity(b"\x03" * 32, "https://b.example")
    assert a.did != b.did and a.did == pairwise_identity(b"\x03" * 32, "https://a.example").did


CHECKED = [v for v in http["vectors"] if v["checks"]["signatureValid"] is not None]


def test_http_vectors_cover_both_outcomes():
    assert {v["checks"]["signatureValid"] for v in CHECKED} == {True, False}


@pytest.mark.parametrize("v", CHECKED, ids=lambda v: v["name"])
def test_http_signature_base(v):
    """Rebuilds each signature base in Python and checks the signature exactly where the reference found it valid."""
    req, origin = v["request"], http["relyingParty"]["origin"]
    headers = {k.lower(): val for k, val in req["headers"].items()}
    label, raw = headers["signature-input"].split("=", 1)
    components = re.findall(r'"([^"]+)"', raw[: raw.index(")") + 1])
    keyid = re.search(r'keyid="([^"]+)"', raw).group(1)
    tag = re.search(r'tag="([^"]+)"', raw).group(1)
    if tag == "atl":
        key = resolve_did(keyid)
    else:
        key = Ed25519PublicKey.from_public_bytes(b64u_decode(http["relyingParty"]["webBotAuthKeys"][keyid]["x"]))
    sig = base64.b64decode(re.match(r"^" + re.escape(label) + r"=:([A-Za-z0-9+/=]+):$", headers["signature"]).group(1))
    base = signature_base(req["method"], origin + req["url"], headers, components, raw)
    assert ok(key, sig, base) is v["checks"]["signatureValid"]
    if v["checks"]["contentDigestValid"] is not None:
        assert (headers["content-digest"] == content_digest((req["body"] or "").encode("utf-8"))) is v["checks"]["contentDigestValid"]


MCP_CHECKED = [v for v in mcp["vectors"] if v["checks"]["signatureValid"] is not None]


@pytest.mark.parametrize("v", MCP_CHECKED, ids=lambda v: v["name"])
def test_mcp_signing_input(v):
    at = v["message"]["params"]["_meta"]["agentTrust"]
    data = mcp_signing_input(v["message"]["params"]["name"], mcp["server"], at)
    assert ok(resolve_did(at["agentId"]), b64u_decode(at["signature"]), data) is v["checks"]["signatureValid"]
    assert (at["argumentsDigest"] == arguments_digest(v["message"]["params"].get("arguments"))) is v["checks"]["argumentsDigestValid"]


def test_mcp_vectors_cover_both_outcomes():
    assert {v["checks"]["signatureValid"] for v in MCP_CHECKED} == {True, False}
    assert {v["checks"]["argumentsDigestValid"] for v in MCP_CHECKED} == {True, False}


def test_tokens_of_the_reference_verify_in_python_and_a_changed_one_does_not():
    m = re.search(r'mandate="([^"]+)"', next(v for v in http["vectors"] if v["name"] == "l2-book")["request"]["headers"]["agent-trust"]).group(1)
    claims = verify_token(m)
    assert claims["type"] == "atl-mandate" and claims["aud"] == http["relyingParty"]["origin"]
    h, p, s = m.split(".")
    with pytest.raises(ValueError):
        verify_token(f"{h}.{p[:-2]}AA.{s}")


def test_own_signatures_round_trip():
    agent = Agent(test_identity("py-agent"), "op~anchor")
    out = agent.sign_request("POST", "https://hotel.example/x?y=1", {"Content-Type": "application/json"}, b'{"a":1}', now=100, nonce="n")
    raw = out["signature-input"].split("=", 1)[1]
    components = re.findall(r'"([^"]+)"', raw[: raw.index(")") + 1])
    base = signature_base("POST", "https://hotel.example/x?y=1", out, components, raw)
    assert ok(resolve_did(agent.identity.did), base64.b64decode(out["signature"][5:-1]), base)
    with pytest.raises(ValueError):
        agent.sign_request("POST", "https://hotel.example/x", level=2, now=100)
    with pytest.raises(ValueError):
        agent.sign_tool_call("https://hotel.example/mcp", "t")


def test_mandates_with_payees_are_issued_and_malformed_scopes_are_not():
    """Draft 0.4: a scope entry may name payees. The issuer refuses what a verifier would refuse, so a principal never
    signs a mandate that every relying party will reject."""
    from atl.issue import mandate
    principal, agent = test_identity("principal"), test_identity("agent")
    base = dict(agent=agent.did, audience="https://bank.example", nbf=1, exp=2)
    token = mandate(principal, scope=[{"intent": "transfer", "maxAmount": 250000, "currency": "USD", "payees": ["acct:ACME-001", "acct:ACME-002"]}], **base)
    claims = verify_token(token)
    assert claims["scope"][0]["payees"] == ["acct:ACME-001", "acct:ACME-002"]
    for bad in ([{"intent": "transfer", "payees": []}], [{"intent": "transfer", "payees": ["a", "a"]}], [{"intent": "transfer", "payees": ["x" * 257]}],
                [{"intent": "transfer", "weekdaysOnly": True}], [{"intent": "transfer", "maxAmount": 10}], []):
        with pytest.raises(ValueError):
            mandate(principal, scope=bad, **base)


def test_payee_vectors_are_published():
    names = {v["name"] for v in http["vectors"]} | {v["name"] for v in mcp["vectors"]}
    assert {"payee-allowed", "payee-not-allowed", "payee-unverifiable", "mandate-unknown-term", "derived-widened-payees", "mcp-payee-not-allowed"} <= names
