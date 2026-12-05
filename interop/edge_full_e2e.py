"""End to end: the atl-edge BINARY in full mode, in front of an application that knows nothing of ATL, driven by the
Python agent library over real HTTP. Run by interop/edge_full_e2e.mjs, which starts the processes and passes:

    EDGE  the edge's URL; ORIGIN its public origin; the Python library signs for ORIGIN.

Prints one JSON line per check: {"name", "ok", "got"}. Public test keys only.
"""
import json
import os
import sys
import time

import httpx

from atl import ATLAuth, Agent, anchor_attestation, mandate, operator_attestation, operator_bundle, principal_proof, receipt_from_headers, test_identity, verify_token

EDGE, ORIGIN = os.environ["EDGE"], os.environ["ORIGIN"]
now = int(time.time())
agent_id, operator, anchor, principal, personhood = (test_identity(n) for n in ("agent", "operator", "anchorA", "principal", "personhood"))
bundle = operator_bundle(operator_attestation(operator, agent=agent_id.did, iat=now - 60, exp=now + 3600),
                         [anchor_attestation(anchor, operator=operator.did, iat=now - 60, exp=now + 3600)])
agent = Agent(agent_id, bundle)
proof = principal_proof(personhood, principal=principal.did, audience=ORIGIN, exp=now + 3600)
results = []
hops = []  # every response the agent received, retries included: [status, Agent-Trust-Inline]


def check(name, ok, got):
    results.append({"name": name, "ok": bool(ok), "got": got})


def m(jti, use, max_amount, payees=None):
    scope = {"intent": "transfer", "maxAmount": max_amount, "currency": "USD"}
    if payees:
        scope["payees"] = payees
    return mandate(principal, agent=agent_id.did, audience=ORIGIN, scope=[scope], nbf=now - 60, exp=now + 3600, use=use, jti=jti + "-" + str(now))


class Rewrite(httpx.HTTPTransport):
    """The agent signs for the public origin; the request travels to wherever the edge listens in this test."""

    def handle_request(self, request):
        # A copy: the client may sign the same request object again (one retry after a refusal by digest), and it must
        # still sign for the public origin.
        edge = httpx.URL(EDGE)
        sent = httpx.Request(request.method, request.url.copy_with(scheme=edge.scheme, host=edge.host, port=edge.port), headers=request.headers, content=request.read())
        response = super().handle_request(sent)
        hops.append([response.status_code, response.headers.get("agent-trust-inline")])
        return response


def client(**options):
    return httpx.Client(base_url=ORIGIN, transport=Rewrite(), auth=ATLAuth(agent, **options), timeout=10)


budget = m("e2e-budget", "budget", 50000, ["Landlord", "Blocked"])
with client(level=2, intent="transfer", mandate=budget, principal=proof) as c:
    r = c.post("/accounts/42/transfers", json={"amount": {"value": 30000, "currency": "USD"}, "to": "Landlord"})
    receipt = receipt_from_headers(r.headers)
    claims = verify_token(receipt) if receipt else None
    seen = r.json() if r.status_code == 201 else None
    check("level 2 transfer accepted, application reached", r.status_code == 201 and seen and seen["level"] == "2" and seen["intent"] == "transfer" and seen["agent"] == agent_id.did, [r.status_code, seen])
    check("signed receipt for it", claims and claims["type"] == "atl-receipt" and claims["decision"] == "accept" and claims["level"] == 2, claims)
    r = c.post("/accounts/42/transfers", json={"amount": {"value": 15000, "currency": "USD"}, "to": "Blocked"})
    check("application says not performed: spend given back, no receipt", r.status_code == 422 and r.headers.get("agent-trust-released") == "?1" and not r.headers.get("agent-trust-receipt"), [r.status_code, dict(r.headers)])
    r = c.post("/accounts/42/transfers", json={"amount": {"value": 20000, "currency": "USD"}, "to": "Landlord"})
    check("budget still covers 300 + 200", r.status_code == 201, r.status_code)
    r = c.post("/accounts/42/transfers", json={"amount": {"value": 100, "currency": "USD"}, "to": "Landlord"})
    check("then it is spent", r.status_code == 403, r.status_code)
    r = c.post("/accounts/42/transfers", json={"amount": {"value": 100, "currency": "USD"}, "to": "Mallory"})
    check("a payee the principal did not name is refused, and nothing says why", r.status_code == 403 and r.json() == {"error": "refused"}, [r.status_code, r.text])

# By digest: the first request names the operator, the mandate and the proof by digest. The edge holds the operator
# and the proof from the requests above, never saw this mandate: it refuses with the hint "mandate", and the client
# sends once more with exactly that inline. Then by digest alone.
by_digest = m("e2e-digest", "repeat", 50000)
with client(level=2, intent="transfer", mandate=by_digest, principal=proof, operator_by_digest=True, mandate_by_digest=True, principal_by_digest=True) as c:
    hops.clear()
    r = c.post("/accounts/42/transfers", json={"amount": {"value": 1000, "currency": "USD"}, "to": "Landlord"})
    check("by digest, mandate unknown: hint names only it, one retry inline, accepted", r.status_code == 201 and hops == [[403, "mandate"], [201, None]], list(hops))
    hops.clear()
    r = c.post("/accounts/42/transfers", json={"amount": {"value": 1000, "currency": "USD"}, "to": "Landlord"})
    check("then by digest alone, in one request", r.status_code == 201 and hops == [[201, None]], list(hops))

with client(level=1) as c:
    r = c.get("/accounts/42/balance")
    check("level 1 reads", r.status_code == 200 and r.json()["level"] == "1", [r.status_code, r.text])
    r = c.post("/accounts/42/transfers", json={"amount": {"value": 1, "currency": "USD"}, "to": "Landlord"})
    check("level 1 does not transfer, and is told the level", r.status_code == 403 and r.headers.get("agent-trust-required") == "level=2", [r.status_code, r.headers.get("agent-trust-required")])

r = httpx.get(EDGE + "/accounts/42/balance", headers={"Atl-Edge-Level": "4", "Atl-Edge-Agent": "did:key:forged"})
check("anonymous, with forged edge headers: refused", r.status_code == 403, r.status_code)
r = httpx.get(EDGE + "/.well-known/atl-policy")
check("policy published", r.status_code == 200 and r.json()["actions"]["transfer"]["min-level"] == 2, r.text)

print(json.dumps(results))
sys.exit(0 if all(x["ok"] for x in results) else 1)
