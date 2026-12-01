# Reference implementation

An agent library and a relying-party verifier for draft ATL-0001/D0.3, trust levels **L0 to L2**. Node.js 22 or later, no dependency.

**Not for production use.** It exists to test the specification and to give other implementers something to compare with. No one outside the project has reviewed it, and it has not been tested against another implementation of HTTP Message Signatures or of Web Bot Auth.

```
npm test        # 72 tests, including the 44 published test vectors
npm run demo    # a hotel site and an agent, over real HTTP on this machine
npm run vectors # regenerates ../test-vectors/vectors.json
```

Draft 0.3 is not wire-compatible with Draft 0.2. A header of the earlier draft is refused as an unsupported version.

## Where this sits in the network stack

"Layer 8" is a figure of speech (specification, clause 4.1). This code does not implement the OSI model and needs nothing from layers 1 to 6: it reads and writes HTTP messages, which are layer 7.

| Layer | What carries the request | What ATL adds |
|---|---|---|
| 8, agent trust | | `agent/` builds the trust header; `verifier/` checks it, records the use of the mandate and decides |
| 7, application | HTTP request and response | Four header fields: `Agent-Trust`, `Signature-Input`, `Signature`, `Content-Digest`; two response fields |
| 6 to 1 | TLS, TCP or QUIC, IP, link, physical | Nothing. Unchanged. |

- **On the agent side**, the library is the last step before the HTTP client sends.
- **On the service side**, the verifier runs where the application knows what a request does (Annex F). A proxy, a load balancer or TLS termination in front needs no change: the verifier checks the signature against the public origin you configure, not against what the back end sees.

The verifier opens no network connection. Identifiers carry their key (`did:key`, `did:jwk`), operator attestations arrive inline or are already held, and revocation is a function you supply from your own cached list.

## Use

Agent:

```js
import { createAgent } from 'atl-reference/agent';
import { pairwiseIdentity } from 'atl-reference/keys';

const identity = pairwiseIdentity(masterSeed, 'https://hotel.example');   // a different identifier for each site
const agent = createAgent({ identity, operator });
const signed = agent.signRequest(
  { method: 'POST', url: 'https://hotel.example/reservations', body },
  { level: 2, intent: { verb: 'book' }, mandate, principal, operatorByDigest: true });
await fetch(signed.url, { method: signed.method, headers: signed.headers, body: signed.body });
```

A mandate, issued by the person's device:

```js
import { issueMandate } from 'atl-reference/issue';

const mandate = issueMandate(principal, {
  agent: identity.did,                       // also bound to that agent's key (cnf.jkt)
  audience: 'https://hotel.example',         // exactly one site
  scope: [{ intent: 'book', maxAmount: 30000, currency: 'EUR' }],
  use: 'single',                             // or 'budget', or 'repeat'
  nbf, exp });
```

Relying party:

```js
import { createVerifier, middleware } from 'atl-reference/verifier';

const verifier = createVerifier({
  origin: 'https://hotel.example',                                              // your PUBLIC origin
  trustAnchors: [/* DIDs of the anchors you accept */],
  principalIssuers: [/* DIDs of the services whose principal proofs you accept */],
  policy: { read: { minLevel: 0 }, book: { minLevel: 2 }, pay: { minLevel: 3, confirm: true } },
  classify: (request) => ({ intent: 'book', amount: 28000, currency: 'EUR' }),  // how YOU qualify the action
  identity,                                                                      // your key, to sign receipts
  mandateStore,                                                                  // shared and transactional in production
});
app.use(middleware(verifier));
```

`classify` is the important part: the verifier compares the intent the agent declares with what the service itself says the request does (clause 5.4 b).

`mandateStore` is what stops a mandate being spent twice. The default keeps its record in memory, for one process. With several processes it must be a shared store whose `consume` is atomic.

## What is implemented

| Clause | Subject | State |
|---|---|---|
| 5.2 | Self-certifying identifiers (`did:key`, `did:jwk`), pairwise identifiers, operator and anchor attestations bound to the key, revocation hook | Implemented. The revocation list format and its caching are left to the caller |
| 5.3 | Mandate bound to the key and to one relying party; `single`, `budget`, `repeat`; atomic consumption along the derivation chain; narrowing of derived mandates | Implemented |
| 5.4 | Intent, three-way consistency | Implemented |
| 5.5 | Receipts linked to several earlier records | Implemented. Transparency logs: not in this package |
| 5.6 | Reputation and abuse cost | Not implemented |
| 5.7 | Typed JSON Web Tokens, EdDSA | Implemented |
| 6 | Header, size limit, operator by digest, signature, freshness, replay, stateless L1 option | Implemented |
| 7.3 | Web Bot Auth accepted as L1, from registered keys | Implemented from the draft as read; untested against a real deployment |
| 7, 8 | Levels L0 to L2, ten verification steps, four decisions, receipts for what is accepted | Implemented. L3 and L4: not implemented; a request claiming them is evaluated as L2 at most |
| 9.2, 9.3 | Selective disclosure, unlinkable proofs | **Not met for the principal proof.** See below |
| 9.4 | Verifiable threshold lifting of anonymity | Not implemented |
| Annex G | MCP binding | Implemented: `signToolCall` and `verifyToolCall`, with `test-vectors/mcp-vectors.json` |

## Known gaps

- **The principal proof is a placeholder.** It is a signed statement about a per-service key. The relying party learns no identity, but the service that issued the proof knows which key it attested, so clauses 9.2 and 9.3 are not met against that issuer.
- **An accepted action that later fails has still consumed the mandate.** There is no way to give a use back (Annex D, j).
- **Revocation.** `isRevoked` is a function you supply. Fetching, caching and expiring a status list, and the fail-closed behaviour of clause 5.2, are not implemented here.
- **Web Bot Auth.** Keys must be registered with the verifier; the key directory of that work is not fetched. Only `@authority` and `signature-agent` are handled as its covered components.
- **Structured fields.** Strings, tokens, integers, byte sequences, booleans, inner lists and parameters. Decimals, dates and display strings are rejected.
- **Signature components.** `@method`, `@target-uri`, `@authority`, `content-digest`, `agent-trust`, `signature-agent` and `idempotency-key` only.
- **Languages.** This directory is JavaScript. A Python agent library is in `../python/` and a Go edge verifier in `../edge/`; neither is a full verifier.
- **Policy location.** The policy is served at `/.well-known/atl-policy`, a path chosen here; the specification does not yet name one.

## Layout

```
core/      structured fields, keys and DIDs, tokens, signature base, issuing helpers
agent/     the agent library
verifier/  the verifier and its middleware
tools/     the fixed test scenario and the vector generator
test/      behaviour tests and the vector runner
examples/  hotel-demo.js
```

Test vectors are in [`../test-vectors/`](../test-vectors/). Each has the request as received, how the relying party qualifies the action, and the expected decision, level and reason. The vector runner builds its verifier from the published file alone. Each vector is checked by a verifier with no memory of the others; what depends on memory (replay, a mandate already spent, an operator known by its digest) is in the behaviour tests.
