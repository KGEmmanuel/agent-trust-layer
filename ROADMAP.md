# Roadmap

Horizons are objectives, not forecasts. Only what is listed under "Done" exists.

## Done

- Draft 0.3 of the specification, in French and English, correcting Draft 0.2 after a clause-by-clause audit (see Annex E of the specification).
- Several verifier processes, one state (2026-12-02): atl-mcp-guard and atl-edge share nonces and mandate consumption in Redis. Measured live: two copies of the deployed guard accepted exactly 10 of 40 concurrent $100.00 transfers on a $1,000.00 budget mandate.
- Revocation lists fetched whole and cached (5.2), with the stale rule; measured live: a revocation at the ATL Gateway reached the deployed guard in 185 s, and its lifting in 297 s.
- The guard sends every receipt it signs to the public ledger.
- Draft 0.4 (2026-12-02): payees in mandates, refused when not named; unknown mandate terms refused; implemented in the JavaScript reference and the Go guard, issued by the Python library, with 11 new test vectors (54 HTTP, 17 MCP).
- A reference verifier and agent library for levels L0 to L2, with 44 test vectors (milestones M2 and M3, and M4 in part: no third party has reproduced the verdicts).

- A spend is given back when the action is known not to have taken place (2026-12-04, proposed for Draft 0.5: `spec/proposals/0.5-release.md`), in the JavaScript reference and the Go guard. Before, a call the server refused or could not receive, or one stopped for a confirmation, used up the person's mandate for nothing. Measured live the same day on the deployed guard (two copies, one Redis): a transfer the bank refused for insufficient funds was given back and the same mandate then covered a transfer that ran; before the change, 6 of the 8 checks failed. Tightened the same day: a release is bound to the spend the store recorded for one call (at most once, never more than recorded, never below zero, the released call still a replay); the server may make its statement inside the JSON-RPC answer; `test-vectors/release-vectors.json` (8 sequences) is run by the JavaScript and Go tests; the Redis scripts are unit-tested with an in-process Redis; French text of the proposal.
- The mandate and the principal proof by digest (2026-12-05, proposed for Draft 0.5: `spec/proposals/0.5-by-digest.md`), as Draft 0.4 allows for the operator attestation. Measured with the reference agent: the `Agent-Trust` field of a level-2 request goes from 1,681 octets (operator by digest) to 306, and stays at 306 for a mandate with 100 payees, which takes 7,174 inline. A value designated by digest is verified again in full on every request. Implemented in the JavaScript reference (HTTP and MCP) and in Go (MCP); `test-vectors/by-digest-vectors.json`. Since the same day a relying party may say which members to send inline when it refuses for a digest it does not hold (`Agent-Trust-Inline`), and the Python library signs by digest and retries once on that hint; what it signs is verified by the JavaScript reference and the Go guard (30 interop checks).
- Full verification of HTTP requests in Go (2026-12-05): `ToolVerifier.VerifyRequest` and its middleware perform all ten steps, where the Go code stopped at step 5 for HTTP. It gives the reference's decision on the 54 HTTP vectors, and its receipts name the same request as the reference's. Writing it found a defect in a published vector file: the by-digest HTTP sequence carried its request body as a serialized Node buffer, which only JavaScript could read; it is now text, as in the other files.
- Level 2 in front of any HTTP application, no code (2026-12-05): `atl-edge` in full mode, configured with route rules that say what each request does; the application only says `Atl-Action: not-performed` when it did not act, and the spend is given back. Checked end to end with the binary and the Python agent library (`interop/edge_full_e2e.mjs`). Measured: 0.36 to 0.40 ms for the ten steps of a level-2 HTTP request. Fixed on the way: the Go middleware attached the receipt before the application ran, so an action the application gave back still left with a receipt.

## Version 1 scope: trust levels L1 and L2 only

Version 1 is deliberately narrow. It covers what can be built with HTTP Message Signatures, the `Agent-Trust` header and a mandate token.

In scope:

- agent identity and operator attestation (clause 5.2);
- the header and its signature (clause 6);
- the mandate and the intent, as typed JSON Web Tokens (clauses 5.3, 5.4 and 5.7);
- the verification procedure and receipts (clause 8).

Deferred to later versions:

- reputation and abuse cost (clause 5.6);
- the selective-disclosure proof suite (clause 9.2);
- threshold lifting of anonymity, and so levels L3 and L4 (clause 9.4);
- bindings other than HTTP and MCP (clause 6.6 and Annex G).

## Milestones

| Milestone | Content | Done when |
|---|---|---|
| M1 | Public repository, licences settled, patent commitment reviewed by counsel | The repository is public |
| M2 | Mandate token profile specified | Done in Draft 0.3 |
| M3 | Reference verifier (one web framework) and agent signing library | Both pass the test vectors |
| M4 | Test vectors and a public demonstration service | A third party reproduces the verdicts |
| M5 | Survey of related work and alignment | Annex G of Draft 0.3 states the relation; alignment itself (Web Bot Auth profile, delegation draft, transparency receipts) is not done |
| M5b | A Python agent library and a verifier that runs at the edge (Rust or Go) | Done 2026-12-01: `python/` and `edge/` (Go) pass the test vectors and accept each other's output (`interop/`) |
| M5c | MCP binding implemented | Done 2026-12-01: the reference verifier refuses out-of-mandate, replayed and altered tool calls (`mcp-vectors.json`) |
| M6 | First relying party enforcing L2 on a real action | The relying party says so publicly |
| M7 | Internet-Draft for the HTTP binding | Submitted |
| M8 | Two independent, interoperating implementations | Transfer to a neutral body begins (see GOVERNANCE.md) |
