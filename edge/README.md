# atl-edge (Go)

An Agent Trust Layer verifier that runs in front of a site, as a reverse proxy (Annex F of draft ATL-0001/D0.3). Go standard library only; one static binary.

**Experimental, not for production use.** It agrees with the JavaScript reference on every published vector, its checks are each proven by a test that fails without them, and it accepts what the Python library signs (`../interop/run.mjs`). No one outside the project has reviewed it.

## What it does, and what it leaves to the application

The edge performs **steps 1 to 5** of clause 8.1: header syntax and size, freshness, the agent's signature, the operator attestation and its anchors, revocation. It establishes level **L0** (no header) or **L1** (an identified agent), refuses what does not verify, and passes the rest on.

It does **not** check mandates, intents or amounts. Those need to know what a request does, which only the application knows (clause 5.4). A request that claims level 2 passes the edge at level 1, and the application, or the hosted gateway, completes steps 6 to 10.

On the requests it passes on, the edge sets these headers, after removing any a caller sent:

| Header | Value |
|---|---|
| `Atl-Edge-Level` | `0` or `1` |
| `Atl-Edge-Identified` | `true` or `false` |
| `Atl-Edge-Agent`, `Atl-Edge-Operator` | the verified identifiers |
| `Atl-Edge-Via` | `atl` or `web-bot-auth` |
| `Atl-Edge-Claimed-Level` | the level the request claimed |

Trust these headers only if the application cannot be reached except through the edge.

## Run

```
go build ./cmd/atl-edge
ATL_EDGE_ORIGIN=https://shop.example ATL_EDGE_UPSTREAM=http://127.0.0.1:3000 \
ATL_EDGE_TRUST_ANCHORS=did:key:z6Mk... ATL_EDGE_REQUIRE_L1=/api/search ./atl-edge
```

| Variable | Meaning |
|---|---|
| `ATL_EDGE_ORIGIN` | the public origin agents address (required); never taken from the request |
| `ATL_EDGE_UPSTREAM` | where verified requests go (required) |
| `ATL_EDGE_TRUST_ANCHORS` | DIDs of the accepted trust anchors, comma-separated |
| `ATL_EDGE_MIN_ANCHORS` | distinct anchors an operator needs (default 1) |
| `ATL_EDGE_REQUIRE_L1` | path prefixes where an unidentified request is refused, answering `Agent-Trust-Required: level=1` |
| `ATL_EDGE_STATELESS_L1` | `true` to keep no nonces for safe L1 requests of at most 60 s (clause 6.4) |
| `ATL_EDGE_REVOKED` | revoked agent or operator DIDs, comma-separated |
| `ATL_EDGE_WBA_KEYS` | keys accepted under IETF Web Bot Auth, as JSON `{"<JWK thumbprint>": {"x": "...", "operator": "..."}}` |
| `ATL_EDGE_STATS` | `public` to publish counters at `/.well-known/atl-edge/stats`: requests seen, passed on by level, refused by step of clause 8.1. Totals only, never per request; in memory, reset on restart |
| `PORT` | listening port (default 8080) |

`GET /.well-known/atl-edge` describes the instance. `docker build -f edge/Dockerfile .` from the repository root builds an image; the tests run during the build.

A demonstration runs at https://edge-atl.cognitagrc.io, in front of a copy of the demonstration hotel site. `/search` needs level 1 there, and the site's answers include an `edge` member showing what the edge passed on. It trusts the public test keys of `reference/core/keys.js` only.

## Known gaps

- **Nonces and operator attestations are remembered in memory, per instance.** Several instances behind a load balancer each keep their own; use `ATL_EDGE_STATELESS_L1` or a single instance.
- **Revocation is a static list** from the environment. Fetching and caching a status list is not implemented.
- **The MCP binding is not checked here**: a tool call travels in the body, and the edge passes it to the application or gateway, which verifies it.
- **Not a WebAssembly module** and not a plugin for Envoy, NGINX or a CDN: a separate process.
