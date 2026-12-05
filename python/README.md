# agent-trust-layer (Python)

The agent side of draft ATL-0001/D0.4: sign HTTP requests and MCP tool calls, and issue the tokens an agent carries (operator attestations, mandates). Python 3.10 or later; one dependency, `cryptography`; `httpx` optional.

**Experimental, not for production use.** It is checked against the JavaScript reference's published vectors (same identifiers, same canonical JSON, same signature bases), and its output is accepted by the JavaScript verifier and the Go edge verifier (`../interop/run.mjs`). No one outside the project has reviewed it. It is not published on PyPI.

```
pip install -e ".[test]"
pytest
```

## Three lines with httpx

```python
import httpx
from atl import Agent, ATLAuth

client = httpx.Client(auth=ATLAuth(agent))                  # every request signed: level 1, an identified agent
client.get("https://shop.example/search?q=lyon")
```

For an action that needs a mandate (level 2), pass it for that one request:

```python
client.post("https://shop.example/reservations", json=order,
            auth=ATLAuth(agent, level=2, intent="book", mandate=mandate_for_shop, principal=proof))
```

## Smaller requests: by digest

Once a site has verified your operator attestation, your mandate and your principal proof, you can send their SHA-256
digests in their place (the last two are proposed for Draft 0.5, `../spec/proposals/0.5-by-digest.md`):

```python
auth = ATLAuth(agent, level=2, intent="book", mandate=mandate_for_shop, principal=proof,
               operator_by_digest=True, mandate_by_digest=True, principal_by_digest=True)
client.post("https://shop.example/reservations", json=order, auth=auth)
```

If the site does not hold them yet it refuses, and `ATLAuth` sends the request once more by itself: with the members the
site asks for inline (response field `Agent-Trust-Inline`), or with all of them when the site does not say. A second
refusal is returned to you. When you sign yourself, `inline_from_headers`, `inline_from_tool_response` and
`with_inline` do the same.

## An MCP tool call

```python
from atl import call_tool

message = agent.sign_tool_call("https://shop.example", "book_hotel_room",
                               {"city": "Lyon", "nights": 1, "amount": 28000, "currency": "EUR"},
                               level=2, intent="book", mandate=mandate_for_shop, principal=proof)
response = call_tool("https://shop.example/mcp", message)
```

The ATL members travel in `params._meta.agentTrust` (Annex G of the specification). `call_tool` is a plain JSON POST; it does not open an MCP session or handle streaming. With an MCP client library, put the `_meta` object from `sign_tool_call` into the request that library sends.

## Keys, operator and mandates

```python
from atl import Identity, pairwise_identity, operator_attestation, anchor_attestation, operator_bundle, mandate

identity = pairwise_identity(master_seed, "https://shop.example")    # a personal agent uses a different key per site
bundle = operator_bundle(operator_attestation(operator, agent=identity.did, iat=now, exp=now + 86400),
                         [anchor_attestation(anchor, operator=operator.did, iat=now, exp=now + 86400)])
agent = Agent(identity, bundle)

m = mandate(principal, agent=identity.did, audience="https://shop.example",
            scope=[{"intent": "book", "maxAmount": 30000, "currency": "EUR"}],
            nbf=now, exp=now + 3600, use="single")
```

In practice the operator and the trust anchor sign on their own systems, and the mandate is signed on the person's device; this library can produce all of them so that each party can use the same code.

## What it does not do

- **No verifier.** Verification is in the JavaScript reference and in the Go edge verifier. `verify_token` exists for tests.
- **The principal proof is a placeholder**, as in the reference: it does not meet clauses 9.2 and 9.3 against its issuer.
- **Numbers in tool arguments** are canonicalized as RFC 8785 requires: as IEEE doubles. An integer above 2^53 is signed as the double it rounds to.
