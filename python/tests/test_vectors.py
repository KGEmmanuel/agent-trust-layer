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


# ---------------------------------------------------------------- by digest, and the hint (proposed for Draft 0.5)

by_digest = json.loads((VECTORS / "by-digest-vectors.json").read_text("utf-8"))
MEMBERS = ("operator", "mandate", "principal")


def _digest_tokens():
    from atl import mandate, principal_proof
    principal, personhood, agent = test_identity("principal"), test_identity("personhood"), test_identity("agent")
    m = mandate(principal, agent=agent.did, audience="https://hotel.example", scope=[{"intent": "book", "maxAmount": 30000, "currency": "EUR"}], nbf=1, exp=2, use="repeat", jti="py-digest")
    return agent, m, principal_proof(personhood, principal=principal.did, audience="https://hotel.example", exp=2)


def test_by_digest_the_members_carry_the_sha256_of_the_tokens_and_never_both_forms():
    import hashlib
    identity, m, p = _digest_tokens()
    agent = Agent(identity, "operator-bundle")
    want = {name: base64.b64encode(hashlib.sha256(tok.encode()).digest()).decode() for name, tok in (("mandate", m), ("principal", p), ("operator", "operator-bundle"))}
    common = dict(level=2, intent="book", mandate=m, principal=p, now=1000, nonce="n")

    inline = agent.sign_request("POST", "https://hotel.example/r", {}, b"{}", **common)["agent-trust"]
    assert f'mandate="{m}"' in inline and f'principal="{p}"' in inline and "-digest" not in inline
    compact = agent.sign_request("POST", "https://hotel.example/r", {}, b"{}", operator_by_digest=True, mandate_by_digest=True, principal_by_digest=True, **common)["agent-trust"]
    for name in MEMBERS:
        assert f"{name}-digest=:{want[name]}:" in compact
        assert f"{name}=" not in compact, f"{name} is given both inline and by digest"
    assert len(compact) < 400 < len(inline)
    # One member at a time.
    only = agent.sign_request("POST", "https://hotel.example/r", {}, b"{}", mandate_by_digest=True, **common)["agent-trust"]
    assert "mandate-digest=:" in only and f'principal="{p}"' in only and "principal-digest" not in only

    at = agent.sign_tool_call("https://hotel.example", "book", {"a": 1}, operator_by_digest=True, mandate_by_digest=True, principal_by_digest=True, **common)["params"]["_meta"]["agentTrust"]
    b64url = {k: v.replace("+", "-").replace("/", "_").rstrip("=") for k, v in want.items()}
    assert (at["mandateDigest"], at["principalDigest"], at["operatorDigest"]) == (b64url["mandate"], b64url["principal"], b64url["operator"])
    assert not set(MEMBERS) & set(at)
    plain = agent.sign_tool_call("https://hotel.example", "book", {"a": 1}, **common)["params"]["_meta"]["agentTrust"]
    assert plain["mandate"] == m and plain["principal"] == p and "mandateDigest" not in plain

    # The published vectors by digest carry digests of the same size, and the signature covers the digest.
    step = next(x for q in by_digest["sequences"] if q["binding"] == "mcp" for x in q["steps"] if x["expect"]["decision"] == "accept" and "mandateDigest" in x["message"]["params"]["_meta"]["agentTrust"])
    assert len(b64u_decode(step["message"]["params"]["_meta"]["agentTrust"]["mandateDigest"])) == 32 == len(b64u_decode(at["mandateDigest"]))
    sig = at.pop("signature")
    assert ok(resolve_did(identity.did), b64u_decode(sig), mcp_signing_input("book", "https://hotel.example", at))


def test_inline_hint_is_read_strictly_and_turns_into_retry_options():
    from atl import inline_from_headers, inline_from_tool_response, with_inline
    assert inline_from_headers({"Agent-Trust-Inline": "mandate, principal"}) == ["mandate", "principal"]
    assert inline_from_headers({"agent-trust-inline": "operator"}) == ["operator"]
    for junk in ({}, {"agent-trust-inline": ""}, {"agent-trust-inline": "mandate, password"}, {"agent-trust-inline": "mandate, mandate"}, {"agent-trust-inline": "operator, mandate, principal, operator"}):
        assert inline_from_headers(junk) is None, junk
    assert inline_from_tool_response({"error": {"code": -32001, "message": "refused", "data": {"inline": ["principal"]}}}) == ["principal"]
    for junk in ({}, None, {"error": {}}, {"error": {"data": {"inline": "mandate"}}}, {"error": {"data": {"inline": []}}}, {"error": {"data": {"requiredLevel": 2}}}, {"result": {}}):
        assert inline_from_tool_response(junk) is None, junk
    # The hints in the published vectors are of the kind this reads.
    hinted = [x["expect"]["inline"] for q in by_digest["sequences"] for x in q["steps"] if x["expect"]["inline"]]
    assert hinted and all(inline_from_tool_response({"error": {"data": {"inline": h}}}) == h for h in hinted)

    options = {"level": 2, "operator_by_digest": True, "mandate_by_digest": True, "principal_by_digest": True}
    assert with_inline(options, ["mandate"]) == {"level": 2, "operator_by_digest": True, "mandate_by_digest": False, "principal_by_digest": True}
    assert with_inline(options, None) == {"level": 2, "operator_by_digest": False, "mandate_by_digest": False, "principal_by_digest": False}
    assert options["mandate_by_digest"] is True, "the options passed in are not changed"


def test_httpx_client_sends_once_more_inline_when_refused_by_digest_and_only_then():
    httpx = pytest.importorskip("httpx")
    from atl import ATLAuth
    identity, m, p = _digest_tokens()
    agent = Agent(identity, "operator-bundle")
    seen = []

    def site(known: set, hint: bool):
        """A stand-in relying party: it refuses a member sent by digest that it does not hold, and learns what comes inline."""
        def handler(request):
            field = request.headers["agent-trust"]
            by = sorted(n for n in MEMBERS if n + "-digest=" in field)
            seen.append(by)
            unknown = [n for n in by if n not in known]
            if unknown:
                return httpx.Response(403, json={"error": "refused"}, headers={"Agent-Trust-Inline": ", ".join(unknown)} if hint else {})
            known.update(n for n in MEMBERS if n + '="' in field)
            return httpx.Response(200, json={"ok": True})
        return httpx.MockTransport(handler)

    auth = ATLAuth(agent, level=2, intent="book", mandate=m, principal=p, operator_by_digest=True, mandate_by_digest=True, principal_by_digest=True)
    # The site knows the operator already: it asks for the two tokens, and gets exactly those inline on the retry.
    with httpx.Client(transport=site({"operator"}, hint=True), auth=auth) as client:
        assert client.post("https://hotel.example/r", json={}).status_code == 200
        assert seen == [["mandate", "operator", "principal"], ["operator"]], seen
        seen.clear()
        assert client.post("https://hotel.example/r", json={}).status_code == 200
        assert seen == [["mandate", "operator", "principal"]], "once held, one request by digest is enough"
    # A site that gives no hint: everything goes inline on the one retry.
    seen.clear()
    with httpx.Client(transport=site(set(), hint=False), auth=auth) as client:
        assert client.post("https://hotel.example/r", json={}).status_code == 200
        assert seen == [["mandate", "operator", "principal"], []], seen

    def always_refuse(request):
        seen.append(1)
        return httpx.Response(403, json={"error": "refused"})

    # Refused again after the retry: no third attempt.
    seen.clear()
    with httpx.Client(transport=httpx.MockTransport(always_refuse), auth=auth) as client:
        assert client.post("https://hotel.example/r", json={}).status_code == 403 and len(seen) == 2
    # Nothing by digest: a refusal is a refusal, and it is not sent again.
    seen.clear()
    with httpx.Client(transport=httpx.MockTransport(always_refuse), auth=ATLAuth(agent, level=2, intent="book", mandate=m, principal=p)) as client:
        assert client.post("https://hotel.example/r", json={}).status_code == 403 and len(seen) == 1
