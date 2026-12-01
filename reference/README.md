# Reference implementation

An agent library and a relying-party verifier for draft ATL-0001/D0.2, trust levels **L0 to L2**. Node.js 22 or later, no dependency.

**Not for production use.** It exists to test the specification and to give other implementers something to compare with. No one outside the project has reviewed it, and it has not been tested against another implementation of HTTP Message Signatures.

```
npm test        # 45 tests, including the 28 published test vectors
npm run demo    # a hotel site and an agent, over real HTTP on this machine
npm run vectors # regenerates ../test-vectors/vectors.json
```

## Where this sits in the network stack

"Layer 8" is a figure of speech (specification, clause 4.1). This code does not implement the OSI model and needs nothing from layers 1 to 6: it reads and writes HTTP messages, which are layer 7.

| Layer | What carries the request | What ATL adds |
|---|---|---|
| 8, agent trust | | `agent/` builds the trust header; `verifier/` checks it and decides |
| 7, application | HTTP request and response | Four header fields: `Agent-Trust`, `Signature-Input`, `Signature`, `Content-Digest`; two response fields |
| 6 to 1 | TLS, TCP or QUIC, IP, link, physical | Nothing. Unchanged. |

In practice:

- **On the agent side**, the library is the last step before the HTTP client sends. It takes the request the agent wants to make and returns the same request with the headers added.
- **On the service side**, the verifier is a middleware: it runs after the web server has parsed the HTTP request and before the application's own handler. It accepts, asks for confirmation, or refuses.

A proxy, a load balancer or TLS termination in between needs no change, provided it does not rewrite the method, the path, the body or these headers.

## Use

Agent:

```js
import { createAgent } from 'atl-reference/agent';

const agent = createAgent({ identity, operator });           // the agent's key and its operator's attestation
const signed = agent.signRequest(
  { method: 'POST', url: 'https://hotel.example/reservations', body },
  { level: 2, intent: { verb: 'book' }, mandate, principal });
await fetch(signed.url, { method: signed.method, headers: signed.headers, body: signed.body });
```

Relying party:

```js
import { createVerifier, middleware } from 'atl-reference/verifier';

const verifier = createVerifier({
  origin: 'https://hotel.example',
  trustAnchors: [/* DIDs of the anchors you accept */],
  principalIssuers: [/* DIDs of the services whose principal proofs you accept */],
  policy: { read: { minLevel: 0 }, book: { minLevel: 2 }, pay: { minLevel: 3, confirm: true } },
  classify: (request) => ({ intent: 'book', amount: 28000, currency: 'EUR' }),  // how YOU qualify the action
  identity,                                                                      // your key, to sign receipts
});
app.use(middleware(verifier));
```

`classify` is the important part. The verifier compares the intent the agent declares with what the service itself says the request does (clause 5.4 b). The service writes that function; the agent has no say in it.

## What is implemented

| Clause | Subject | State |
|---|---|---|
| 5.2 | Agent identity, operator attestation, anchors, revocation hook | Implemented with `did:key` only |
| 5.3 | Mandate, limits, audience, derived mandates and narrowing | Implemented |
| 5.4 | Intent, three-way consistency | Implemented |
| 5.5 | Receipts chained by `provenance` | Implemented. Transparency logs: not implemented |
| 5.6 | Reputation and abuse cost | Not implemented |
| 6 | Header, signature, freshness, replay | Implemented |
| 7, 8 | Levels L0 to L2, verification steps, four decisions | Implemented. L3 and L4: not implemented; a request claiming them is evaluated as L2 at most |
| 9.2, 9.3 | Selective disclosure, unlinkable proofs | **Not met.** See below |
| 9.4 | Threshold lifting of anonymity | Not implemented |

## Known gaps

- **Provisional token format.** Mandates, attestations, principal proofs and receipts are signed JSON in a format of this project's own (`core/token.js`). The specification asks for W3C Verifiable Credentials for attestations and leaves the mandate format open (Annex D, f). These tokens will change.
- **The principal proof is a placeholder.** It is a signed statement about a per-service key. The relying party learns no identity, but the service that issued the proof knows which key it attested, so clauses 9.2 and 9.3 are not met against that issuer.
- **`did:key` only.** There is no key rotation and no revocation in the identifier itself; revocation is a function the relying party supplies.
- **Structured fields.** Strings, tokens, integers, byte sequences, booleans, inner lists and parameters. Decimals, dates and display strings are rejected.
- **Signature components.** Only `@method`, `@target-uri`, `content-digest` and `agent-trust` are accepted as covered components.
- **Audience.** A mandate names relying parties by exact origin. Classes of relying parties (clause 5.3 d) are not supported.
- **Nonce store.** In memory, for one process.
- **Policy location.** The policy is served at `/.well-known/atl-policy`, a path chosen here; the specification does not yet name one.

## Layout

```
core/      structured fields, keys and did:key, tokens, signature base, issuing helpers
agent/     the agent library
verifier/  the verifier and its middleware
tools/     the fixed test scenario and the vector generator
test/      behaviour tests and the vector runner
examples/  hotel-demo.js
```

Test vectors are in [`../test-vectors/`](../test-vectors/). Each has the request as received, how the relying party qualifies the action, and the expected decision, level and reason. The vector runner builds its verifier from the published file alone.
