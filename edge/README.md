# atl-edge and atl-mcp-guard (Go)

Two Agent Trust Layer verifiers that run as reverse proxies, Go standard library only, each one static binary:

- **atl-edge**, in front of a site: steps 1 to 5 of clause 8.1, for HTTP (Annex F of draft ATL-0001/D0.4); or, with a configuration file, all ten steps (see "atl-edge in full mode");
- **atl-mcp-guard**, in front of an MCP server: all ten steps, for tool calls (Annex G). See its section below.

The package `atl` they are built on also verifies HTTP requests in full, all ten steps, inside a Go application: see "Full verification of HTTP requests in a Go application".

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

## atl-mcp-guard: all ten steps in front of an MCP server

`cmd/atl-mcp-guard` sits in front of an unmodified MCP server (Streamable HTTP transport) and verifies every `tools/call` in full, steps 1 to 10 of clause 8.1, as Annex G binds them: the agent's signature over the JCS of method, tool, server origin and members, the arguments digest, the operator and its anchors, revocation, the mandate and its derivation chain, the proof of a verified person, the intent and its limits, the level the policy requires, and the consumption of the mandate, last and atomically.

- A refused call never reaches the server. The agent gets JSON-RPC error `-32001`, with `data.requiredLevel` when the level is the cause, and never the reason.
- An accepted call is forwarded **without** its `_meta.agentTrust`, with `Atl-Guard-Level`, `Atl-Guard-Intent`, `Atl-Guard-Agent` and `Atl-Guard-Operator` set by the guard (a caller's own copies are removed). The server's answer comes back with the signed receipt in `result._meta.agentTrustReceipt`, in a JSON answer or in the event of an event stream that answers the call, and in an `Agent-Trust-Receipt` header.
- Every other message (`initialize`, `tools/list`, notifications, the server's event stream, session end) passes through unchanged.
- **When the action is known not to have taken place, the mandate's spend is given back** (proposed for Draft 0.5: `spec/proposals/0.5-release.md`, French in `0.5-release.fr.md`). The guard does so in three cases only: the call could not be sent to the server at all; the policy asked for a confirmation the guard cannot obtain; or the server says, itself, that it did nothing. The server says it with the response header `Atl-Action: not-performed`, or inside its JSON-RPC answer with `result._meta.agentTrustAction` (or `error.data.agentTrustAction`) set to `"not-performed"`, which is what a tool that cannot set headers uses. The agent then receives `Agent-Trust-Released: ?1` and `agentTrustReleased: true` in the answer, and no receipt. A call that was sent and whose outcome is unknown (a timeout, a broken connection, a 5xx, a tool error with no statement) stays spent: an error does not say whether the action ran.
- Each release is bound to the spend the store recorded for that one call: it gives back what was recorded, once. The released call is still a replay; the agent signs a new one to try again.
- `releaseOnProtocolError` (off by default) makes the guard read the JSON-RPC errors -32700, -32600, -32601 and -32602 from the server as "not carried out". Turn it on only for a server that uses those codes as JSON-RPC and MCP define them, never after acting.
- In an event-stream answer the receipt, or the release, is in the event that answers the call, not in a header: the headers have left before the answer exists.
- **By digest.** An agent may designate its operator attestation by digest (Draft 0.4) and, as proposed for Draft 0.5 (`spec/proposals/0.5-by-digest.md`), its mandate and its principal proof (`mandateDigest`, `principalDigest`), once the guard has verified them inline. Each is verified again in full on every call. With Redis configured, the copies of a guard share what they hold, operator attestations included; without it, each copy knows only what it saw.
- `GET /.well-known/atl-mcp-guard` describes the instance, including the identifier receipts are signed under.

It gives the JavaScript reference's decision, level, reason and required level on every published MCP vector (`atl/mcp_test.go`), accepts the tool calls the Python library signs (`../interop/run.mjs`), and each of its protections is shown necessary by a test that fails without it. Measured on a laptop: about 0.4 to 0.6 ms for all ten steps of an accepted level-2 call (`go test -bench BenchmarkVerifyToolCall ./atl`).

```
go build ./cmd/atl-mcp-guard
ATL_MCP_GUARD_CONFIG=guard.json ATL_MCP_GUARD_RECEIPT_SEED=<32 octets, base64url> ./atl-mcp-guard
```

`guard.json`:

```json
{ "origin": "https://tools.example",
  "upstream": "http://127.0.0.1:3000",
  "trustAnchors": ["did:key:z6Mk..."],
  "principalIssuers": ["did:key:z6Mk..."],
  "policy": { "balance": { "minLevel": 1 }, "transfer": { "minLevel": 2 }, "add-beneficiary": { "minLevel": 3 } },
  "tools": [
    { "name": "get_balance", "intent": "balance" },
    { "name": "transfer", "intent": "transfer", "amount": "amount", "currency": "currency" },
    { "name": "add_beneficiary", "intent": "add-beneficiary" } ] }
```

`origin` is the public address agents sign for; it is never taken from the request. `amount`, `currency` and `payee` are dot paths into the tool's arguments; a `currency` that starts with `=` is fixed (`"=USD"`). Since Draft 0.4, a mandate may name the payees an intent may benefit: the guard reads the payee at `payee` and refuses a call whose payee the mandate does not name, or cannot be read. A mandate carrying a term the guard does not implement is refused. A tool not listed has no intent, so the policy's `"*"` rule decides or the call is refused. Other keys: `minAnchors`, `revoked` (a static list), `receiptOnRefuse`, `maxBody`. The configuration can also be given whole in `ATL_MCP_GUARD_CONFIG_JSON`. The receipt key is never in the file: without `ATL_MCP_GUARD_RECEIPT_SEED` a key is drawn at start and receipts change issuer at every restart. `docker build -f edge/Dockerfile.mcp-guard .` from the repository root builds an image; the tests run during the build.

**Several copies, one state.** With `ATL_MCP_GUARD_REDIS_URL` (`redis://[user:password@]host:port[/db]`, or `rediss://`) the copies of the guard share their nonces and the consumption of mandates in Redis, so a mandate cannot be spent twice whichever copy receives the call. Each check-and-spend of a mandate chain is one Lua script, which Redis runs atomically. `ATL_MCP_GUARD_REDIS_PREFIX` separates relying parties on one Redis (default: the origin). If Redis does not answer at start the guard does not start; once started, a call it cannot record is refused (`store-unavailable`), never let through. One Redis (with a replica) is supported, not a Redis Cluster. Measured by `TestTwoProcessesSharedRedisNoDoubleSpend` (needs `ATL_TEST_REDIS_URL`; skipped, and saying so, without it), and `TestTwoProcessesInMemoryDoubleSpend` shows two in-memory copies do double-spend.

**Revocation list.** `"revocationFeed": { "url": "https://atl.cognitagrc.io/revocations/<tenant id>", "issuer": "did:key:…" }` fetches a revocation list whole every five minutes (`refreshSeconds`), without saying which agent it checks, and accepts it only when it is signed by `issuer`, current, and states a lifetime of 300 to 86 400 seconds (5.2). Checks are answered from the copy held. When that copy is older than its lifetime and cannot be refreshed, calls at level 2 and above are refused (`revocation-stale`); level 1 is still accepted, as 5.2 allows.

**Public ledger.** `"ledger": { "url": "https://atl.cognitagrc.io/v1/ledger/receipts" }`, with the tenant's API key in `ATL_MCP_GUARD_LEDGER_KEY`, sends every receipt the guard signs to the ATL Gateway, which appends its salted fingerprint to the public ledger if the receipt's key is one the tenant declared (`receiptIssuers` in its configuration). Sending happens in the background, from a bounded queue, so a slow ledger never holds up a call; receipts dropped or refused are counted and logged.

A demonstration runs at https://mcp-atl.cognitagrc.io/bank/mcp, in front of a pretend core-banking MCP server (`get_balance` at level 1, `transfer` at level 2 in US dollars, `add_beneficiary` at level 3, so always refused). It trusts only the public test keys of `reference/core/keys.js`.

What it does not do yet:

- **No confirmation channel.** A policy with `confirm` answers `confirmation-required` and does not call the server: asking the person through a channel the agent does not control is not built.
- **A batch that contains a tool call is refused**, so that each call keeps its own decision and receipt.
- **Levels L3 and L4** are not implemented; a call claiming them is evaluated at level 2 at most.

## atl-edge in full mode: level 2 in front of any HTTP application, no code

Give `atl-edge` a configuration file and it verifies **all ten steps** on every request, in front of an application written in any language: mandate and its derivation chain, principal proof, intent, limits and payees, policy, spending, receipt. The routes in the file say what each request does (clause 5.4 b), so the application is not changed for level 2.

```json
{ "origin": "https://bank.example", "upstream": "http://app.internal:8080",
  "trustAnchors": ["did:key:..."], "principalIssuers": ["did:key:..."],
  "policy": { "balance": { "minLevel": 1 }, "transfer": { "minLevel": 2 }, "*": { "minLevel": 0 } },
  "routes": [
    { "method": "POST", "path": "/accounts/*/transfers", "intent": "transfer",
      "amount": "amount.value", "currency": "amount.currency", "payee": "to" },
    { "method": "GET", "path": "/accounts/*/balance", "intent": "balance" } ],
  "revocationFeed": { "url": "https://atl.cognitagrc.io/revocations/<tenant>", "issuer": "did:key:..." },
  "ledger": { "url": "https://atl.cognitagrc.io/v1/ledger/receipts" } }
```

```
ATL_EDGE_CONFIG=atl-edge.json ATL_EDGE_RECEIPT_SEED=<32 octets, base64url> ./atl-edge
```

- **Routes.** `path` is matched segment by segment: `*` is one segment, a final `**` any remainder; `method` empty or `*` matches all. `amount`, `currency` and `payee` name where the value is: a dotted path in the JSON body, `query:<name>`, `path:<n>` (the n-th segment, from 0), or `=<value>` for a constant. A value that is absent leaves the field empty, and a mandate with a limit then refuses the request: a missing amount is never read as zero. A query or path amount counts only if it is plain decimal digits. The first route that matches decides; a request no route matches is decided by the `*` rule, or refused.
- **The edge refuses to start** on a configuration that would run and not protect: no policy, no routes, a route whose intent has no rule (and no `*` rule), a rule without `minLevel`, no trust anchor.
- **What the application receives**: `Atl-Edge-Level`, `Atl-Edge-Identified`, `Atl-Edge-Agent`, `Atl-Edge-Operator`, `Atl-Edge-Via` and `Atl-Edge-Intent`, set by the edge after removing any a caller sent, and the body unchanged.
- **When the application did not carry an action out** (it refused it itself, the account was frozen, the payee blocked), it answers with the response header `Atl-Action: not-performed`, whatever its status. The edge gives the spend back, issues no receipt, and the agent reads `Agent-Trust-Released: ?1`. A request that never reached the application is given back too. Any other answer, an error status included, stays spent with its receipt: an error status alone does not say whether the action ran. The application cannot set `Agent-Trust-Receipt` or `Agent-Trust-Released` itself; the edge removes them.
- **Refusals** are `403 {"error":"refused"}`, with `Agent-Trust-Required: level=N` or `Agent-Trust-Inline` when they apply; the reason goes to the edge's log only (`reason=payee-not-allowed`, and so on). A `confirm` decision is answered `202` and nothing runs: the edge has no channel to obtain the confirmation.
- **Several copies**: `ATL_EDGE_REDIS_URL` makes them share nonces, mandate consumption and the values sent by digest (operator attestations included). Without it, run one copy: two copies with their own memory would each accept a single-use mandate once.
- Secrets are never in the file: `ATL_EDGE_RECEIPT_SEED`, `ATL_EDGE_LEDGER_KEY`, `ATL_EDGE_REDIS_URL`. Without a receipt seed, receipts are signed by a key drawn at start.
- `GET /.well-known/atl-edge` says `"steps": "1-10"` and names the receipt key; `GET /.well-known/atl-policy` publishes the policy.

Without a configuration file, `atl-edge` runs as before: steps 1 to 5, with the environment variables of "Run".

**Live demonstration**: https://edge-bank-atl.cognitagrc.io, in front of a demonstration bank (no money moves). Its home page has a button that runs a real agent through the edge, eight requests, and shows what came back. `GET /.well-known/atl-edge` and `GET /.well-known/atl-policy` describe it; `GET /api/accounts/ACCT-0001-DEMO/balance` needs level 1, `POST /api/accounts/ACCT-0001-DEMO/transfers` with `{"amount": <cents>, "currency": "USD", "to": "<payee>"}` needs level 2. The bank refuses a transfer above its balance itself, with `Atl-Action: not-performed`, and the spend comes back. Its receipts are appended to the public ledger of the ATL Gateway.

Checked end to end by `node ../interop/edge_full_e2e.mjs`: it builds the binary, starts it in full mode in front of a small application that knows nothing of ATL, and drives it with the Python agent library over real HTTP. That covers acceptance with a signed receipt, a refusal by the application and the spend given back, a budget, a payee not named, by digest with the hint and one retry, level 1, forged edge headers, and the policy (12 checks).

## Full verification of HTTP requests in a Go application

The edge stops at step 5. A relying party written in Go performs the other five itself, with the same package: `ToolVerifier.VerifyRequest` runs **all ten steps** on an HTTP request (mandate and its derivation chain, principal proof, intent, limits and payees, policy, consumption, receipt), and `ToolVerifier.Handler` is the middleware that does it in front of an `http.Handler`. Steps 1 to 3 are the edge's own code and steps 4 to 10 are the guard's: one policy, one mandate store and one store of held values serve the HTTP requests and the tool calls of a relying party.

```go
v, err := atl.NewToolVerifier(atl.ToolConfig{
	Config:           atl.Config{Origin: "https://shop.example", TrustAnchors: anchors},
	PrincipalIssuers: issuers,
	Policy:           map[string]atl.Rule{"search": {MinLevel: one}, "book": {MinLevel: two}},
	// The relying party says what a request does (clause 5.4 b). Never take it from what the agent declares.
	ClassifyRequest: func(r atl.Request) atl.Action {
		if r.Method == "POST" && r.URL == "/reservations" {
			return atl.Action{Intent: "book", Amount: amountOf(r.Body), Currency: "EUR"}
		}
		return atl.Action{Intent: "search"}
	},
	ReceiptSeed: seed, // 32 octets, from a secret store
})
http.ListenAndServe(":8080", v.Handler(app, atl.HandlerConfig{}))
```

- An accepted request reaches the application with the decision and the body: `atl.AcceptedFrom(r)`. When the application knows it did not carry the action out, it calls `Release()` on it BEFORE it starts its response: the spend is given back once, the response carries `Agent-Trust-Released: ?1` and no receipt. Once the response has started the outcome is final, and `Release()` gives nothing back.
- A refusal is answered `403 {"error":"refused"}`, with `Agent-Trust-Required: level=N` when the level is the cause and `Agent-Trust-Inline` when a value sent by digest is not held. It never says which verification failed.
- A `confirm` decision is handed to `HandlerConfig.OnConfirm`; without one the answer is `202`, nothing runs and the spend is given back (`Agent-Trust-Released: ?1`).
- The receipt, for level 2 and above, is put in the response field `Agent-Trust-Receipt` when the application starts its response, and given to `HandlerConfig.OnReceipt` (for a ledger), unless the spend was given back. The policy is published at `/.well-known/atl-policy`.
- A verifier built with `Classify` only (tools) refuses every HTTP request, and one built with `ClassifyRequest` only refuses every tool call: a binding nobody qualified is never served by the fallback rule of the policy.
- Use `RedisStore` for `Nonces`, `Mandates` and `Held` when several processes serve one relying party, as for the guard.

It gives the JavaScript reference's decision, level, reason and required level on each of the 54 published HTTP vectors and on the by-digest sequence (`atl/http_test.go`); on the requests the Python library signs, it agrees with the reference, and their receipts name the same request, decision, level and provenance (`../interop/run.mjs`). Its rules, those of the middleware and of full mode were each removed in turn (37 in all), and each time a test failed. Two copies sharing one Redis behave as one relying party (`TestHTTPGuardCopiesShareOneRedis`).

Measured on a laptop (Intel i5-1135G7, `go test -run ^$ -bench VerifyRequest -benchmem ./atl`): about **0.36 to 0.40 ms** for all ten steps of an accepted level-2 HTTP request, the same with operator, mandate and proof sent by digest (each is verified again in full, by design: holding a value earns it no trust), and about **0.22 ms** for the edge's steps 1 to 5 at level 1. Most of it is the five Ed25519 verifications. The edge adds the network hop to the application.

## Known gaps

- **In the default mode (steps 1 to 5), operator attestations by digest are remembered per instance**; full mode shares them through Redis. Nonces can be shared: with `ATL_EDGE_REDIS_URL` the copies of the edge keep them in one Redis. Without it, use `ATL_EDGE_STATELESS_L1` or a single instance.
- **Revocation**: a static list (`ATL_EDGE_REVOKED`), and a list fetched whole and cached with `ATL_EDGE_REVOCATION_URL` and `ATL_EDGE_REVOCATION_ISSUER` (5.2). The edge establishes L1 at most, which 5.2 allows to accept while the list is stale; the application applies the stale rule at L2.
- **The MCP binding is not checked here**: a tool call travels in the body, and the edge passes it to the application or gateway, which verifies it.
- **Not a WebAssembly module** and not a plugin for Envoy, NGINX or a CDN: a separate process.
