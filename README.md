# Agent Trust Layer (ATL)

**An open specification for verifiable identity, delegated authority, declared intent and provenance of the actions of AI agents.**

> Every action taken by an AI agent on a network should be able to answer four questions, verifiably and with respect for privacy: who is acting, on whose behalf, with what right, and for what purpose.

**Status: discussion draft (ATL-0001, Draft 0.2, December 2026).** This is a proposal. It is not a standard, and no standards body has reviewed or approved it. A first reference implementation covers trust levels L0 to L2; it is not for production use. See [reference/](reference/README.md) and [ROADMAP.md](ROADMAP.md).

*Version française : la spécification existe en français, voir [spec/](spec/). Les contributions en français sont les bienvenues.*

## What ATL is

ATL adds one signed header to an agent's request. The header carries:

| Component | Answers | Built on |
|---|---|---|
| Agent identity (AID) | Who is acting, and who operates it? | W3C DIDs and Verifiable Credentials |
| Delegated mandate | On whose behalf, within what limits? | Scope-restricted, attenuable tokens |
| Intent declaration | For what purpose? | A small registered vocabulary |
| Provenance chain | Who authorized what? | Signed receipts, transparency logs |

The request is signed with HTTP Message Signatures (RFC 9421). ATL defines no new cryptography.

A service then decides per action which of five trust levels it requires: L0 (anonymous, today's traffic) to L4 (independently audited). Reading the public web never requires ATL.

## Read the specification

- English: [spec/Layer8_Agent_Trust_Layer_Specification_D0.2_EN.pdf](spec/Layer8_Agent_Trust_Layer_Specification_D0.2_EN.pdf)
- Français : [spec/Couche8_Agent_Trust_Layer_Specification_D0.2_FR.pdf](spec/Couche8_Agent_Trust_Layer_Specification_D0.2_FR.pdf)

The sources are in [spec/src/](spec/src/). To rebuild both PDFs you need Node.js, Google Chrome and `pdftotext` (Poppler):

```
node spec/src/build.js
```

Set `CHROME_PATH` if Chrome is not at the default Windows location.

## What is here, and what is not

| Path | Content | State |
|---|---|---|
| `spec/` | The specification, French and English | Draft 0.2 |
| `reference/verifier/` | Relying-party verifier and middleware (Node.js) | L0 to L2, experimental |
| `reference/agent/` | Agent-side signing library (Node.js) | L0 to L2, experimental |
| `test-vectors/` | 28 requests with the expected decision | Generated, provisional token format |

## How to take part

The most useful contribution today is criticism of the draft, clause by clause. Open an issue with the "Comment on a clause" template. Annex D of the specification lists the questions the draft leaves open. See [CONTRIBUTING.md](CONTRIBUTING.md).

Security and privacy reviewers: see [SECURITY.md](SECURITY.md). An identity layer that is badly designed becomes a surveillance tool; objections of that kind are wanted early.

## Governance

Cognita GRC, Inc. publishes this draft and stewards the project for now. The stated intent is to transfer the specification to a neutral body once it has independent implementers. See [GOVERNANCE.md](GOVERNANCE.md).

## Licences

- Code: [Apache License 2.0](LICENSE).
- Specification text and figures: [Creative Commons Attribution 4.0](licenses/CC-BY-4.0.txt).
- Patents: see [PATENTS.md](PATENTS.md).
- Contributions: [Developer Certificate of Origin 1.1](licenses/DCO-1.1.txt); no copyright assignment.

Author and editor of the draft: Guillaume Emmanuel KALDJOB, Cognita GRC, Inc.
