# Agent Trust Layer (ATL)

**An open specification for verifiable identity, delegated authority, declared intent and provenance of the actions of AI agents.**

> Every action taken by an AI agent on a network should be able to answer four questions, verifiably and with respect for privacy: who is acting, on whose behalf, with what right, and for what purpose.

**Status: discussion draft (ATL-0001, Draft 0.4, December 2026).** This is a proposal. It is not a standard, and no standards body has reviewed or approved it. A first reference implementation covers trust levels L0 to L2; it is not for production use. See [reference/](reference/README.md) and [ROADMAP.md](ROADMAP.md).

*Version française : la spécification existe en français, voir [spec/](spec/). Les contributions en français sont les bienvenues.*

## What ATL is

ATL adds one signed header to an agent's request. The header carries:

| Component | Answers | Built on |
|---|---|---|
| Agent identity (AID) | Who is acting, and who operates it? | Self-certifying identifiers (W3C DIDs), different for each site for a personal agent |
| Delegated mandate | On whose behalf, within what limits? | JSON Web Tokens bound to the agent's key and to one site, spendable once or up to a total |
| Intent declaration | For what purpose? | A small registered vocabulary |
| Provenance chain | Who authorized what? | Signed receipts, transparency logs |

The request is signed with HTTP Message Signatures (RFC 9421). ATL defines no new cryptography, and a verifier calls no issuer to check a request: identifiers are self-certifying, attestations travel with the request, and revocation is a list it caches. What a verifier does need, from level L2, is state of its own: which nonces it has seen and what each mandate has spent. A relying party that runs several verifiers must share that state between them (the Go guard does it with Redis); nothing in this draft says how to share it across regions.

ATL is meant to sit on top of the IETF work on signed automated traffic ("Web Bot Auth"), which says which operator's software sent a request. ATL adds what that work leaves out: on whose behalf, within what limits, and a receipt. A site may accept a Web Bot Auth signature as ATL level 1.

A service then decides per action which of five trust levels it requires: L0 (anonymous, today's traffic) to L4 (independently audited). Reading the public web never requires ATL.

## Read the specification

- English: [spec/Layer8_Agent_Trust_Layer_Specification_D0.4_EN.pdf](spec/Layer8_Agent_Trust_Layer_Specification_D0.4_EN.pdf)
- Français : [spec/Couche8_Agent_Trust_Layer_Specification_D0.4_FR.pdf](spec/Couche8_Agent_Trust_Layer_Specification_D0.4_FR.pdf)

Draft 0.4 adds one term to the mandate, the payees an intent may benefit (such as the accounts a transfer may reach), and the rule that a relying party refuses a mandate carrying a term it does not implement. The header is unchanged and keeps its version member "0.3". Draft 0.3 remains in `spec/` for reference.

The sources are in [spec/src/](spec/src/). To rebuild both PDFs you need Node.js, Google Chrome and `pdftotext` (Poppler):

```
node spec/src/build.js
```

Set `CHROME_PATH` if Chrome is not at the default Windows location.

## What is here, and what is not

| Path | Content | State |
|---|---|---|
| `spec/` | The specification, French and English | Draft 0.4 |
| `reference/verifier/` | Relying-party verifier and middleware (Node.js) | L0 to L2, experimental |
| `reference/agent/` | Agent-side signing library (Node.js), HTTP and MCP tool calls | L0 to L2, experimental |
| `python/` | Agent-side library in Python: HTTP (with `httpx`) and MCP tool calls | L0 to L2, experimental; not on PyPI |
| `edge/` | In Go: an edge verifier for sites (steps 1 to 5 of clause 8.1, or all ten with route rules and no change to the application), an MCP guard that verifies tool calls in full in front of any MCP server, and a library that verifies HTTP requests in full inside a Go application | Edge L0 and L1, or L0 to L2 in full mode; guard and library L0 to L2; experimental |
| `test-vectors/` | 45 HTTP requests, 15 MCP tool calls and 11 canonical-JSON cases, with the expected results | Generated |
| `interop/` | Checks that the three implementations accept each other's output | Run by hand |

## How to take part

Draft 0.3 is the result of such criticism: a clause-by-clause audit of Draft 0.2 found, among other things, that a mandate could be spent many times and that the same mandate shown to several sites linked the person behind it. Annex E of the specification lists what changed.

The most useful contribution today is more criticism of the draft, clause by clause. Open an issue with the "Comment on a clause" template. Annex D of the specification lists the questions the draft leaves open. See [CONTRIBUTING.md](CONTRIBUTING.md).

Security and privacy reviewers: see [SECURITY.md](SECURITY.md). An identity layer that is badly designed becomes a surveillance tool; objections of that kind are wanted early.

## Governance

Cognita GRC, Inc. publishes this draft and stewards the project for now. The stated intent is to transfer the specification to a neutral body once it has independent implementers. See [GOVERNANCE.md](GOVERNANCE.md).

## Licences

- Code: [Apache License 2.0](LICENSE).
- Specification text and figures: [Creative Commons Attribution 4.0](licenses/CC-BY-4.0.txt).
- Patents: **no patent commitment is in force yet.** See [PATENTS.md](PATENTS.md).
- Contributions: [Developer Certificate of Origin 1.1](licenses/DCO-1.1.txt); no copyright assignment.

Author and editor of the draft: Guillaume Emmanuel KALDJOB, Cognita GRC, Inc.
