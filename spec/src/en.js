module.exports = {
  meta: {
    lang: 'en', file: 'Layer8_Agent_Trust_Layer_Specification_D0.2_EN.pdf',
    title: 'ATL-0001 Draft 0.2 — Layer 8: Agent Trust Layer',
    desig: 'ATL-0001/D0.2, December 2026', running: 'Layer 8 — Agent Trust Layer (ATL)',
    foot: 'Discussion draft. This document is a proposal and is not an approved standard.', contents: 'Contents',
  },
  labels: {
    stack: [['8', 'Agent trust (ATL)', 'Who acts, for whom, with what right, for what purpose'], ['7', 'Application', 'HTTP, MCP, APIs, electronic mail'], ['6', 'Presentation', 'Encoding, encryption'], ['5', 'Session', 'Dialogue control'], ['4', 'Transport', 'TCP, UDP, QUIC'], ['3', 'Network', 'IP'], ['2', 'Data link', 'Ethernet, Wi-Fi'], ['1', 'Physical', 'Cables, radio']],
    roles: { principal: ['Principal', 'person or organization', 'that delegates'], agent: ['Agent', 'holds the AID key,', 'signs each request'], rp: ['Relying party', 'service that verifies', 'and decides'], anchors: ['Trust anchors', 'several, independent'], operator: ['Operator', 'deploys the agent,', 'answers for it'], log: ['Transparency log', 'append-only,', 'digests only'], a1: 'mandate', a2: 'request + ATL header', a3: 'decision + receipt', a4: 'attestation', a5: 'attestation', a6: 'digest' },
    chain: { boxes: [['Mandate', 'signed by the principal', 'd0 = H(mandate)'], ['Request 1', 'signed by the agent', 'provenance = d0'], ['Receipt 1', 'signed by the relying party', 'd1 = H(request 1, decision)'], ['Request 2', 'signed by the agent', 'provenance = d1']], log: ['Transparency log: salted digests of high-stakes events, no personal data'] },
    path: { left: [['Agent logic', 'decides what to request'], ['ATL agent library', 'adds the header, signs'], ['HTTP client', 'layer 7']], right: [['Application handler', 'performs the action'], ['ATL verifier', 'verifies, decides, issues the receipt'], ['Web server', 'layer 7']], bottom: ['Layers 6 to 1: TLS, TCP or QUIC, IP, link, physical. Unchanged, and unaware of ATL'], sides: ['agent side', 'relying-party side'] },
    seq: { actors: ['Principal', 'Agent', 'Relying party', 'Transparency log'], m: ['1  Delegation: signed mandate', '2  Request + ATL header', '4  Decision + signed receipt', '5  Digest appended'], verify: ['3  Verification', 'signatures, revocation,', 'mandate, intent, level'] },
  },
  html: `
<section class="cover">
  <div class="band"><div><b>ATL-0001</b><br>Draft 0.2</div><div>December 2026<br>English version</div></div>
  <div class="kind">Open specification proposal</div>
  <h1>Layer 8 — Agent Trust Layer (ATL)</h1>
  <div class="sub">Specification for verifiable identity, delegated authority, declared intent and provenance of the actions of artificial intelligence agents</div>
  <div style="margin-top:9mm;font-size:11pt;line-height:1.5"><b>Guillaume Emmanuel KALDJOB</b><br>Author and editor · Cognita GRC, Inc.</div>
  <div class="one">Every action taken by an AI agent on a network should be able to answer four questions, verifiably and with respect for privacy: who is acting, on whose behalf, with what right, and for what purpose.</div>
  <div class="status"><b>Status of this document</b>This is a discussion draft. It is a proposal, not an existing standard: it has not been submitted to, reviewed by, or approved by any standards development organization. The building blocks it relies on exist and are cited; their assembly into a “layer 8” is the proposal. Comments are invited on every clause.</div>
  <div class="meta"><span>Published by Cognita GRC, Inc. · Supersedes version 0.1</span><span>Also available in French (ATL-0001/D0.2 FR)</span></div>
</section>

<section class="fm">
  <div class="blk"><h4>Abstract</h4>
  <p>The Internet protocol suite and the OSI reference model carry data between machines; they do not distinguish a person from a script or from an autonomous artificial intelligence (AI) agent, and they offer no means of verifying that an automated action was authorized by an accountable party. This document specifies the Agent Trust Layer (ATL), a trust function positioned above the application layer. ATL attaches to each agent request a signed trust header carrying an agent identity, a delegated mandate, a declared intent and a link to a provenance chain. It defines five trust levels (L0 to L4), a verification procedure, privacy and security requirements, and conformance classes for agents, operators, relying parties, trust anchors and transparency logs. ATL is designed to be open, royalty-free, free of any single root of authority, backward compatible, incrementally deployable and privacy-preserving by default.</p></div>
  <div class="blk kw"><h4>Keywords</h4>
  <p>agent identity; AI agent; accountability; delegated authority; intent declaration; layer 8; mandate; privacy; provenance; selective disclosure; transparency log; trust level</p></div>
  <div class="notice"><h4>Notice</h4>
  <p>This draft is published for discussion. It may change substantially or be withdrawn. Conformance claims against a draft are meaningful only when they cite its exact designation (ATL-0001/D0.2).</p>
  <p>The text and figures of this specification are licensed under the Creative Commons Attribution 4.0 International licence (CC BY 4.0). The specification is intended to be implementable without patent licence or royalty (see 4.4, principle P1); the patent commitment that gives effect to this intention is in preparation and is not yet in force.</p>
  <p style="margin:0">Statements about the capabilities of cited third-party specifications are informative. In case of discrepancy, the cited specification prevails.</p></div>
</section>

{{TOC}}

<h2 class="front">Foreword</h2>
<p>Version 0.1 of this document presented the Agent Trust Layer as a concept. This version 0.2 restates it in the form customary for technical standards so that it can be reviewed, implemented experimentally and criticised clause by clause. The drafting follows the structure and verbal forms of the ISO/IEC Directives, Part 2, and the presentation conventions of the IEEE SA Standards Style Manual [B23], without claiming the status of a document of either organization.</p>
<p>The principal changes from version 0.1 are the following:</p>
<ul>
<li>separation of normative provisions (Clauses 5 to 11) from informative material (Introduction, Clause 12, Annexes);</li>
<li>addition of scope, normative references, terms and definitions, and conformance classes;</li>
<li>a concrete binding of the header to HTTP Structured Fields and HTTP Message Signatures, with an example;</li>
<li>a stepwise verification procedure, a decision model and signed receipts;</li>
<li>correction of the trust-level table and of the header table, whose columns were misaligned in version 0.1;</li>
<li>a more cautious statement of what a declared intent can and cannot prevent (see 5.4 and 10.2).</li>
</ul>
<p>Annex E gives the detailed correspondence between the two versions.</p>

<h2 class="front">Introduction</h2>
<p>A request sent today by an AI agent is technically indistinguishable from a request sent by a person or by a malicious robot. Current defences rely on indirect signals (network address, challenge puzzles, behavioural analysis) that agents circumvent with increasing ease. Answering an AI with a stronger AI creates an arms race without end. Attacks conducted by agents (fraud, large-scale phishing, prompt injection, automated vulnerability discovery) exploit this gap.</p>
<p>Four things are missing:</p>
<ul>
<li><b>identity</b>: it is not possible to know which agent is acting, nor who deployed it;</li>
<li><b>authority</b>: it is not possible to verify that a person actually authorized the action, nor within what limits;</li>
<li><b>intent</b>: there is no standard declaration of what the agent is trying to do;</li>
<li><b>accountability</b>: in the event of abuse, there is no reliable chain leading back to a responsible party.</li>
</ul>
<p>ATL addresses these four gaps with a single signed header that existing application protocols can carry unchanged. A service can then accept, limit or refuse an action according to a clear trust level. The web remains open for reading; money, accounts and mass distribution require more.</p>
<p>A standard is adopted worldwide only if it threatens no one and benefits everyone. The design therefore gives priority to properties that make adoption rational for each participant taken alone: usefulness from the first adopter, no central authority, and disclosure limited to what each action needs. The durable answer to agent-driven attacks is not one AI stronger than another, but a network in which each automated action carries a verifiable identity, mandate and intent, without sacrificing privacy.</p>

<h2 class="pb"><span class="num">1</span> Scope</h2>
<h3><span class="num">1.1</span> Scope</h3>
<p>This document specifies a trust function, the Agent Trust Layer (ATL), for requests issued by AI agents to network services. It specifies:</p>
<ol class="alpha">
<li>the information model of the five ATL components: agent identity, delegated mandate, intent declaration, provenance chain, and reputation and abuse cost;</li>
<li>the ATL header and its binding to HTTP;</li>
<li>five trust levels and the proofs required for each;</li>
<li>the verification procedure applied by a relying party, and the receipt it returns;</li>
<li>privacy and security requirements;</li>
<li>conformance classes.</li>
</ol>
<h3><span class="num">1.2</span> Purpose</h3>
<p>The purpose of this document is to allow a relying party to decide, for each agent request, whether to accept, limit or refuse it on the basis of verifiable evidence rather than indirect signals, and to allow an accountable party to be identified through due legal process when an action causes harm.</p>
<h3><span class="num">1.3</span> Exclusions</h3>
<p>This document does not specify: the internal behaviour, safety or alignment of AI models; the identification of natural persons as such; content moderation; the legal regime of liability; or any modification of layers 1 to 7. It does not require ATL for access to public information.</p>
<h3><span class="num">1.4</span> Word usage</h3>
<p>In this document, <i>shall</i> indicates a requirement; <i>should</i> indicates a recommendation; <i>may</i> indicates a permission; <i>can</i> indicates a possibility or capability. Notes and examples are informative. Annexes are informative unless stated otherwise.</p>

<h2><span class="num">2</span> Normative references</h2>
<p>The following documents are referred to in the text in such a way that some or all of their content constitutes requirements of this document. For dated references, only the edition cited applies.</p>
<div class="refs">
<p>IETF RFC 8032, <i>Edwards-Curve Digital Signature Algorithm (EdDSA)</i>, January 2017.</p>
<p>IETF RFC 9110, <i>HTTP Semantics</i>, June 2022.</p>
<p>IETF RFC 9421, <i>HTTP Message Signatures</i>, February 2024.</p>
<p>IETF RFC 9530, <i>Digest Fields</i>, February 2024.</p>
<p>IETF RFC 9651, <i>Structured Field Values for HTTP</i>, September 2024.</p>
<p>NIST FIPS 180-4, <i>Secure Hash Standard (SHS)</i>, August 2015.</p>
<p>W3C Recommendation, <i>Decentralized Identifiers (DIDs) v1.0</i>, 19 July 2022.</p>
<p>W3C Recommendation, <i>Verifiable Credentials Data Model v2.0</i>, 15 May 2025.</p>
</div>

<h2><span class="num">3</span> Terms, definitions and abbreviated terms</h2>
<h3><span class="num">3.1</span> Terms and definitions</h3>
<p>For the purposes of this document, the following terms and definitions apply. General terminology of artificial intelligence is given in [B14].</p>
<div class="term"><div class="tn">3.1.1</div><div class="tt">agent</div><p>software system, driven by one or more AI models, that issues requests to network services with a degree of autonomy on behalf of a principal (3.1.9)</p></div>
<div class="term"><div class="tn">3.1.2</div><div class="tt">agent identity document</div><p>signed document that binds a decentralized identifier and a public key to the type, model family, version and operator (3.1.8) of an agent (3.1.1)</p></div>
<div class="term"><div class="tn">3.1.3</div><div class="tt">attestation</div><p>verifiable credential in which an issuer asserts a property of a subject</p></div>
<div class="term"><div class="tn">3.1.4</div><div class="tt">derived mandate</div><p>mandate (3.1.7) issued by an agent to a sub-agent, each of whose terms is equal to or narrower than the corresponding term of the mandate from which it derives</p></div>
<div class="term"><div class="tn">3.1.5</div><div class="tt">effective trust level</div><p>highest trust level (3.1.15) whose required proofs a relying party (3.1.12) has verified for a given request, not exceeding the level claimed in the request</p></div>
<div class="term"><div class="tn">3.1.6</div><div class="tt">intent</div><p>structured declaration, drawn from a registered vocabulary, of what a request is meant to accomplish</p></div>
<div class="term"><div class="tn">3.1.7</div><div class="tt">mandate</div><p>signed delegation by which a principal (3.1.9) authorizes an agent (3.1.1) to act within stated limits of scope, amount, duration and audience</p></div>
<div class="term"><div class="tn">3.1.8</div><div class="tt">operator</div><p>person or organization that deploys an agent (3.1.1) and answers for its operation</p></div>
<div class="term"><div class="tn">3.1.9</div><div class="tt">principal</div><p>natural person or organization on whose behalf an agent (3.1.1) acts and who signs the mandate (3.1.7)</p></div>
<div class="term"><div class="tn">3.1.10</div><div class="tt">provenance chain</div><p>sequence of signed records in which each record contains the digest of the preceding one, from the mandate (3.1.7) to the final action</p></div>
<div class="term"><div class="tn">3.1.11</div><div class="tt">receipt</div><p>record signed by a relying party (3.1.12) stating the decision taken on a request and the effective trust level (3.1.5)</p></div>
<div class="term"><div class="tn">3.1.12</div><div class="tt">relying party</div><p>service that receives an agent request, verifies its ATL header and decides on the action requested</p></div>
<div class="term"><div class="tn">3.1.13</div><div class="tt">sensitive action</div><p>action for which the policy of the relying party (3.1.12) requires trust level L2 or above</p></div>
<div class="term"><div class="tn">3.1.14</div><div class="tt">transparency log</div><p>public, append-only, cryptographically verifiable record of digests</p></div>
<div class="term"><div class="tn">3.1.15</div><div class="tt">trust level</div><p>one of five ordered classes, L0 to L4, defined by the set of proofs that accompany a request</p></div>
<div class="term"><div class="tn">3.1.16</div><div class="tt">trust anchor</div><p>independent entity whose attestations (3.1.3) about operators a relying party (3.1.12) chooses to accept</p></div>

<h3><span class="num">3.2</span> Abbreviated terms</h3>
<table class="abbr">
<tr><td>AI</td><td>artificial intelligence</td></tr>
<tr><td>AID</td><td>agent identity document</td></tr>
<tr><td>ATL</td><td>Agent Trust Layer</td></tr>
<tr><td>DID</td><td>decentralized identifier</td></tr>
<tr><td>HTTP</td><td>Hypertext Transfer Protocol</td></tr>
<tr><td>MCP</td><td>Model Context Protocol</td></tr>
<tr><td>OSI</td><td>Open Systems Interconnection</td></tr>
<tr><td>VC</td><td>verifiable credential</td></tr>
</table>

<h2 class="pb"><span class="num">4</span> Reference model and design principles</h2>
<h3><span class="num">4.1</span> Position in the layered model</h3>
<p>ATL is described as a “layer 8” by reference to the seven-layer OSI model [B1]. The expression is a figure of speech: ATL is not an amendment to that model. It is a function carried by application-layer messages, which leaves layers 1 to 7 unchanged (see Figure 1).</p>
<figure>{{FIG:stack}}<figcaption>Figure 1 — ATL is added above the existing stack and modifies none of its layers</figcaption></figure>

<h3><span class="num">4.2</span> Roles</h3>
<p>ATL distinguishes six roles (see Figure 2). The principal delegates. The agent acts and signs. The operator deploys the agent and answers for it. The relying party verifies and decides. Trust anchors attest operators. Transparency logs make high-stakes events auditable. A single organization may hold several roles, except that a trust anchor shall not attest itself as an operator.</p>
<figure>{{FIG:roles}}<figcaption>Figure 2 — Roles and exchanges</figcaption></figure>

<h3><span class="num">4.3</span> Independence of components</h3>
<p>The five components specified in Clause 5 are independent. Each may be adopted separately, and each trust level requires only the components listed for it in Clause 7. This property is what allows incremental deployment.</p>

<h3><span class="num">4.4</span> Design principles</h3>
<p>The provisions of this document derive from the eight principles in Table 1. A proposed change to this document that contradicts one of them should be rejected.</p>
<div class="cap">Table 1 — Design principles</div>
<table class="t">
<tr><th style="width:8%">No.</th><th style="width:24%">Principle</th><th>Meaning</th></tr>
<tr><td class="c">P1</td><td>Open and free</td><td>Public specification, without patent encumbrance or royalty; reference implementations published as free software.</td></tr>
<tr><td class="c">P2</td><td>No single authority</td><td>No root controlled by one country or one company. Several independent trust anchors, on the model of certificate transparency logs [B6].</td></tr>
<tr><td class="c">P3</td><td>Neutral</td><td>Works with every AI model, every provider and every country.</td></tr>
<tr><td class="c">P4</td><td>Privacy by default</td><td>Minimal disclosure: an attribute is proved (“mandated by a verified person”) without the identity being revealed.</td></tr>
<tr><td class="c">P5</td><td>Backward compatible</td><td>A service that ignores ATL continues to operate. No modification of layers 1 to 7.</td></tr>
<tr><td class="c">P6</td><td>Incremental adoption</td><td>Useful from the first participant: a single site can require ATL for its own sensitive actions.</td></tr>
<tr><td class="c">P7</td><td>Simple to implement</td><td>Built on existing, proven building blocks; integrable in a few lines through libraries. No new cryptography.</td></tr>
<tr><td class="c">P8</td><td>Multi-stakeholder governance</td><td>Evolution entrusted to a neutral body bringing together industry, states, civil society and researchers (see Clause 12).</td></tr>
</table>

<h2><span class="num">5</span> Architecture</h2>
<h3><span class="num">5.1</span> General</h3>
<p>ATL comprises five components: the agent identity document (5.2), the delegated mandate (5.3), the intent declaration (5.4), the provenance chain (5.5), and reputation and abuse cost (5.6). The first four are conveyed or referenced by the ATL header (Clause 6). The fifth is optional.</p>

<h3><span class="num">5.2</span> Agent identity document (AID)</h3>
<p>Each agent shall have an AID. The AID shall contain:</p>
<ol class="alpha">
<li>an identifier conforming to W3C DIDs v1.0, stable for the life of the agent deployment;</li>
<li>at least one public verification key;</li>
<li>the agent type, the model family and the version;</li>
<li>the identifier of the operator.</li>
</ol>
<p>The operator shall issue an attestation, conforming to the W3C Verifiable Credentials Data Model v2.0, binding the AID to itself. The provider of the model may issue an additional attestation. The operator attestation shall itself be verifiable up to at least one trust anchor.</p>
<p>The operator shall publish the revocation status of each AID it has attested in a publicly accessible registry, and shall publish a revocation without undue delay once a key compromise or an abuse is known to it. A relying party shall be able to obtain the revocation status without identifying itself.</p>
<p>The private key corresponding to an AID should be held in a hardware-protected key store and should have a limited validity period.</p>
<p class="note"><b>NOTE</b> — Locally executed open-weight models make the attestation of the model itself difficult. For this reason the trust levels of Clause 7 rest on the operator and the principal, never on the model attestation alone.</p>

<h3><span class="num">5.3</span> Delegated mandate</h3>
<p>A mandate is a digital power of attorney signed by the principal, or by a device or service acting under the principal’s sole control. A mandate shall state:</p>
<ol class="alpha">
<li>the AID of the agent to which it is granted;</li>
<li>the scope, as a list of permitted intents (see 5.4);</li>
<li>the limits applicable to each intent, including where relevant a maximum amount and its currency;</li>
<li>the audience, as the list of relying parties, or classes of relying parties, with which it may be used;</li>
<li>a validity period with a start and an end;</li>
<li>the maximum depth of sub-delegation. When this term is absent, the depth is zero.</li>
</ol>
<p>The principle of least privilege [B17] applies: whatever a mandate does not authorize is forbidden. A relying party shall refuse an action that falls outside any term of the mandate presented.</p>
<p>An agent may issue a derived mandate to a sub-agent only if the remaining depth of sub-delegation is greater than zero. Every term of a derived mandate shall be equal to or narrower than the corresponding term of its parent, and its depth shall be strictly smaller. A relying party shall verify the complete chain of derivation up to the mandate signed by the principal.</p>
<p class="note"><b>EXAMPLE</b> — “May book a flight of up to USD 800 with these three airlines; valid for 48 hours.”</p>
<p class="note"><b>NOTE</b> — The model is that of scope-restricted OAuth 2.0 access tokens [B2], token exchange [B3], rich authorization requests [B4] and attenuable bearer credentials [B19]. The concrete token profile is an open issue (see Annex D).</p>

<h3><span class="num">5.4</span> Intent declaration</h3>
<p>Each request for a sensitive action shall carry an intent. An intent consists of a verb taken from the ATL intent registry (see Annex B) and optional parameters qualifying its object.</p>
<p>The relying party shall verify the following three-way consistency and shall refuse the request if any of the conditions fails:</p>
<ol class="alpha">
<li>the declared intent is within the scope of the mandate;</li>
<li>the action actually requested, as the relying party itself classifies it, corresponds to the declared intent;</li>
<li>the parameters of the action are within the limits of the mandate.</li>
</ol>
<p class="note"><b>EXAMPLE</b> — A request declaring the intent <code>read</code> whose effect would be a transfer of funds is refused automatically.</p>
<p class="note"><b>NOTE</b> — The intent is signed by the agent; the mandate is signed by the principal. An agent subverted by prompt injection can therefore still sign a false intent, but it cannot leave the mandate: the binding limit is the one the principal signed. Intent declaration narrows what a subverted agent can obtain and makes the discrepancy detectable; it does not make subversion impossible (see 10.2).</p>

<h3><span class="num">5.5</span> Provenance chain</h3>
<p>Each record produced under ATL (mandate, request, receipt) shall be signed by the party that produces it. Each request should carry the digest of the preceding record of the same chain, so that the sequence from the mandate to the final action can be reconstructed (see Figure 3). Digests shall be computed with SHA-256 as specified in FIPS 180-4.</p>
<figure>{{FIG:chain}}<figcaption>Figure 3 — Provenance chain and transparency log</figcaption></figure>
<p>For actions at trust level L3 or L4, the relying party shall submit the digest of the receipt to at least one transparency log. A transparency log shall be append-only, shall be publicly consultable by auditors, and shall provide proofs of inclusion and of consistency.</p>
<p>A transparency log shall contain digests only. It shall not contain personal data. Digests of records containing personal data or low-entropy values shall be salted with a secret value of at least 128 bits held by the parties to the transaction, so that the log cannot be used to test guesses about its content.</p>
<p>The provenance chain allows the accountable party to be traced on the basis of a lawful request and under the conditions of Clause 9.</p>

<h3><span class="num">5.6</span> Reputation and abuse cost</h3>
<p>This component is optional. Its purpose is to make large-scale attacks unprofitable.</p>
<p>A relying party may take into account a portable reputation attached to the operator, and may require a guarantee (a deposit, a light proof of work [B21] or a micro-fee) for actions performed at scale. Where it does so:</p>
<ol class="alpha">
<li>ordinary use shall remain free of charge; any cost shall apply only above a volume threshold that the relying party publishes;</li>
<li>reputation shall be attached to the operator and not to the individual AID, so that an operator cannot start afresh indefinitely by creating new agents;</li>
<li>reputation shall not be attached to the principal, and shall not allow a principal’s activity to be correlated across relying parties.</li>
</ol>

<h2 class="pb"><span class="num">6</span> ATL header</h2>
<h3><span class="num">6.1</span> General</h3>
<p>ATL information travels in a signed header added to application-layer requests. This clause specifies the HTTP binding. In HTTP, the header is the field <code>Agent-Trust</code>, whose value shall be a Dictionary as defined in RFC 9651. A request without this field is at trust level L0.</p>

<h3><span class="num">6.2</span> Members</h3>
<p>The members of the dictionary are specified in Table 2. A sender shall not include a member twice. A relying party shall ignore members it does not recognize, unless the version of the specification states otherwise.</p>
<div class="cap">Table 2 — Members of the ATL header</div>
<table class="t">
<tr><th style="width:17%">Member</th><th style="width:15%">Type (RFC 9651)</th><th>Content</th><th style="width:19%">Presence</th></tr>
<tr><td><code>atl-version</code></td><td>String</td><td>Version of this specification (for this draft, “0.2”).</td><td>Required</td></tr>
<tr><td><code>agent-id</code></td><td>String</td><td>Decentralized identifier of the agent (AID).</td><td>Required</td></tr>
<tr><td><code>operator</code></td><td>Byte Sequence</td><td>Attestation of the responsible operator, or a reference to it.</td><td>Required</td></tr>
<tr><td><code>principal</code></td><td>Byte Sequence</td><td>Proof concerning the principal: at L2, an anonymous proof that the principal is a verified person or organization; at L3 and L4, a proof that the identity is recoverable under 9.4.</td><td>Required at L2 and above</td></tr>
<tr><td><code>mandate</code></td><td>Byte Sequence</td><td>Signed mandate token: scope, limits, audience, expiry (see 5.3), with its chain of derivation where applicable.</td><td>Required at L2 and above</td></tr>
<tr><td><code>intent</code></td><td>Token, with parameters</td><td>Structured intent taken from the registry (see 5.4 and Annex B).</td><td>Required at L2 and above; recommended at L1</td></tr>
<tr><td><code>provenance</code></td><td>Byte Sequence</td><td>Digest of the preceding record in the chain (see 5.5).</td><td>Recommended</td></tr>
<tr><td><code>trust-level</code></td><td>Integer</td><td>Level claimed, from 1 to 4.</td><td>Required</td></tr>
</table>
<p class="note"><b>NOTE</b> — Version 0.1 listed a nonce, a timestamp and a signature as fields of the header. They are carried by the parameters and fields of RFC 9421 (see 6.3 and 6.4), which avoids defining them twice.</p>

<h3><span class="num">6.3</span> Signature</h3>
<p>The request shall be signed in accordance with RFC 9421 with the private key corresponding to the AID. No new cryptographic mechanism is defined by this document. The signature shall cover at least the following components:</p>
<ol class="alpha">
<li><code>@method</code> and <code>@target-uri</code>;</li>
<li>the <code>agent-trust</code> field;</li>
<li>the <code>content-digest</code> field, as specified in RFC 9530, when the request has content.</li>
</ol>
<p>The signature parameters shall include <code>created</code>, <code>expires</code>, <code>nonce</code>, <code>keyid</code> and the <code>tag</code> parameter with the value “atl”. The <code>keyid</code> shall identify a verification method of the AID. Implementations shall support the Ed25519 algorithm specified in RFC 8032 and may support other algorithms registered for RFC 9421.</p>

<h3><span class="num">6.4</span> Freshness and protection against replay</h3>
<p>The interval between <code>created</code> and <code>expires</code> shall not exceed 300 s. A relying party shall refuse a request whose signature has expired or whose creation time lies in the future beyond a tolerance, which should not exceed 60 s. A relying party shall refuse a request whose nonce it has already accepted for the same <code>keyid</code> within the validity interval.</p>

<h3><span class="num">6.5</span> Example</h3>
<p>The following example is illustrative. Byte sequences are abbreviated; line breaks within field values are for display only.</p>
<pre>POST /reservations HTTP/1.1
Host: hotel.example
Content-Type: application/json
Content-Digest: sha-256=:…:
Agent-Trust: atl-version="0.2", agent-id="did:example:agent-7f3a",
    operator=:…:, principal=:…:, mandate=:…:,
    intent=book;object=lodging, provenance=:…:, trust-level=2
Signature-Input: atl=("@method" "@target-uri" "content-digest" "agent-trust");
    created=1796115600;expires=1796115660;nonce="k7Q2m9xT4LpA";
    keyid="did:example:agent-7f3a#key-1";alg="ed25519";tag="atl"
Signature: atl=:…:</pre>

<h3><span class="num">6.6</span> Other bindings</h3>
<p>The same information model may be bound to other application protocols, such as MCP [B20], electronic mail and message-oriented interfaces. A binding shall preserve the members of Table 2, shall sign the equivalent of the components listed in 6.3, and shall provide the freshness guarantees of 6.4. Such bindings are outside the scope of this draft.</p>

<h2 class="pb"><span class="num">7</span> Trust levels</h2>
<h3><span class="num">7.1</span> Definition</h3>
<p>The five trust levels are defined in Table 3. Each level includes the proofs of the level below it.</p>
<div class="cap">Table 3 — Trust levels</div>
<table class="t">
<tr><th style="width:20%">Level</th><th style="width:40%">What is proved</th><th>Typical use (informative)</th></tr>
<tr><td><b>L0</b> — Anonymous</td><td>Nothing. This is today’s traffic.</td><td>Public reading, limited in volume.</td></tr>
<tr><td><b>L1</b> — Identified agent</td><td>The identity of the agent and of its operator.</td><td>Search, comparison, intensive browsing.</td></tr>
<tr><td><b>L2</b> — Mandated</td><td>L1, and a mandate from a verified person or organization, who may remain anonymous.</td><td>Bookings, forms, messages.</td></tr>
<tr><td><b>L3</b> — Accountable</td><td>L2, and a principal who is identifiable on lawful request (see 9.4).</td><td>Payments, account changes.</td></tr>
<tr><td><b>L4</b> — Certified</td><td>L3, and an independent audit of the agent and of the operator.</td><td>Health, finance, critical infrastructure, government.</td></tr>
</table>

<h3><span class="num">7.2</span> Policy of the relying party</h3>
<p>Each relying party decides the minimum level it requires for each type of action. A relying party conforming to this document:</p>
<ol class="alpha">
<li>shall publish, in machine-readable form, the minimum level required for each class of action it offers to agents;</li>
<li>shall not require ATL for access to information it makes available to the public without authentication;</li>
<li>shall not require a level higher than the one its published policy states for the action.</li>
</ol>

<h3><span class="num">7.3</span> Claimed and effective level</h3>
<p>The <code>trust-level</code> member is a claim. The relying party shall compute the effective trust level from the proofs it has verified, and shall base its decision on the effective level only. A relying party shall treat a request whose header is absent as L0, and shall refuse a request whose header is present but malformed or whose signature does not verify; it shall not downgrade such a request to L0.</p>
<p>At L3 and above, the relying party should require that the operator attestation be verifiable up to at least two trust anchors that are independent of each other.</p>

<h2><span class="num">8</span> Verification procedure</h2>
<h3><span class="num">8.1</span> Steps</h3>
<p>A relying party that receives a request carrying the <code>Agent-Trust</code> field shall perform the following verifications. The order may differ provided that the outcome is the same; inexpensive checks should precede signature verification.</p>
<ol>
<li><b>Syntax and version.</b> The field parses as specified in 6.1 and 6.2, and the version is supported.</li>
<li><b>Freshness.</b> The conditions of 6.4 are met.</li>
<li><b>Agent signature.</b> The AID is resolved, and the signature verifies over the components listed in 6.3.</li>
<li><b>Operator.</b> The operator attestation verifies up to at least one trust anchor accepted by the relying party.</li>
<li><b>Revocation.</b> Neither the AID nor the operator attestation is revoked.</li>
<li><b>Mandate</b> (L2 and above). The mandate signature verifies; the mandate names this agent; the current time is within its validity period; this relying party is within its audience; any chain of derivation satisfies 5.3.</li>
<li><b>Principal</b> (L2 and above). The proof required for the level is valid (see Table 2).</li>
<li><b>Intent</b> (L2 and above). The three conditions of 5.4 are met.</li>
<li><b>Level.</b> The effective trust level is computed and compared with the minimum level required by the policy for the action.</li>
</ol>

<h3><span class="num">8.2</span> Decision</h3>
<p>The relying party shall take one of the decisions in Table 4.</p>
<div class="cap">Table 4 — Decisions</div>
<table class="t">
<tr><th style="width:20%">Decision</th><th>Condition</th><th style="width:36%">Effect</th></tr>
<tr><td>Accept</td><td>All verifications succeed and the effective level meets the policy.</td><td>The action is performed.</td></tr>
<tr><td>Accept with limits</td><td>As above, and the policy applies volume or rate limits to the level.</td><td>The action is performed within the limits.</td></tr>
<tr><td>Confirm</td><td>The verifications succeed, but the policy requires confirmation by the principal for this action.</td><td>The action is suspended until a human confirmation is obtained through a channel the agent does not control.</td></tr>
<tr><td>Refuse</td><td>A verification fails, or the effective level is below the minimum.</td><td>The action is not performed.</td></tr>
</table>
<p>When it refuses a request because the effective level is insufficient, the relying party should indicate the minimum level required in the response field <code>Agent-Trust-Required</code>. It should not disclose which verification failed when doing so would help an attacker.</p>

<h3><span class="num">8.3</span> Receipt</h3>
<p>For every request at L2 or above, the relying party shall return a receipt in the response field <code>Agent-Trust-Receipt</code>. The receipt shall be signed by the relying party and shall contain the digest of the signed request, the decision, the effective trust level and the time of the decision. The receipt becomes the next record of the provenance chain (see 5.5).</p>

<h2 class="pb"><span class="num">9</span> Privacy considerations</h2>
<h3><span class="num">9.1</span> General</h3>
<p>A badly designed identity layer would become an instrument of worldwide surveillance. This is the principal risk of rejection of any such proposal, and the requirements of this clause are normative for that reason. Guidance on the analysis of privacy in protocols is given in [B10] and [B12].</p>
<h3><span class="num">9.2</span> Selective disclosure</h3>
<p>The proof carried in the <code>principal</code> member at L2 shall establish the required attribute without revealing the identity of the principal. Implementations should use zero-knowledge proofs [B22] or equivalent selective-disclosure credentials.</p>
<p class="note"><b>EXAMPLE</b> — “I am a verified adult person” is proved without name or country being revealed.</p>
<h3><span class="num">9.3</span> Pairwise pseudonyms</h3>
<p>Any identifier relating to the principal that is disclosed to a relying party shall be specific to that relying party, so that two relying parties cannot correlate the same principal by comparing identifiers. The same requirement applies to proofs: two presentations by the same principal to different relying parties shall not be linkable by those parties.</p>
<h3><span class="num">9.4</span> Controlled lifting of anonymity</h3>
<p>At L3 and L4, it shall be possible to recover the identity of the principal, and only:</p>
<ol class="alpha">
<li>on the basis of a legal procedure applicable to the relying party or to the operator; and</li>
<li>with the cooperation of several independent parties, by means of a threshold cryptographic scheme [B18] in which no single party, including the operator and any trust anchor, is able to recover the identity alone.</li>
</ol>
<p>Each lifting of anonymity shall itself be recorded, as a digest, in a transparency log.</p>
<h3><span class="num">9.5</span> No general obligation</h3>
<p>ATL shall never be required for reading the public web (see 7.2 b)). A relying party shall retain ATL records no longer than its stated purposes require, and shall not use the content of ATL headers for purposes other than the trust decision, the prevention of abuse and the resolution of disputes.</p>

<h2><span class="num">10</span> Security considerations</h2>
<h3><span class="num">10.1</span> Threats and countermeasures</h3>
<p>Table 5 lists the threats considered, following the guidance of [B11], and the provisions of this document that address them.</p>
<div class="cap">Table 5 — Threats and countermeasures</div>
<table class="t">
<tr><th style="width:27%">Threat</th><th>Countermeasure</th><th style="width:13%">Clause</th></tr>
<tr><td>Anonymous malicious agent</td><td>Refused as soon as an action requires more than L0; volume at L0 strictly limited.</td><td>7.2, 8.2</td></tr>
<tr><td>Theft of an agent key</td><td>Keys held in secure hardware, short validity, prompt revocation.</td><td>5.2</td></tr>
<tr><td>Prompt injection</td><td>The subverted agent remains bounded by the signed mandate; inconsistency between intent and action is refused.</td><td>5.3, 5.4</td></tr>
<tr><td>False operator identity</td><td>Cross-attestation by several independent trust anchors.</td><td>5.2, 7.3</td></tr>
<tr><td>Massive attack (millions of requests)</td><td>Abuse cost and reputation attached to the operator.</td><td>5.6</td></tr>
<tr><td>Replay of a captured request</td><td>Short signature validity, nonce, binding to method, target and content.</td><td>6.3, 6.4</td></tr>
<tr><td>Use of a mandate with another service</td><td>Audience term of the mandate verified by each relying party.</td><td>5.3, 8.1</td></tr>
<tr><td>Privilege escalation through sub-agents</td><td>Derived mandates are strictly narrower; depth is bounded; the whole chain is verified.</td><td>5.3</td></tr>
<tr><td>Downgrade by tampering with the header</td><td>A malformed or unverifiable header is refused, not treated as L0.</td><td>7.3</td></tr>
<tr><td>Collusion or compromise of an authority</td><td>No single anchor; public logs make abuse detectable.</td><td>5.5, 7.3</td></tr>
<tr><td>State or commercial surveillance</td><td>Minimal disclosure, pairwise pseudonyms, threshold lifting of anonymity.</td><td>Clause 9</td></tr>
<tr><td>Guessing the content of log entries</td><td>Salted digests only.</td><td>5.5</td></tr>
</table>

<h3><span class="num">10.2</span> Residual risks</h3>
<p>ATL does not eliminate attacks. An attacker can always remain at L0; ATL makes attacks costly and confines them to low-stakes actions. Within the limits of a valid mandate, a subverted agent can still take an action that the principal did not want; mandates should therefore be narrow and short-lived, and relying parties should use the “Confirm” decision of Table 4 for irreversible actions. A principal can be deceived into signing a mandate that is too broad; the software that presents a mandate for signature should state its terms in plain language. A transparency log can present different views to different parties unless its consistency is checked by independent monitors. Verification has a computational cost that an attacker can exploit; relying parties should apply the inexpensive checks of 8.1 first.</p>

<h2><span class="num">11</span> Conformance</h2>
<h3><span class="num">11.1</span> Conformance classes</h3>
<p>This document defines five conformance classes. An implementation conforms to a class if it satisfies all the requirements listed for that class in Table 6.</p>
<div class="cap">Table 6 — Requirements by conformance class</div>
<table class="t">
<tr><th style="width:22%">Class</th><th>Requirements</th><th style="width:22%">Clauses</th></tr>
<tr><td>Agent</td><td>Holds an AID; produces the header and the signature; includes mandate and intent for sensitive actions; issues derived mandates only by narrowing.</td><td>5.2, 5.3, 5.4, 6.2, 6.3, 6.4</td></tr>
<tr><td>Operator</td><td>Attests each AID; is itself attested by at least one trust anchor; publishes revocation status.</td><td>5.2</td></tr>
<tr><td>Relying party</td><td>Publishes its policy; performs the verification procedure; decides on the effective level; returns receipts; submits digests at L3 and L4; observes the privacy requirements.</td><td>5.5, 7.2, 7.3, Clause 8, Clause 9</td></tr>
<tr><td>Trust anchor</td><td>Attests operators according to a published procedure; does not attest itself; takes part in threshold recovery only under 9.4.</td><td>4.2, 9.4</td></tr>
<tr><td>Transparency log</td><td>Append-only; publicly consultable; inclusion and consistency proofs; digests only.</td><td>5.5</td></tr>
</table>
<h3><span class="num">11.2</span> Conformance claims</h3>
<p>A conformance claim shall state the designation of this document, the class or classes claimed and, for the agent and relying-party classes, the highest trust level supported. Until a conformity assessment scheme is established by the body described in Clause 12, claims are self-declarations.</p>

<h2><span class="num">12</span> Governance</h2>
<p>This clause is informative. It is proposed that the specification be entrusted to a neutral, not-for-profit foundation operating an open process inspired by that of the IETF: public drafts, rough consensus [B9] and running reference code.</p>
<p>Trust anchors would be distributed between continents and between types of actor (AI providers, telecommunications operators, universities, non-governmental organizations, public bodies) so that no bloc is able to control the system. The foundation would maintain the intent registry (Annex B), the list of log operators and the criteria for the independent audit required at L4.</p>

<h2 class="annex" data-toc="Annex A (informative) — Worked example"><span>Annex A</span><span>(informative)</span><span>Worked example</span></h2>
<p>This annex follows a transaction at trust level L2 (see Figure A.1).</p>
<figure>{{FIG:sequence}}<figcaption>Figure A.1 — Course of a transaction</figcaption></figure>
<ol>
<li><b>Delegation.</b> Marie authorizes her agent to book a hotel in Lyon, for up to EUR 300, for 24 hours. Her device signs the mandate. Its scope is the intent <code>book</code>, its limit EUR 300, and its depth of sub-delegation zero.</li>
<li><b>Request.</b> The agent sends the request to the hotel’s site with the ATL header: identity, operator attestation, anonymous proof that the principal is a verified person, mandate, and the intent <code>book</code>. It signs the request as specified in 6.3.</li>
<li><b>Verification.</b> The site verifies the signatures, the revocation status, the consistency of intent, mandate and action, and the level required (L2 for a booking), following 8.1.</li>
<li><b>Decision.</b> The site accepts, asks for a human confirmation, or refuses, then returns a signed receipt (see 8.2 and 8.3).</li>
<li><b>Traceability.</b> The digest of the transaction joins the provenance chain. In the event of a dispute, the chain proves who authorized what. The hotel learns that a verified person mandated the booking; it does not learn that person’s identity from ATL.</li>
</ol>

<h2 class="annex" data-toc="Annex B (informative) — Initial intent vocabulary"><span>Annex B</span><span>(informative)</span><span>Initial intent vocabulary</span></h2>
<p>Table B.1 proposes the initial content of the intent registry. Identifiers are language-independent tokens. The minimum levels shown are indicative; each relying party sets its own policy (see 7.2). The vocabulary will have to evolve without becoming complex; additions are a matter for the body described in Clause 12.</p>
<div class="cap">Table B.1 — Initial intent vocabulary</div>
<table class="t">
<tr><th style="width:22%">Identifier</th><th>Meaning</th><th style="width:22%">Indicative minimum level</th></tr>
<tr><td><code>read</code></td><td>Retrieve public information.</td><td class="c">L0</td></tr>
<tr><td><code>search</code></td><td>Query a search or catalogue function intensively.</td><td class="c">L1</td></tr>
<tr><td><code>compare</code></td><td>Collect offers or prices for comparison.</td><td class="c">L1</td></tr>
<tr><td><code>submit</code></td><td>Submit a form or an application.</td><td class="c">L2</td></tr>
<tr><td><code>book</code></td><td>Make a reservation.</td><td class="c">L2</td></tr>
<tr><td><code>contact</code></td><td>Send a message to a person or an organization.</td><td class="c">L2</td></tr>
<tr><td><code>publish</code></td><td>Publish content visible to third parties.</td><td class="c">L2</td></tr>
<tr><td><code>purchase</code></td><td>Order goods or services against payment.</td><td class="c">L3</td></tr>
<tr><td><code>pay</code></td><td>Initiate a payment or a transfer of funds.</td><td class="c">L3</td></tr>
<tr><td><code>modify-account</code></td><td>Change the settings, credentials or data of an account.</td><td class="c">L3</td></tr>
</table>

<h2 class="annex" data-toc="Annex C (informative) — Adoption roadmap"><span>Annex C</span><span>(informative)</span><span>Adoption roadmap</span></h2>
<p>Table C.1 sets out the adoption path envisaged. The horizons are objectives, not forecasts.</p>
<div class="cap">Table C.1 — Adoption phases</div>
<table class="t">
<tr><th style="width:20%">Phase</th><th style="width:16%">Horizon</th><th>Objective</th></tr>
<tr><td>1. Pilot</td><td>0 to 18 months</td><td>Version 1 of the specification, free libraries, first volunteering AI providers and payment platforms.</td></tr>
<tr><td>2. Network effect</td><td>18 to 36 months</td><td>Banks, online commerce and messaging services require L2 or L3 for sensitive actions. Browsers and agent frameworks integrate ATL by default.</td></tr>
<tr><td>3. Standard</td><td>3 to 5 years</td><td>Recognition by international standards bodies; reference in regulatory frameworks on AI.</td></tr>
<tr><td>4. Infrastructure</td><td>5 to 10 years</td><td>ATL becomes as invisible and commonplace as HTTPS is today.</td></tr>
</table>
<p>The key lever is economic. Platforms that require ATL suffer less fraud, and conforming agents obtain better access. Adoption then becomes rational for all, without an obligation imposed from above, as was the case for the transition to HTTPS.</p>

<h2 class="annex" data-toc="Annex D (informative) — Limitations and open issues"><span>Annex D</span><span>(informative)</span><span>Limitations and open issues</span></h2>
<p>The following points are unresolved in this draft. Comments on them are particularly sought.</p>
<ol class="alpha">
<li><b>L0 remains available to attackers.</b> ATL confines attacks to low-stakes actions; it does not suppress them (see 10.2).</li>
<li><b>Intent vocabulary.</b> It will have to evolve without becoming too complex. The granularity of parameters is not settled.</li>
<li><b>Accountability and anonymity.</b> The balance between the two will remain a political debate and not only a technical one. The composition and threshold of the parties in 9.4 are not specified.</li>
<li><b>Locally executed models.</b> Open-weight models run locally complicate model attestation; ATL therefore relies on the operator and the principal rather than on the model.</li>
<li><b>Divergent visions of the Internet.</b> Adoption by countries with divergent visions is not guaranteed; hence the choice of multiple anchors and of usefulness from the first adopter.</li>
<li><b>Mandate token profile.</b> The concrete format of the mandate and of its derivation chain is not specified. Candidates include signed tokens with rich authorization details [B4] and attenuable credentials [B19].</li>
<li><b>Proof suite for the principal.</b> The selective-disclosure scheme of 9.2 and the method of verifying a person without creating a central register are not specified.</li>
<li><b>Equity of abuse cost.</b> Deposits and proof of work weigh unequally on participants with fewer resources; thresholds and exemptions need study.</li>
<li><b>Algorithm agility.</b> Migration to post-quantum signature algorithms is not addressed.</li>
<li><b>Relationship with related work.</b> Alignment is needed with work on remote attestation [B7], anonymous tokens [B8], proof of possession [B5] and the management of AI systems [B13], [B15], [B16].</li>
</ol>

<h2 class="annex" data-toc="Annex E (informative) — Correspondence with version 0.1"><span>Annex E</span><span>(informative)</span><span>Correspondence with version 0.1</span></h2>
<div class="cap">Table E.1 — Correspondence of sections</div>
<table class="t">
<tr><th style="width:36%">Version 0.1</th><th style="width:22%">This version</th><th>Nature of the change</th></tr>
<tr><td>1 Summary</td><td>Abstract, Introduction</td><td>Rewritten.</td></tr>
<tr><td>2 The problem to solve</td><td>Introduction</td><td>Unchanged in substance.</td></tr>
<tr><td>3 Principles of universal acceptance</td><td>4.4</td><td>Numbered P1 to P8.</td></tr>
<tr><td>4 Architecture: the five components</td><td>Clause 5</td><td>Restated as requirements; mandate terms, derivation rules and salted digests added.</td></tr>
<tr><td>5 The ATL header</td><td>Clause 6</td><td>HTTP binding specified; nonce, timestamp and signature moved to RFC 9421 parameters.</td></tr>
<tr><td>6 Trust levels</td><td>Clause 7</td><td>Table corrected; claimed and effective levels distinguished.</td></tr>
<tr><td>7 Course of a transaction</td><td>Clause 8, Annex A</td><td>Procedure made normative; example kept as an annex.</td></tr>
<tr><td>8 Privacy and freedoms</td><td>Clause 9</td><td>Restated as requirements.</td></tr>
<tr><td>9 Threats and responses</td><td>Clause 10</td><td>Five threats and a clause on residual risks added.</td></tr>
<tr><td>10 Governance</td><td>Clause 12</td><td>Unchanged in substance.</td></tr>
<tr><td>11 Adoption roadmap</td><td>Annex C</td><td>Unchanged in substance.</td></tr>
<tr><td>12 Limits and open questions</td><td>10.2, Annex D</td><td>Five open issues added.</td></tr>
<tr><td>—</td><td>Clauses 1, 2, 3, 11; Annexes B and F</td><td>New.</td></tr>
</table>

<h2 class="annex" data-toc="Annex F (informative) — Integration with the network stack"><span>Annex F</span><span>(informative)</span><span>Integration with the network stack</span></h2>
<h4>F.1 General</h4>
<p>ATL does not add a protocol layer in the sense of the OSI reference model [B1]. An implementation of ATL neither implements nor modifies layers 1 to 7. ATL information is carried by fields of application-layer messages. The expression “layer 8” indicates where the function sits logically: above the application protocol, and below the logic of the application itself. Table F.1 states, for each layer, its role in an ATL exchange.</p>
<div class="cap">Table F.1 — Role of each layer in an ATL exchange</div>
<table class="t">
<tr><th style="width:23%">Layer</th><th>Role in an ATL exchange</th><th style="width:24%">Changed by ATL</th></tr>
<tr><td>8 — Agent trust</td><td>On the agent side, builds the header and signs the request. On the relying-party side, verifies, decides and issues the receipt.</td><td>Defined by this document</td></tr>
<tr><td>7 — Application</td><td>Carries the fields <code>Agent-Trust</code>, <code>Signature-Input</code>, <code>Signature</code> and <code>Content-Digest</code> in the request, and <code>Agent-Trust-Required</code> and <code>Agent-Trust-Receipt</code> in the response.</td><td>Fields added; the protocol itself is unchanged</td></tr>
<tr><td>6 and 5 — Presentation, session</td><td>Encoding and encryption of the exchange, for example by TLS.</td><td>No</td></tr>
<tr><td>4 — Transport</td><td>Delivery of the message, for example by TCP or QUIC.</td><td>No</td></tr>
<tr><td>3 to 1 — Network, data link, physical</td><td>Routing and transmission.</td><td>No</td></tr>
</table>
<h4>F.2 Integration points</h4>
<p>There are two integration points (see Figure F.1). On the agent side, the ATL function is the last step before the HTTP client sends the request: it receives the request that the agent intends to make and returns it with the fields of Clause 6 added. On the relying-party side, the ATL function runs after the web server has parsed the request and before the handler of the application: it applies the procedure of Clause 8 and lets the request through, suspends it or refuses it. The relying party supplies two things that ATL cannot supply for it: its policy (see 7.2) and its own qualification of the action requested (see 5.4 b)).</p>
<figure>{{FIG:path}}<figcaption>Figure F.1 — Path of a request and integration points</figcaption></figure>
<h4>F.3 Intermediaries and transport security</h4>
<p>Proxies, load balancers, content delivery networks and TLS termination points need no modification. An intermediary that alters the method, the target URI, the content or the ATL fields invalidates the signature, and the request is then refused (see 7.3). A relying party placed behind such an intermediary verifies the signature against the target URI as the agent addressed it, which can differ from the address at which the request finally arrives.</p>
<p>ATL and transport security are complementary. Transport security protects each hop and provides confidentiality. The ATL signature protects the covered components from the agent to the relying party across all hops, and provides no confidentiality: the header travels in clear within the HTTP message.</p>
<h4>F.4 Other application protocols</h4>
<p>The same placement applies to any application protocol to which ATL is bound (see 6.6): the ATL function sits between the logic of the agent or of the service and the protocol that carries the message.</p>

<h2 class="annex" data-toc="Bibliography"><span>Bibliography</span></h2>
<div class="refs">
<p>[B1] ISO/IEC 7498-1:1994, <i>Information technology — Open Systems Interconnection — Basic Reference Model: The Basic Model</i>.</p>
<p>[B2] IETF RFC 6749, <i>The OAuth 2.0 Authorization Framework</i>, October 2012.</p>
<p>[B3] IETF RFC 8693, <i>OAuth 2.0 Token Exchange</i>, January 2020.</p>
<p>[B4] IETF RFC 9396, <i>OAuth 2.0 Rich Authorization Requests</i>, May 2023.</p>
<p>[B5] IETF RFC 9449, <i>OAuth 2.0 Demonstrating Proof of Possession (DPoP)</i>, September 2023.</p>
<p>[B6] IETF RFC 6962, <i>Certificate Transparency</i>, June 2013; IETF RFC 9162, <i>Certificate Transparency Version 2.0</i>, December 2021.</p>
<p>[B7] IETF RFC 9334, <i>Remote ATtestation procedureS (RATS) Architecture</i>, January 2023.</p>
<p>[B8] IETF RFC 9576, <i>The Privacy Pass Architecture</i>, June 2024.</p>
<p>[B9] IETF RFC 7282, <i>On Consensus and Humming in the IETF</i>, June 2014.</p>
<p>[B10] IETF RFC 6973, <i>Privacy Considerations for Internet Protocols</i>, July 2013.</p>
<p>[B11] IETF RFC 3552, <i>Guidelines for Writing RFC Text on Security Considerations</i>, July 2003.</p>
<p>[B12] ISO/IEC 29100, <i>Information technology — Security techniques — Privacy framework</i>.</p>
<p>[B13] ISO/IEC 42001:2023, <i>Information technology — Artificial intelligence — Management system</i>.</p>
<p>[B14] ISO/IEC 22989:2022, <i>Information technology — Artificial intelligence — Artificial intelligence concepts and terminology</i>.</p>
<p>[B15] NIST AI 100-1, <i>Artificial Intelligence Risk Management Framework (AI RMF 1.0)</i>, January 2023.</p>
<p>[B16] Regulation (EU) 2024/1689 of the European Parliament and of the Council of 13 June 2024 laying down harmonised rules on artificial intelligence (Artificial Intelligence Act).</p>
<p>[B17] J. H. Saltzer and M. D. Schroeder, “The protection of information in computer systems,” <i>Proceedings of the IEEE</i>, vol. 63, no. 9, pp. 1278–1308, Sept. 1975.</p>
<p>[B18] A. Shamir, “How to share a secret,” <i>Communications of the ACM</i>, vol. 22, no. 11, pp. 612–613, Nov. 1979.</p>
<p>[B19] A. Birgisson et al., “Macaroons: Cookies with contextual caveats for decentralized authorization in the cloud,” in <i>Proc. Network and Distributed System Security Symposium (NDSS)</i>, 2014.</p>
<p>[B20] <i>Model Context Protocol Specification</i>, modelcontextprotocol.io.</p>
<p>[B21] C. Dwork and M. Naor, “Pricing via processing or combatting junk mail,” in <i>Advances in Cryptology — CRYPTO ’92</i>, Springer, 1993, pp. 139–147.</p>
<p>[B22] S. Goldwasser, S. Micali, and C. Rackoff, “The knowledge complexity of interactive proof systems,” <i>SIAM Journal on Computing</i>, vol. 18, no. 1, pp. 186–208, 1989.</p>
<p>[B23] ISO/IEC Directives, Part 2, <i>Principles and rules for the structure and drafting of ISO and IEC documents</i>; IEEE Standards Association, <i>IEEE SA Standards Style Manual</i>.</p>
</div>
`,
};
