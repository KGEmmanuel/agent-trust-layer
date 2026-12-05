"""Requests and tool calls built entirely by the Python library - keys, attestations, mandates, signatures - for the
JavaScript reference and the Go edge verifier to check. Prints JSON. Test keys only; fixed clock."""
import json

from atl import Agent, anchor_attestation, mandate, operator_attestation, operator_bundle, principal_proof, test_identity

NOW, ORIGIN, DAY = 1796115600, "https://hotel.example", 86400
operator, anchor, principal, personhood = (test_identity(n) for n in ("operator", "anchorA", "principal", "personhood"))


def agent_for(identity):
    bundle = operator_bundle(operator_attestation(operator, agent=identity.did, iat=NOW - DAY, exp=NOW + 30 * DAY),
                             [anchor_attestation(anchor, operator=operator.did, iat=NOW - DAY, exp=NOW + 30 * DAY)])
    return Agent(identity, bundle)


key_agent, jwk_agent = agent_for(test_identity("py-agent")), agent_for(test_identity("py-agent-jwk", "jwk"))
proof = principal_proof(personhood, principal=principal.did, audience=ORIGIN, exp=NOW + DAY)


def m(identity, jti, use="single"):
    return mandate(principal, agent=identity.did, audience=ORIGIN, scope=[{"intent": "book", "maxAmount": 30000, "currency": "EUR"}], nbf=NOW - 60, exp=NOW + DAY, use=use, jti=jti)


def http(name, agent, method, path, body=None, action=None, expect=None, edge=None, **opts):
    data = body.encode("utf-8") if body else None
    headers = agent.sign_request(method, ORIGIN + path, {"content-type": "application/json"} if data else {}, data, now=NOW, nonce="py-" + name, **opts)
    return {"name": name, "request": {"method": method, "url": path, "headers": headers, "body": body}, "action": action or {}, "expect": expect, "expectEdge": edge or {"decision": "pass", "level": 1, "identified": True}}


def tool(name, agent, tool_name, arguments, action, expect, **opts):
    return {"name": name, "message": agent.sign_tool_call(ORIGIN, tool_name, arguments, id="py-" + name, now=NOW, nonce="py-" + name, **opts), "action": action, "expect": expect}


book = {"intent": "book", "amount": 28000, "currency": "EUR"}
body = json.dumps({"room": "double", "amount": 28000, "currency": "EUR"})
cases = {
    "now": NOW,
    "http": [
        http("http-l1-search", key_agent, "GET", "/search?q=lyon", action={"intent": "search"}, intent="search", expect={"decision": "accept", "level": 1}),
        # The JavaScript verifier now holds the operator bundle: the digest alone is enough. A fresh Go verifier does not hold it.
        http("http-l1-by-digest", key_agent, "GET", "/search?q=paris", action={"intent": "search"}, intent="search", operator_by_digest=True,
             expect={"decision": "accept", "level": 1}, edge={"decision": "refuse", "level": 0, "reason": "operator-unknown", "identified": False}),
        http("http-l2-book", key_agent, "POST", "/reservations", body, book, intent=("book", {"object": "lodging"}), level=2, mandate=m(key_agent.identity, "py-1"), principal=proof,
             provenance=[b"\x01" * 32, b"\x02" * 32], idempotency_key="9b2d8f14-6c3a", expect={"decision": "accept", "level": 2}),
        http("http-l2-again", key_agent, "POST", "/reservations", body, book, intent="book", level=2, mandate=m(key_agent.identity, "py-1"), principal=proof,
             expect={"decision": "refuse", "level": 0, "reason": "mandate-exhausted"}),
        http("http-l2-over-limit", key_agent, "POST", "/reservations", json.dumps({"amount": 45000}), {"intent": "book", "amount": 45000, "currency": "EUR"}, intent="book", level=2,
             mandate=m(key_agent.identity, "py-2"), principal=proof, expect={"decision": "refuse", "level": 0, "reason": "limit-exceeded"}),
        http("http-jwk-agent", jwk_agent, "GET", "/search", action={"intent": "search"}, expect={"decision": "accept", "level": 1}),
        # By digest (proposed for Draft 0.5). The JavaScript verifier holds the principal proof from http-l2-book, and not
        # this mandate: it refuses, then accepts it inline, then accepts all three digests. The Go edge stops at step 5:
        # it never looks at a mandate, and a fresh edge verifier does not hold the operator bundle.
        http("http-l2-digest-unknown", key_agent, "POST", "/reservations", body, book, intent="book", level=2, mandate=m(key_agent.identity, "py-4", "repeat"), principal=proof,
             mandate_by_digest=True, principal_by_digest=True, expect={"decision": "refuse", "level": 0, "reason": "mandate-unknown"}),
        http("http-l2-digest-inline", key_agent, "POST", "/reservations", body, book, intent="book", level=2, mandate=m(key_agent.identity, "py-4", "repeat"), principal=proof,
             expect={"decision": "accept", "level": 2}),
        http("http-l2-digest", key_agent, "POST", "/reservations", body, book, intent="book", level=2, mandate=m(key_agent.identity, "py-4", "repeat"), principal=proof,
             operator_by_digest=True, mandate_by_digest=True, principal_by_digest=True, expect={"decision": "accept", "level": 2},
             edge={"decision": "refuse", "level": 0, "reason": "operator-unknown", "identified": False}),
    ],
    "mcp": [
        tool("mcp-l2-book", key_agent, "book_hotel_room", {"city": "Lyon", "nights": 1, "amount": 28000, "currency": "EUR", "note": "café € 1.5", "ratio": 0.1},
             book, {"decision": "accept", "level": 2}, level=2, intent="book", mandate=m(key_agent.identity, "py-3", "budget"), principal=proof, provenance=b"\x03" * 32),
        tool("mcp-l1-search", jwk_agent, "search_rooms", {"city": "Lyon"}, {"intent": "search"}, {"decision": "accept", "level": 1}, intent="search"),
        tool("mcp-l2-over-budget", key_agent, "book_hotel_room", {"amount": 5000, "currency": "EUR"}, {"intent": "book", "amount": 5000, "currency": "EUR"},
             {"decision": "refuse", "level": 0, "reason": "mandate-exhausted"}, level=2, intent="book", mandate=m(key_agent.identity, "py-3", "budget"), principal=proof),
        # By digest over MCP: both verifiers refuse the unknown mandate, accept it inline, then accept the three digests.
        tool("mcp-l2-digest-unknown", key_agent, "book_hotel_room", {"amount": 28000, "currency": "EUR"}, book, {"decision": "refuse", "level": 0, "reason": "mandate-unknown"},
             level=2, intent="book", mandate=m(key_agent.identity, "py-5", "repeat"), principal=proof, mandate_by_digest=True, principal_by_digest=True),
        tool("mcp-l2-digest-inline", key_agent, "book_hotel_room", {"amount": 28000, "currency": "EUR"}, book, {"decision": "accept", "level": 2},
             level=2, intent="book", mandate=m(key_agent.identity, "py-5", "repeat"), principal=proof),
        tool("mcp-l2-digest", key_agent, "book_hotel_room", {"amount": 28000, "currency": "EUR"}, book, {"decision": "accept", "level": 2},
             level=2, intent="book", mandate=m(key_agent.identity, "py-5", "repeat"), principal=proof, operator_by_digest=True, mandate_by_digest=True, principal_by_digest=True),
    ],
}
print(json.dumps(cases))
