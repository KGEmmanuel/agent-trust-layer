"""Integration with httpx: sign every request a client sends, and call MCP tools over HTTP.

    import httpx
    from atl import Agent, ATLAuth
    client = httpx.Client(auth=ATLAuth(agent))                 # level 1: identified agent
    client.get("https://hotel.example/search?q=lyon")

For a level 2 action, pass the mandate for that site:
    client.post(url, json=..., auth=ATLAuth(agent, level=2, intent="book", mandate=m, principal=p))
"""
from __future__ import annotations

from .agent import Agent

try:
    import httpx
except ImportError:  # httpx is an optional dependency
    httpx = None


if httpx is not None:
    class ATLAuth(httpx.Auth):
        requires_request_body = True

        def __init__(self, agent: Agent, **options):
            self.agent, self.options = agent, options

        def auth_flow(self, request):
            signed = self.agent.sign_request(request.method, str(request.url), {}, request.content or None, **self.options)
            for name in ("agent-trust", "signature-input", "signature", "content-digest", "idempotency-key"):
                if name in signed:
                    request.headers[name] = signed[name]
            yield request
else:  # pragma: no cover
    class ATLAuth:  # type: ignore[no-redef]
        def __init__(self, *a, **k):
            raise ImportError("ATLAuth needs httpx: pip install agent-trust-layer[httpx]")


def call_tool(endpoint: str, message: dict, client=None, timeout: float = 15.0) -> dict:
    """POSTs a signed tools/call request to an MCP endpoint that answers in JSON, and returns the JSON-RPC response.
    This is the plain-HTTP subset of the MCP transport: no session, no streaming."""
    if httpx is None:
        raise ImportError("call_tool needs httpx: pip install agent-trust-layer[httpx]")
    own = client is None
    client = client or httpx.Client(timeout=timeout)
    try:
        r = client.post(endpoint, json=message, headers={"accept": "application/json, text/event-stream"})
        r.raise_for_status()
        return r.json()
    finally:
        if own:
            client.close()
