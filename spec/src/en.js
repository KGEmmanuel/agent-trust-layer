module.exports = {
  meta: {
    lang: 'en', file: 'Layer8_Agent_Trust_Layer_Specification_D0.4_EN.pdf',
    title: 'ATL-0001 Draft 0.4 — Layer 8: Agent Trust Layer',
    desig: 'ATL-0001/D0.4, December 2026', running: 'Layer 8 — Agent Trust Layer (ATL)',
    foot: 'Discussion draft. This document is a proposal and is not an approved standard.', contents: 'Contents',
  },
  labels: {
    stack: [['8', 'Agent trust (ATL)', 'Who acts, for whom, with what right, for what purpose'], ['7', 'Application', 'HTTP, MCP, APIs, electronic mail'], ['6', 'Presentation', 'Encoding, encryption'], ['5', 'Session', 'Dialogue control'], ['4', 'Transport', 'TCP, UDP, QUIC'], ['3', 'Network', 'IP'], ['2', 'Data link', 'Ethernet, Wi-Fi'], ['1', 'Physical', 'Cables, radio']],
    roles: { principal: ['Principal', 'person or organization', 'that delegates'], agent: ['Agent', 'holds the AID key,', 'signs each request'], rp: ['Relying party', 'service that verifies', 'and decides'], anchors: ['Trust anchors', 'several, independent'], operator: ['Operator', 'deploys the agent,', 'answers for it'], log: ['Transparency log', 'append-only,', 'digests only'], a1: 'mandate', a2: 'request + ATL header', a3: 'decision + receipt', a4: 'attestation', a5: 'attestation', a6: 'digest' },
    chain: { boxes: [['Mandate', 'signed by the principal', 'd0 = H(mandate)'], ['Request 1', 'signed by the agent', 'provenance = (d0)'], ['Receipt 1', 'signed by the relying party', 'd1 = H(request 1, decision)'], ['Request 2', 'signed by the agent', 'provenance = (d1, …)']], log: ['Transparency log: salted digests of high-stakes events, no personal data'] },
    path: { left: [['Agent logic', 'decides what to request'], ['ATL agent library', 'adds the header, signs'], ['HTTP client', 'layer 7']], right: [['Application handler', 'performs the action'], ['ATL verifier', 'verifies, decides, issues the receipt'], ['Web server', 'layer 7']], bottom: ['Layers 6 to 1: TLS, TCP or QUIC, IP, link, physical. Unchanged, and unaware of ATL'], sides: ['agent side', 'relying-party side'] },
    seq: { actors: ['Principal', 'Agent', 'Relying party', 'Transparency log'], m: ['1  Delegation: signed mandate', '2  Request + ATL header', '4  Decision + signed receipt', '5  Digest appended'], verify: ['3  Verification', 'signatures, revocation,', 'mandate, intent, level'] },
  },
  html: `
<section class="cover">
  <div class="band"><div><b>ATL-0001</b><br>Draft 0.4</div><div>December 2026<br>English version</div></div>
  <div class="kind">Open specification proposal</div>
  <h1>Layer 8 — Agent Trust Layer (ATL)</h1>
  <div class="sub">Specification for verifiable identity, delegated authority, declared intent and provenance of the actions of artificial intelligence agents</div>
  <div style="margin-top:9mm;font-size:11pt;line-height:1.5"><b>Guillaume Emmanuel KALDJOB</b><br>Author and editor · Cognita GRC, Inc.</div>
  <div class="one">Every action taken by an AI agent on a network should be able to answer four questions, verifiably and with respect for privacy: who is acting, on whose behalf, with what right, and for what purpose.</div>
  <div class="status"><b>Status of this document</b>This is a discussion draft. It is a proposal, not an existing standard: it has not been submitted to, reviewed by, or approved by any standards development organization. The building blocks it relies on exist and are cited; their assembly into a “layer 8” is the proposal. Comments are invited on every clause.</div>
  <div class="meta"><span>Published by Cognita GRC, Inc. · Supersedes Draft 0.3</span><span>Also available in French (ATL-0001/D0.4 FR)</span></div>
</section>

<section class="fm">
  <div class="blk"><h4>Abstract</h4>
  <p>The Internet protocol suite and the OSI reference model carry data between machines; they do not distinguish a person from a script or from an autonomous artificial intelligence (AI) agent, and they offer no means of verifying that an automated action was authorized by an accountable party. This document specifies the Agent Trust Layer (ATL), a trust function positioned above the application layer. ATL attaches to each agent request a signed trust header carrying an agent identity, a delegated mandate, a declared intent and links to a provenance graph. A mandate is bound to the key of the agent and to a single relying party, and states how many times, or up to what total, it may be used. The document defines five trust levels (L0 to L4), the format of tokens, a verification procedure that opens no network connection, privacy and security requirements, and conformance classes for agents, operators, relying parties, trust anchors and transparency logs. ATL is designed to be open, royalty-free, free of any single root of authority, backward compatible, incrementally deployable and privacy-preserving by default, and to compose with existing work on signed automated traffic instead of replacing it.</p></div>
  <div class="blk kw"><h4>Keywords</h4>
  <p>agent identity; AI agent; accountability; delegated authority; double spending; intent declaration; JSON Web Token; key binding; layer 8; mandate; privacy; provenance; selective disclosure; transparency log; trust level</p></div>
  <div class="notice"><h4>Notice</h4>
  <p>This draft is published for discussion. It may change substantially or be withdrawn. Conformance claims against a draft are meaningful only when they cite its exact designation (ATL-0001/D0.4). Draft 0.4 keeps the header of Draft 0.3; Draft 0.3 is not wire-compatible with Draft 0.2.</p>
  <p>The text and figures of this specification are licensed under the Creative Commons Attribution 4.0 International licence (CC BY 4.0). The specification is intended to be implementable without patent licence or royalty (see 4.4, principle P1). <b>The patent commitment that gives effect to this intention is not yet in force.</b> The steward intends to make it under the Open Web Foundation Final Specification Agreement (OWFa 1.0); that agreement has not been executed at the date of this draft, and nothing in this document is a patent grant.</p>
  <p style="margin:0">Statements about the capabilities of cited third-party specifications are informative. In case of discrepancy, the cited specification prevails. Internet-Drafts are cited as work in progress.</p></div>
</section>

{{TOC}}

<h2 class="front">Foreword</h2>
<p>Draft 0.4 adds one term to the mandate: the payees an intent may benefit, such as the accounts a transfer may reach. It also makes adding terms safe: a relying party refuses a mandate that carries a term it does not implement, rather than ignoring it. The header is unchanged. Annex E lists the changes.</p>
<p>Draft 0.2 restated the Agent Trust Layer in the form customary for technical standards. It was then examined clause by clause against its own requirements and against work in progress elsewhere. That examination found contradictions and gaps, which Draft 0.3 corrected. The drafting follows the structure and verbal forms of the ISO/IEC Directives, Part 2, and the presentation conventions of the IEEE SA Standards Style Manual [B23], without claiming the status of a document of either organization.</p>
<p>The principal changes from Draft 0.2 are the following:</p>
<ul>
<li><b>a mandate can no longer be spent twice</b>: it carries an identifier and a way of use (once, up to a total, or repeatedly), and the relying party records its consumption (see 5.3 and 8.1);</li>
<li><b>a mandate is bound to a key and to one relying party</b>: it names the thumbprint of the agent’s key, and exactly one relying party, so that the same signed bytes are never shown to two sites (see 5.3 and 9.3);</li>
<li><b>the format of tokens is fixed</b>: mandates, attestations, proofs and receipts are JSON Web Tokens with an explicit type (see 5.7), which closes the open issue of Draft 0.2;</li>
<li><b>verification opens no network connection</b>: agent identifiers are self-certifying, operator attestations travel inline or by digest, and revocation is answered from a cached list (see 5.2 and 8.1);</li>
<li><b>an agent that works for one person uses a different identifier for each site</b> (see 5.2 and 9.3);</li>
<li>the header has a size budget, and the address a relying party verifies is its public one, whatever proxies stand in front (see 6.1 and 6.3);</li>
<li>a request may follow from several earlier records, and receipts are no longer signed for refusals by default (see 5.5 and 8.3);</li>
<li>a signature made under the IETF work on signed automated traffic may be accepted as level L1 (see 7.3);</li>
<li>the intent vocabulary gains private reading, deletion, execution and approval (see Annex B).</li>
</ul>
<p>Annex E lists the changes clause by clause. Annex G places ATL among related specifications and gives a binding to the Model Context Protocol.</p>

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
<li>the information model of the five ATL components: agent identity, delegated mandate, intent declaration, provenance graph, and reputation and abuse cost;</li>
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
<p>IETF RFC 7515, <i>JSON Web Signature (JWS)</i>, May 2015.</p>
<p>IETF RFC 7519, <i>JSON Web Token (JWT)</i>, May 2015.</p>
<p>IETF RFC 7638, <i>JSON Web Key (JWK) Thumbprint</i>, September 2015.</p>
<p>IETF RFC 7800, <i>Proof-of-Possession Key Semantics for JSON Web Tokens (JWTs)</i>, April 2016.</p>
<p>IETF RFC 8032, <i>Edwards-Curve Digital Signature Algorithm (EdDSA)</i>, January 2017.</p>
<p>IETF RFC 8037, <i>CFRG Elliptic Curve Diffie-Hellman (ECDH) and Signatures in JSON Object Signing and Encryption (JOSE)</i>, January 2017.</p>
<p>IETF RFC 9110, <i>HTTP Semantics</i>, June 2022.</p>
<p>IETF RFC 9421, <i>HTTP Message Signatures</i>, February 2024.</p>
<p>IETF RFC 9530, <i>Digest Fields</i>, February 2024.</p>
<p>IETF RFC 9651, <i>Structured Field Values for HTTP</i>, September 2024.</p>
<p>NIST FIPS 180-4, <i>Secure Hash Standard (SHS)</i>, August 2015.</p>
<p>W3C Recommendation, <i>Decentralized Identifiers (DIDs) v1.0</i>, 19 July 2022.</p>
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
<div class="term"><div class="tn">3.1.10</div><div class="tt">provenance graph</div><p>set of signed records in which each record contains the digests of the records from which it follows, from the mandate (3.1.7) to the final action</p></div>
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
<tr><td>JWK</td><td>JSON Web Key</td></tr>
<tr><td>JWT</td><td>JSON Web Token</td></tr>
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
<p>ATL comprises five components: the agent identity document (5.2), the delegated mandate (5.3), the intent declaration (5.4), the provenance graph (5.5), and reputation and abuse cost (5.6). The first four are conveyed or referenced by the ATL header (Clause 6). The fifth is optional. The form of the tokens they use is specified in 5.7.</p>

<h3><span class="num">5.2</span> Agent identity document (AID)</h3>
<p>Each agent shall have an AID. The AID shall contain:</p>
<ol class="alpha">
<li>an identifier conforming to W3C DIDs v1.0, of a method that carries the verification key in the identifier itself (<code>did:key</code> or <code>did:jwk</code>);</li>
<li>the public verification key, an Ed25519 key;</li>
<li>the agent type, the model family and the version;</li>
<li>the identifier of the operator.</li>
</ol>
<p>A relying party shall not, in order to verify a request, open a connection to an address taken from that request. An identifier of another method may be used only where the relying party has registered its keys in advance.</p>
<p class="note"><b>NOTE 1</b> — Resolving an identifier chosen by the caller would let the caller direct the verifier’s connections to an address of its choice, including an internal one, and would let it slow the verifier down at will.</p>
<p>An agent that acts for a single natural person shall use a different identifier and key for each relying party, so that the identifier does not allow that person to be followed from one relying party to another (see 9.3). An agent that serves many principals under one identifier may keep that identifier stable.</p>
<p>The operator shall issue an attestation, in the form of a token (see 5.7), binding to itself the identifier of the agent and the thumbprint of its key. The provider of the model may issue an additional attestation. The operator attestation shall itself be verifiable up to at least one trust anchor, by an attestation of the same form issued by that anchor about the operator. The same statements may in addition be issued as verifiable credentials [B24].</p>
<p>The operator shall publish the revocation status of the agents it has attested as a list that can be fetched whole and cached, with a stated lifetime of not less than 300 s and not more than 86 400 s, and shall publish a revocation without undue delay once a key compromise or an abuse is known to it. A relying party shall be able to obtain the list without identifying itself and without disclosing which agent it is checking.</p>
<p>A relying party shall answer a revocation check from a list it already holds. When its copy is older than its stated lifetime and cannot be refreshed, the relying party shall refuse requests at L2 and above, and may accept requests at L1.</p>
<p class="note"><b>NOTE 2</b> — The Bitstring Status List [B27] is a format that meets these requirements. Checking each agent individually against a remote service at the time of the request is not: it makes every request depend on that service and tells that service which agent is where.</p>
<p>The private key corresponding to an AID should be held in a hardware-protected key store and should have a limited validity period.</p>
<p class="note"><b>NOTE 3</b> — Locally executed open-weight models make the attestation of the model itself difficult. For this reason the trust levels of Clause 7 rest on the operator and the principal, never on the model attestation alone.</p>

<h3><span class="num">5.3</span> Delegated mandate</h3>
<p>A mandate is a digital power of attorney signed by the principal, or by a device or service acting under the principal’s sole control. It is a token (see 5.7). A mandate shall state:</p>
<ol class="alpha">
<li>the identifier of the agent to which it is granted (<code>sub</code>), and the thumbprint, computed as specified in RFC 7638, of the key with which that agent shall sign (<code>cnf.jkt</code>, see RFC 7800);</li>
<li>the scope, as a list of permitted intents (see 5.4);</li>
<li>the limits applicable to each intent, including where relevant a maximum amount and its currency, and the payees the action may benefit;</li>
<li>the audience (<code>aud</code>): exactly one relying party, designated by its origin;</li>
<li>a validity period with a start (<code>nbf</code>) and an end (<code>exp</code>);</li>
<li>a unique identifier (<code>jti</code>);</li>
<li>the way it may be used (<code>use</code>): <code>single</code>, <code>budget</code> or <code>repeat</code>;</li>
<li>the maximum depth of sub-delegation. When this term is absent, the depth is zero.</li>
</ol>
<p>The principle of least privilege [B17] applies: whatever a mandate does not authorize is forbidden. A relying party shall refuse an action that falls outside any term of the mandate presented, and shall refuse a mandate whose <code>cnf.jkt</code> is not the thumbprint of the key that signed the request.</p>
<p>A scope entry may name between one and sixteen payees (<code>payees</code>), each a string of at most 256 characters. A payee designates a beneficiary, such as an account or a merchant, in the exact form the relying party publishes for it; payees are compared as exact strings, and a relying party that accepts payees shall publish the form it uses. A relying party shall refuse a mandate whose scope carries a term it does not implement, since ignoring the term would widen the mandate.</p>
<p>A principal who authorizes several relying parties shall issue one mandate for each. A mandate shall not name more than one relying party.</p>
<p class="note"><b>NOTE 1</b> — A mandate shown to several relying parties would show each of them the same signature, by which they could recognize the same principal (see 9.3). Draft 0.2 allowed this.</p>
<p>The relying party shall record the use of each mandate under its identifier until the mandate expires, and shall refuse a request that the mandate no longer covers:</p>
<ol class="alpha">
<li><code>single</code>: the mandate covers one accepted action in all;</li>
<li><code>budget</code>: for each intent that has a maximum amount, the amounts of the accepted actions shall together not exceed that maximum;</li>
<li><code>repeat</code>: the mandate covers any number of actions, each within its limits.</li>
</ol>
<p>The recording and the acceptance shall be one atomic operation, so that two requests received at the same time cannot both be accepted against the last use. A request that is refused shall consume nothing.</p>
<p class="note"><b>NOTE 2</b> — Without this, an agent subverted by its input could send twenty requests of EUR 299 under a mandate limited to EUR 300, each freshly signed and each within the limit. Checking each request alone does not prevent it; only the relying party, which sees all of them, can.</p>
<p>A principal should choose <code>single</code> or <code>budget</code> unless repetition is the purpose of the mandate, and should set a validity period no longer than the task requires.</p>
<p>An agent may issue a derived mandate to a sub-agent only if the remaining depth of sub-delegation is greater than zero. A derived mandate shall be signed with the key to which its parent is bound, shall carry its parent, and shall name the same relying party. Every term of a derived mandate shall be equal to or narrower than the corresponding term of its parent, its way of use included (<code>single</code> is narrower than <code>budget</code>, which is narrower than <code>repeat</code>), its payees included (a list of payees is narrower when each of its payees is one of its parent’s, and a derived mandate that names no payee where its parent names some is wider), and its depth shall be strictly smaller. A relying party shall verify the complete chain of derivation up to the mandate signed by the principal, and shall apply the consumption of an accepted action to every mandate of the chain.</p>
<p class="note"><b>EXAMPLE</b> — “May book one flight of up to USD 800 with this airline; valid for 48 hours.” Three airlines require three mandates.</p>
<p class="note"><b>NOTE 3</b> — The model is that of scope-restricted OAuth 2.0 access tokens [B2], token exchange [B3], rich authorization requests [B4], proof of possession [B5] and attenuable bearer credentials [B19]. An attenuated delegation profile for agents is being drafted at the IETF [B30].</p>

<h3><span class="num">5.4</span> Intent declaration</h3>
<p>Each request for a sensitive action shall carry an intent. An intent consists of a verb and optional parameters qualifying its object. The verb is either taken from the ATL intent registry (see Annex B), or an identifier of an operation of the relying party containing at least one full stop, such as a reversed domain name followed by the name of the operation.</p>
<p>The relying party shall verify the following three-way consistency and shall refuse the request if any of the conditions fails:</p>
<ol class="alpha">
<li>the declared intent is within the scope of the mandate;</li>
<li>the action actually requested, as the relying party itself classifies it, corresponds to the declared intent;</li>
<li>the parameters of the action, taken from the request as the application parses it, are within the limits of the mandate; when the mandate names payees, the payee of the action, as the relying party itself qualifies it, is one of them, and an action whose payee cannot be determined is refused.</li>
</ol>
<p>Conditions b) and c) require knowledge of what the request does. They are verified where that knowledge exists, which is the application or the tool that handles the request (see Annex F).</p>
<p class="note"><b>EXAMPLE</b> — A request declaring the intent <code>read</code> whose effect would be a transfer of funds is refused automatically.</p>
<p class="note"><b>NOTE</b> — The intent is signed by the agent; the mandate is signed by the principal. An agent subverted by prompt injection can therefore still sign a false intent, but it cannot leave the mandate: the binding limit is the one the principal signed. Intent declaration narrows what a subverted agent can obtain and makes the discrepancy detectable; it does not make subversion impossible (see 10.2).</p>

<h3><span class="num">5.5</span> Provenance graph</h3>
<p>Each record produced under ATL (mandate, request, receipt) shall be signed by the party that produces it. Each request should carry the digests of the records from which it follows, so that the course from the mandate to the final action can be reconstructed (see Figure 3). A request may follow from several records, as when an agent combines the results of actions carried out in parallel; the records then form a directed acyclic graph and not a single chain. Digests shall be computed with SHA-256 as specified in FIPS 180-4.</p>
<figure>{{FIG:chain}}<figcaption>Figure 3 — Provenance and transparency log (one branch shown)</figcaption></figure>
<p>For actions at trust level L3 or L4, the relying party shall submit the digest of the receipt to at least one transparency log. A transparency log shall be append-only, shall be publicly consultable by auditors, and shall provide proofs of inclusion and of consistency. The relying party may answer the request before the log has confirmed inclusion.</p>
<p>A transparency log shall contain digests only. It shall not contain personal data. Digests of records containing personal data or low-entropy values shall be salted with a secret value of at least 128 bits held by the parties to the transaction, so that the log cannot be used to test guesses about its content.</p>
<p class="note"><b>NOTE</b> — An architecture for such logs, with receipts of registration, is specified in [B26], and a profile for records of agent actions is being drafted [B31]. Aligning ATL receipts with them is an open issue (see Annex D).</p>
<p>The provenance graph allows the accountable party to be traced on the basis of a lawful request and under the conditions of Clause 9.</p>

<h3><span class="num">5.6</span> Reputation and abuse cost</h3>
<p>This component is optional. Its purpose is to make large-scale attacks unprofitable.</p>
<p>A relying party may take into account a portable reputation attached to the operator, and may require a guarantee (a deposit, a light proof of work [B21] or a micro-fee) for actions performed at scale. Where it does so:</p>
<ol class="alpha">
<li>ordinary use shall remain free of charge; any cost shall apply only above a volume threshold that the relying party publishes;</li>
<li>reputation shall be attached to the operator and not to the individual AID, so that an operator cannot start afresh indefinitely by creating new agents;</li>
<li>reputation shall not be attached to the principal, and shall not allow a principal’s activity to be correlated across relying parties.</li>
</ol>

<h3><span class="num">5.7</span> Tokens</h3>
<p>Mandates, operator attestations, trust-anchor attestations, principal proofs and receipts are tokens. A token shall be a JSON Web Token as specified in RFC 7519, in the compact serialization of RFC 7515, signed with the EdDSA algorithm and an Ed25519 key as specified in RFC 8037.</p>
<p>The protected header of a token shall contain:</p>
<ol class="alpha">
<li><code>alg</code>, with the value <code>EdDSA</code>;</li>
<li><code>typ</code>, with the value that designates the kind of token: <code>atl-mandate+jwt</code>, <code>atl-operator-attestation+jwt</code>, <code>atl-anchor-attestation+jwt</code>, <code>atl-principal-proof+jwt</code> or <code>atl-receipt+jwt</code>;</li>
<li><code>kid</code>, which shall designate a verification method of the identifier given in the <code>iss</code> claim.</li>
</ol>
<p>A verifier shall refuse a token whose algorithm is not <code>EdDSA</code>, whose type is not the one expected at the place where the token is presented, or whose <code>kid</code> does not belong to its issuer.</p>
<p class="note"><b>NOTE</b> — The explicit type prevents a token of one kind, validly signed, from being accepted as a token of another kind. A more compact encoding of the same claims, for constrained environments, is an open issue (see Annex D).</p>

<h2 class="pb"><span class="num">6</span> ATL header</h2>
<h3><span class="num">6.1</span> General</h3>
<p>ATL information travels in a signed header added to application-layer requests. This clause specifies the HTTP binding. In HTTP, the header is the field <code>Agent-Trust</code>, whose value shall be a Dictionary as defined in RFC 9651. A request without this field is at trust level L0, subject to 7.3.</p>
<p>A sender should keep the <code>Agent-Trust</code> field within 4 096 octets and shall not send one of more than 8 192 octets. A relying party shall refuse a field of more than 8 192 octets.</p>
<p class="note"><b>NOTE</b> — Servers and intermediaries commonly refuse requests whose header fields exceed a few thousand octets, and do so before any application code runs. The operator attestation is the largest member; sending it by digest (see Table 2) keeps a request with a mandate well within the budget.</p>

<h3><span class="num">6.2</span> Members</h3>
<p>The members of the dictionary are specified in Table 2. A sender shall not include a member twice. A relying party shall ignore members it does not recognize, unless the version of the specification states otherwise.</p>
<div class="cap">Table 2 — Members of the ATL header</div>
<table class="t">
<tr><th style="width:18%">Member</th><th style="width:16%">Type (RFC 9651)</th><th>Content</th><th style="width:19%">Presence</th></tr>
<tr><td><code>atl-version</code></td><td>String</td><td>Version of the header format (for Drafts 0.3 and 0.4, “0.3”).</td><td>Required</td></tr>
<tr><td><code>agent-id</code></td><td>String</td><td>Identifier of the agent (see 5.2).</td><td>Required</td></tr>
<tr><td><code>operator</code></td><td>String</td><td>The operator attestation, followed by the trust-anchor attestations that support it, separated by the character “~”.</td><td rowspan="2">Exactly one of the two is required</td></tr>
<tr><td><code>operator-digest</code></td><td>Byte Sequence</td><td>SHA-256 digest of the value that the <code>operator</code> member would have. It may be used only with a relying party that already holds that value.</td></tr>
<tr><td><code>principal</code></td><td>String</td><td>Proof concerning the principal, a token: at L2, an anonymous proof that the principal is a verified person or organization; at L3 and L4, a proof that the identity is recoverable under 9.4.</td><td>Required at L2 and above</td></tr>
<tr><td><code>mandate</code></td><td>String</td><td>The mandate, a token (see 5.3). A derived mandate carries its parent.</td><td>Required at L2 and above</td></tr>
<tr><td><code>intent</code></td><td>Token, with parameters</td><td>Structured intent (see 5.4 and Annex B).</td><td>Required at L2 and above; recommended at L1</td></tr>
<tr><td><code>provenance</code></td><td>Inner List of Byte Sequences</td><td>Digests of the records from which the request follows (see 5.5), sixteen at most.</td><td>Recommended</td></tr>
<tr><td><code>trust-level</code></td><td>Integer</td><td>Level claimed, from 1 to 4.</td><td>Required</td></tr>
</table>
<p>A relying party that does not hold the value designated by <code>operator-digest</code> shall refuse the request. It shall not fetch that value from an address given in the request. A relying party should keep the operator attestations it has verified, so that an agent may send the digest alone after a first request.</p>

<h3><span class="num">6.3</span> Signature</h3>
<p>The request shall be signed in accordance with RFC 9421 with the private key of the agent. No new cryptographic mechanism is defined by this document. The signature shall cover at least the following components:</p>
<ol class="alpha">
<li><code>@method</code> and <code>@target-uri</code>;</li>
<li>the <code>agent-trust</code> field;</li>
<li>the <code>content-digest</code> field, as specified in RFC 9530, when the request has content.</li>
</ol>
<p>The signature should also cover the <code>idempotency-key</code> field when the request carries one.</p>
<p>The signature parameters shall include <code>created</code>, <code>expires</code>, <code>keyid</code> and the <code>tag</code> parameter with the value “atl”, and shall include <code>nonce</code> except where 6.4 allows its omission. The <code>keyid</code> shall designate the verification method of the agent identifier. Implementations shall support the Ed25519 algorithm specified in RFC 8032.</p>
<p>The value of <code>@target-uri</code> is the address to which the agent sent the request. A relying party shall take the scheme and authority of that address from its own configuration, or from fields set by its own ingress, and never from fields that a caller can set. It shall not conclude from the address at which its own server finally receives the request.</p>
<p class="note"><b>NOTE</b> — Between the agent and the application there are commonly a TLS terminator, a load balancer or a gateway that changes the scheme or the path. A relying party that verified the address its back end sees would refuse every genuine request, or would have to weaken the check.</p>

<h3><span class="num">6.4</span> Freshness and protection against replay</h3>
<p>The interval between <code>created</code> and <code>expires</code> shall not exceed 300 s. A relying party shall refuse a request whose signature has expired or whose creation time lies in the future beyond a tolerance, which should not exceed 60 s.</p>
<p>A relying party shall refuse a request whose nonce it has already accepted for the same <code>keyid</code> within the validity interval. As an exception, a relying party that keeps no record of nonces may accept a request at level L1 whose method is safe as defined in RFC 9110, provided that the interval between <code>created</code> and <code>expires</code> does not exceed 60 s; such a request may omit the nonce.</p>
<p>For a request at L2 or above, protection against replay of the request does not replace the recording of the use of the mandate (see 5.3): a mandate can be presented again in a new request, freshly signed.</p>
<p class="note"><b>NOTE</b> — A verifier placed at the edge of a network, in many locations at once, cannot easily keep a shared record of nonces. The exception allows it to verify level L1, where a repeated safe request does little harm, and leaves to the application what needs a record.</p>

<h3><span class="num">6.5</span> Example</h3>
<p>The following example is illustrative. Tokens, digests and identifiers are abbreviated; line breaks within field values are for display only.</p>
<pre>POST /reservations HTTP/1.1
Host: hotel.example
Content-Type: application/json
Content-Digest: sha-256=:…:
Idempotency-Key: "9b2d8f14-6c3a-41e0-9e4f-8812a4c71b09"
Agent-Trust: atl-version="0.3", agent-id="did:key:z6Mk…",
    operator-digest=:…:, principal="eyJ…", mandate="eyJ…",
    intent=book;object=lodging, provenance=(:…:), trust-level=2
Signature-Input: atl=("@method" "@target-uri" "content-digest"
    "idempotency-key" "agent-trust");created=1796115600;
    expires=1796115660;nonce="k7Q2m9xT4LpA";
    keyid="did:key:z6Mk…#z6Mk…";alg="ed25519";tag="atl"
Signature: atl=:…:</pre>
<p>The mandate carried by this request has the following protected header and claims:</p>
<pre>{ "alg": "EdDSA", "typ": "atl-mandate+jwt", "kid": "did:key:z6Mk…#z6Mk…" }

{ "iss": "did:key:z6Mk…",               the principal (identifier for this site)
  "sub": "did:key:z6Mk…",               the agent
  "cnf": { "jkt": "…" },                thumbprint of the agent’s key
  "aud": "https://hotel.example",
  "nbf": 1796112000, "exp": 1796198400,
  "jti": "Zk3vQ1…",
  "scope": [ { "intent": "book", "maxAmount": 30000, "currency": "EUR" } ],
  "use": "single",
  "depth": 0 }</pre>
<p>Amounts are integers in the minor unit of the currency.</p>

<h3><span class="num">6.6</span> Other bindings</h3>
<p>The same information model may be bound to other application protocols, such as MCP [B20], electronic mail and message-oriented interfaces. A binding shall preserve the members of Table 2, shall sign the equivalent of the components listed in 6.3, and shall provide the freshness guarantees of 6.4. Annex G gives a binding to MCP. Other bindings are outside the scope of this draft.</p>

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

<p>A relying party may treat as level L1 a request that carries no <code>Agent-Trust</code> field but is signed in accordance with the IETF work on signed automated traffic [B28], with a key that the relying party has registered. Such a request identifies the agent and its operator; it carries no mandate and shall not be treated as L2 or above. A relying party that has not chosen to do so shall treat such a request as L0.</p>
<h2><span class="num">8</span> Verification procedure</h2>
<h3><span class="num">8.1</span> Steps</h3>
<p>A relying party that receives a request carrying the <code>Agent-Trust</code> field shall perform the following verifications. The order may differ provided that the outcome is the same; inexpensive checks should precede signature verification. None of these verifications shall open a network connection to an address taken from the request (see 5.2).</p>
<ol>
<li><b>Syntax, size and version.</b> The field does not exceed the size of 6.1, parses as specified in 6.1 and 6.2, and the version is supported.</li>
<li><b>Freshness.</b> The conditions of 6.4 are met.</li>
<li><b>Agent signature.</b> The key is obtained from the agent identifier, and the signature verifies over the components listed in 6.3, with the address determined as specified in 6.3.</li>
<li><b>Operator.</b> The operator attestation, received inline or designated by its digest and already held, names this agent and the thumbprint of the key that signed, has not expired, and is supported by an attestation of at least one trust anchor accepted by the relying party.</li>
<li><b>Revocation.</b> Neither the agent nor the operator is revoked, according to a list the relying party holds (see 5.2).</li>
<li><b>Mandate</b> (L2 and above). The mandate is a token of the expected type whose signature verifies; it names this agent and the thumbprint of the key that signed the request; the current time is within its validity period; this relying party is its audience; any chain of derivation satisfies 5.3.</li>
<li><b>Principal</b> (L2 and above). The proof required for the level is valid, was issued for this relying party, and concerns the principal who signed the mandate.</li>
<li><b>Intent</b> (L2 and above). The three conditions of 5.4 are met.</li>
<li><b>Level.</b> The effective trust level is computed and compared with the minimum level required by the policy for the action.</li>
<li><b>Consumption</b> (L2 and above). If, and only if, every preceding step has succeeded, the use of the mandate, and of every mandate from which it derives, is recorded as specified in 5.3. If the mandate no longer covers the action, the request is refused.</li>
</ol>
<p>Steps 1 to 5 establish level L1 and need no knowledge of the action. They may be performed at the edge of the relying party’s network. Steps 6 to 10 need the action and its parameters and shall be performed where these are known (see Annex F).</p>

<h3><span class="num">8.2</span> Decision</h3>
<p>The relying party shall take one of the decisions in Table 4.</p>
<div class="cap">Table 4 — Decisions</div>
<table class="t">
<tr><th style="width:20%">Decision</th><th>Condition</th><th style="width:36%">Effect</th></tr>
<tr><td>Accept</td><td>All verifications succeed and the effective level meets the policy.</td><td>The action is performed.</td></tr>
<tr><td>Accept with limits</td><td>As above, and the policy applies volume or rate limits to the level.</td><td>The action is performed within the limits.</td></tr>
<tr><td>Confirm</td><td>The verifications succeed, but the policy requires confirmation by the principal for this action.</td><td>The action is suspended until a human confirmation is obtained through a channel the agent does not control.</td></tr>
<tr><td>Refuse</td><td>A verification fails, the effective level is below the minimum, or the mandate is used up.</td><td>The action is not performed and nothing is consumed.</td></tr>
</table>
<p>When it refuses a request because the effective level is insufficient, the relying party should indicate the minimum level required in the response field <code>Agent-Trust-Required</code>. It should not disclose which verification failed when doing so would help an attacker.</p>

<h3><span class="num">8.3</span> Receipt</h3>
<p>For every request at L2 or above that it accepts, accepts with limits, or suspends for confirmation, the relying party shall return a receipt in the response field <code>Agent-Trust-Receipt</code>, whose value is a String containing a token (see 5.7). The receipt shall be signed by the relying party and shall contain the digest of the signed request, the decision, the effective trust level, the time of the decision and the digests of provenance that the request carried. The digest of the receipt may then appear in the provenance of a later request (see 5.5).</p>
<p>A relying party should not sign a receipt for a request it refuses. It may do so for callers it has identified, where its policy calls for evidence of refusals.</p>
<p class="note"><b>NOTE</b> — A signature costs the relying party far more than a refusal costs the caller. A relying party that signed every refusal would let anyone exhaust it by sending requests made to be refused.</p>

<h2 class="pb"><span class="num">9</span> Privacy considerations</h2>
<h3><span class="num">9.1</span> General</h3>
<p>A badly designed identity layer would become an instrument of worldwide surveillance. This is the principal risk of rejection of any such proposal, and the requirements of this clause are normative for that reason. Guidance on the analysis of privacy in protocols is given in [B10] and [B12].</p>
<h3><span class="num">9.2</span> Selective disclosure</h3>
<p>The proof carried in the <code>principal</code> member at L2 shall establish the required attribute without revealing the identity of the principal. Implementations should use zero-knowledge proofs [B22] or equivalent selective-disclosure credentials, such as those of [B25].</p>
<p class="note"><b>EXAMPLE</b> — “I am a verified adult person” is proved without name or country being revealed.</p>
<h3><span class="num">9.3</span> Unlinkability across relying parties</h3>
<p>Nothing that a request discloses shall allow two relying parties to recognize the same principal by comparing what each has received. In particular:</p>
<ol class="alpha">
<li>any identifier relating to the principal shall be specific to the relying party;</li>
<li>a mandate shall name one relying party and shall be presented to that relying party only (see 5.3), so that its signature and its digest are never seen by another;</li>
<li>the identifier of an agent that acts for a single natural person shall be specific to the relying party (see 5.2);</li>
<li>two presentations of a proof by the same principal to different relying parties shall not be linkable by those parties.</li>
</ol>
<p class="note"><b>NOTE</b> — The identifier of the operator is common to all the agents of that operator and does not, by itself, designate a principal. It does so where an operator has a single user; such an operator is in the situation of item c) and should present itself through an operator that serves many.</p>
<h3><span class="num">9.4</span> Controlled lifting of anonymity</h3>
<p>At L3 and L4, it shall be possible to recover the identity of the principal, and only:</p>
<ol class="alpha">
<li>on the basis of a legal procedure applicable to the relying party or to the operator; and</li>
<li>with the cooperation of several independent parties, by means of a threshold cryptographic scheme in which no single party, including the operator and any trust anchor, is able to recover the identity alone.</li>
</ol>
<p>The scheme shall allow the relying party to verify, when it receives the request and without learning the identity, that what the parties hold does allow a valid identity to be recovered.</p>
<p class="note"><b>NOTE</b> — Plain secret sharing [B18] does not meet this requirement: a relying party cannot tell genuine shares from random values, and would discover the difference only on the day the identity is needed. Publicly verifiable secret sharing and verifiable encryption are families of schemes that do. The choice of a scheme is an open issue (see Annex D).</p>
<p>Each lifting of anonymity shall itself be recorded, as a digest, in a transparency log.</p>
<h3><span class="num">9.5</span> No general obligation</h3>
<p>ATL shall never be required for reading the public web (see 7.2 b)). A relying party shall retain ATL records no longer than its stated purposes require, and shall not use the content of ATL headers for purposes other than the trust decision, the prevention of abuse and the resolution of disputes. The record of the use of a mandate (see 5.3) shall not be kept beyond the expiry of that mandate, except as evidence of a dispute.</p>

<h2><span class="num">10</span> Security considerations</h2>
<h3><span class="num">10.1</span> Threats and countermeasures</h3>
<p>Table 5 lists the threats considered, following the guidance of [B11], and the provisions of this document that address them.</p>
<div class="cap">Table 5 — Threats and countermeasures</div>
<table class="t">
<tr><th style="width:27%">Threat</th><th>Countermeasure</th><th style="width:13%">Clause</th></tr>
<tr><td>Anonymous malicious agent</td><td>Refused as soon as an action requires more than L0; volume at L0 strictly limited.</td><td>7.2, 8.2</td></tr>
<tr><td>Theft of an agent key</td><td>Keys held in secure hardware, short validity, prompt revocation.</td><td>5.2</td></tr>
<tr><td>Prompt injection</td><td>The subverted agent remains bounded by the signed mandate; inconsistency between intent and action is refused.</td><td>5.3, 5.4</td></tr>
<tr><td>Repeated spending of a mandate</td><td>The relying party records the use of each mandate and applies it atomically, along the whole chain of derivation.</td><td>5.3, 8.1</td></tr>
<tr><td>Use of a mandate with another key of the same agent or operator</td><td>The mandate and the operator attestation name the thumbprint of the key.</td><td>5.2, 5.3</td></tr>
<tr><td>A token of one kind presented as another</td><td>Explicit type in the protected header, checked where the token is presented.</td><td>5.7</td></tr>
<tr><td>False operator identity</td><td>Cross-attestation by several independent trust anchors.</td><td>5.2, 7.3</td></tr>
<tr><td>Massive attack (millions of requests)</td><td>Abuse cost and reputation attached to the operator.</td><td>5.6</td></tr>
<tr><td>Replay of a captured request</td><td>Short signature validity, nonce, binding to method, target and content.</td><td>6.3, 6.4</td></tr>
<tr><td>Use of a mandate with another service</td><td>A mandate names one relying party, which verifies it.</td><td>5.3, 8.1</td></tr>
<tr><td>Privilege escalation through sub-agents</td><td>Derived mandates are narrower in every term; depth is bounded; the whole chain is verified and consumed.</td><td>5.3</td></tr>
<tr><td>Downgrade by tampering with the header</td><td>A malformed or unverifiable header is refused, not treated as L0.</td><td>7.3</td></tr>
<tr><td>Directing the verifier’s connections (request forgery), or slowing it through remote resolution</td><td>Self-certifying identifiers; attestations inline or by digest; revocation from a cached list; no connection to an address taken from the request.</td><td>5.2, 6.2, 8.1</td></tr>
<tr><td>Request dropped for an oversized header</td><td>Size budget; operator attestation by digest.</td><td>6.1</td></tr>
<tr><td>Exhaustion by requests made to be refused</td><td>No signature on refusals; inexpensive checks first.</td><td>8.1, 8.3</td></tr>
<tr><td>Collusion or compromise of an authority</td><td>No single anchor; public logs make abuse detectable.</td><td>5.5, 7.3</td></tr>
<tr><td>State or commercial surveillance</td><td>Minimal disclosure; identifiers, mandates and proofs specific to each relying party; threshold lifting of anonymity.</td><td>Clause 9</td></tr>
<tr><td>Guessing the content of log entries</td><td>Salted digests only.</td><td>5.5</td></tr>
</table>

<h3><span class="num">10.2</span> Residual risks</h3>
<p>ATL does not eliminate attacks. An attacker can always remain at L0; ATL makes attacks costly and confines them to low-stakes actions. Within the limits of a valid mandate, a subverted agent can still take an action that the principal did not want; mandates should therefore be narrow, single-use where possible and short-lived, and relying parties should use the “Confirm” decision of Table 4 for irreversible actions. A principal can be deceived into signing a mandate that is too broad; the software that presents a mandate for signature should state its terms in plain language.</p>
<p>The recording of the use of a mandate protects one relying party. It is the single-audience rule of 5.3 that prevents the same mandate from being spent with several. An action that is accepted and then fails in the application has consumed the mandate; a relying party that wishes to give the use back needs a procedure of its own, which this document does not specify.</p>
<p>A transparency log can present different views to different parties unless its consistency is checked by independent monitors. Verification has a computational cost that an attacker can exploit; relying parties should apply the inexpensive checks of 8.1 first. An operator knows which identifiers it has attested for one agent, and can therefore link the relying parties that agent visits; the requirement of 9.3 holds between relying parties, not against the operator.</p>

<h2><span class="num">11</span> Conformance</h2>
<h3><span class="num">11.1</span> Conformance classes</h3>
<p>This document defines five conformance classes. An implementation conforms to a class if it satisfies all the requirements listed for that class in Table 6.</p>
<div class="cap">Table 6 — Requirements by conformance class</div>
<table class="t">
<tr><th style="width:22%">Class</th><th>Requirements</th><th style="width:22%">Clauses</th></tr>
<tr><td>Agent</td><td>Holds a self-certifying identifier and its key, specific to each relying party where it acts for one person; produces the header within the size budget and the signature; includes mandate and intent for sensitive actions; presents a mandate only to the relying party it names; issues derived mandates only by narrowing.</td><td>5.2, 5.3, 5.4, 5.7, 6.1 to 6.4, 9.3</td></tr>
<tr><td>Operator</td><td>Attests each agent identifier and key; is itself attested by at least one trust anchor; publishes revocation status as a cacheable list.</td><td>5.2, 5.7</td></tr>
<tr><td>Relying party</td><td>Publishes its policy; performs the verification procedure without opening a connection to an address taken from the request; records the use of mandates atomically; decides on the effective level; returns receipts for what it accepts; submits digests at L3 and L4; observes the privacy requirements.</td><td>5.3, 5.5, 7.2, 7.3, Clause 8, Clause 9</td></tr>
<tr><td>Trust anchor</td><td>Attests operators according to a published procedure; does not attest itself; takes part in threshold recovery only under 9.4.</td><td>4.2, 5.7, 9.4</td></tr>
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
<li><b>Delegation.</b> Marie authorizes her agent to book one hotel room in Lyon, for up to EUR 300, within 24 hours, on the site of one hotel. Her device signs the mandate. Its scope is the intent <code>book</code>, its limit EUR 300, its audience that hotel’s site, its way of use <code>single</code>, and its depth of sub-delegation zero. It names the thumbprint of the key her agent uses with that site.</li>
<li><b>Request.</b> The agent sends the request to the hotel’s site with the ATL header: its identifier for that site, the digest of the operator attestation, an anonymous proof that the principal is a verified person, the mandate, and the intent <code>book</code>. It signs the request as specified in 6.3.</li>
<li><b>Verification.</b> The site verifies the signatures, the revocation status, the binding of the mandate to the key, the consistency of intent, mandate and action, and the level required (L2 for a booking), following 8.1. It opens no connection to do so.</li>
<li><b>Decision.</b> The site accepts and records that the mandate has been used, or asks for a human confirmation, or refuses. If it accepts, it returns a signed receipt (see 8.2 and 8.3).</li>
<li><b>Traceability.</b> The digest of the receipt can appear in the provenance of what follows. In the event of a dispute, the records prove who authorized what. The hotel learns that a verified person mandated the booking; it does not learn that person’s identity from ATL.</li>
</ol>
<p>Suppose that a page read by the agent contains hidden text instructing it to book ten rooms. The agent, subverted, sends ten requests. The first is accepted. The nine others carry the same mandate, whose single use is spent: they are refused. Had Marie wished to compare three hotels, she would have signed three mandates, one for each site; none of the three sites could have told that the three came from the same person.</p>

<h2 class="annex" data-toc="Annex B (informative) — Initial intent vocabulary"><span>Annex B</span><span>(informative)</span><span>Initial intent vocabulary</span></h2>
<p>Table B.1 proposes the initial content of the intent registry. Identifiers are language-independent tokens. The minimum levels shown are indicative; each relying party sets its own policy (see 7.2). A relying party may also define intents of its own, named as specified in 5.4, for operations that the registry does not describe well; a mandate then names those. The vocabulary will have to evolve without becoming complex; additions are a matter for the body described in Clause 12.</p>
<div class="cap">Table B.1 — Initial intent vocabulary</div>
<table class="t">
<tr><th style="width:22%">Identifier</th><th>Meaning</th><th style="width:22%">Indicative minimum level</th></tr>
<tr><td><code>read</code></td><td>Retrieve information that is public and requires no authentication.</td><td class="c">L0</td></tr>
<tr><td><code>read-private</code></td><td>Retrieve records that are confidential, personal or reserved to an account.</td><td class="c">L2 to L4</td></tr>
<tr><td><code>search</code></td><td>Query a search or catalogue function intensively.</td><td class="c">L1</td></tr>
<tr><td><code>compare</code></td><td>Collect offers or prices for comparison.</td><td class="c">L1</td></tr>
<tr><td><code>submit</code></td><td>Submit a form or an application.</td><td class="c">L2</td></tr>
<tr><td><code>book</code></td><td>Make a reservation.</td><td class="c">L2</td></tr>
<tr><td><code>contact</code></td><td>Send a message to a person or an organization.</td><td class="c">L2</td></tr>
<tr><td><code>publish</code></td><td>Publish content visible to third parties.</td><td class="c">L2</td></tr>
<tr><td><code>execute</code></td><td>Start a tool, a workflow or a computation that changes state.</td><td class="c">L2 to L4</td></tr>
<tr><td><code>purchase</code></td><td>Order goods or services against payment.</td><td class="c">L3</td></tr>
<tr><td><code>pay</code></td><td>Initiate a payment or a transfer of funds.</td><td class="c">L3</td></tr>
<tr><td><code>modify-account</code></td><td>Change the settings, credentials or data of an account.</td><td class="c">L3</td></tr>
<tr><td><code>approve</code></td><td>Countersign or authorize a pending step.</td><td class="c">L3</td></tr>
<tr><td><code>delete</code></td><td>Delete records or resources, in particular irreversibly.</td><td class="c">L3</td></tr>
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
<li><b>Accountability and anonymity.</b> The balance between the two will remain a political debate and not only a technical one. The composition and threshold of the parties in 9.4, and the verifiable scheme they use, are not specified.</li>
<li><b>Locally executed models.</b> Open-weight models run locally complicate model attestation; ATL therefore relies on the operator and the principal rather than on the model.</li>
<li><b>Divergent visions of the Internet.</b> Adoption by countries with divergent visions is not guaranteed; hence the choice of multiple anchors and of usefulness from the first adopter.</li>
<li><b>Compact encoding.</b> Tokens are JSON Web Tokens. An encoding of the same claims in CBOR, signed with COSE [B32], would be smaller; whether to specify one is open.</li>
<li><b>Proof suite for the principal.</b> The selective-disclosure scheme of 9.2 and the method of verifying a person without creating a central register are not specified.</li>
<li><b>Equity of abuse cost.</b> Deposits and proof of work weigh unequally on participants with fewer resources; thresholds and exemptions need study.</li>
<li><b>Algorithm agility.</b> A single signature algorithm is specified. Migration to post-quantum signature algorithms is not addressed.</li>
<li><b>Return of a use.</b> An action that is accepted and then fails has consumed the mandate. Whether and how a relying party gives the use back, and how retries of the same action are recognized, is not specified.</li>
<li><b>Revocation list format.</b> The requirements of 5.2 are stated; a format is cited as an example but none is mandated.</li>
<li><b>Receipts and transparency services.</b> Whether receipts should take the form specified for transparency services [B26], [B31] is open.</li>
<li><b>Signed automated traffic.</b> The acceptance at L1 of signatures made under [B28] is described in 7.3 without a complete profile, and that work is still in progress.</li>
<li><b>Binding to MCP.</b> The binding of Annex G is implemented and covered by test vectors, but is informative. Whether it should become normative, and how it follows changes to MCP and to its metadata field, is open.</li>
<li><b>Payees and earlier verifiers.</b> A verifier written for Draft 0.3 does not know the term <code>payees</code> and may ignore it. A principal should therefore rely on payees only at a relying party that states it implements Draft 0.4. Whether a relying party should advertise the terms it implements, and how, is open.</li>
<li><b>Patent commitment.</b> It is not in force (see the Notice).</li>
</ol>

<h2 class="annex" data-toc="Annex E (informative) — Changes from earlier drafts"><span>Annex E</span><span>(informative)</span><span>Changes from earlier drafts</span></h2>
<p>Table E.1 lists the changes from Draft 0.3. Draft 0.4 keeps the header of Draft 0.3, including its version member.</p>
<div class="cap">Table E.1 — Changes from Draft 0.3</div>
<table class="t">
<tr><th style="width:15%">Clause</th><th style="width:42%">Draft 0.3</th><th>Draft 0.4</th></tr>
<tr><td>5.3</td><td>Scope: intents, each with an optional maximum amount and currency. Unknown terms not addressed.</td><td>Optional payees for each intent; a derived mandate cannot add or drop payees; a mandate with a term the relying party does not implement is refused.</td></tr>
<tr><td>5.4</td><td>Condition c): parameters within the limits of the mandate.</td><td>Condition c) includes the payee, qualified by the relying party; an undeterminable payee is refused.</td></tr>
<tr><td>6.2</td><td>Version member: the version of the specification.</td><td>Version member: the version of the header format, still “0.3”.</td></tr>
<tr><td>Annex D</td><td>—</td><td>New item: payees and earlier verifiers.</td></tr>
</table>
<p>Table E.2 lists the changes from Draft 0.2. Draft 0.3 is not wire-compatible with Draft 0.2: the version member, the form of tokens and several members of the header differ.</p>
<div class="cap">Table E.2 — Changes from Draft 0.2</div>
<table class="t">
<tr><th style="width:15%">Clause</th><th style="width:42%">Draft 0.2</th><th>Draft 0.3</th></tr>
<tr><td>2</td><td>Verifiable Credentials normative.</td><td>JWT, JWS, JWK thumbprint, proof-of-possession semantics and EdDSA in JOSE normative; Verifiable Credentials informative.</td></tr>
<tr><td>5.2</td><td>Any DID method; identifier stable for the deployment; revocation in a registry, form unspecified.</td><td>Self-certifying methods only; identifier specific to each relying party for a personal agent; revocation as a cacheable list, with stated behaviour when it is unavailable; no connection to an address taken from the request.</td></tr>
<tr><td>5.3</td><td>Mandate bound to the agent identifier; several relying parties allowed; no limit on the number of uses.</td><td>Mandate bound to the key thumbprint; exactly one relying party; identifier and way of use; consumption recorded atomically, along the chain.</td></tr>
<tr><td>5.4</td><td>Registry verbs only.</td><td>Registry verbs, or operations of the relying party; conditions b) and c) verified by the application.</td></tr>
<tr><td>5.5</td><td>Chain: one preceding record.</td><td>Graph: several preceding records.</td></tr>
<tr><td>5.7</td><td>Token format open.</td><td>Typed JSON Web Tokens.</td></tr>
<tr><td>6.1, 6.2</td><td>No size limit; tokens as Byte Sequences; operator attestation always inline.</td><td>Size budget; tokens as Strings; operator attestation inline or by digest; provenance as a list.</td></tr>
<tr><td>6.3</td><td>Address signed, without rule for intermediaries.</td><td>Address taken from the relying party’s own configuration; idempotency key covered when present.</td></tr>
<tr><td>6.4</td><td>Nonce always recorded.</td><td>Exception for safe requests at L1 of at most 60 s; replay protection distinguished from mandate consumption.</td></tr>
<tr><td>7.3</td><td>—</td><td>Signed automated traffic may be accepted as L1.</td></tr>
<tr><td>8.1</td><td>Nine steps.</td><td>Ten steps; consumption last; edge and application parts distinguished.</td></tr>
<tr><td>8.3</td><td>Receipt for every request at L2 and above.</td><td>Receipt for what is accepted or suspended; none for refusals by default.</td></tr>
<tr><td>9.3, 9.4</td><td>Pairwise identifiers of the principal; plain secret sharing.</td><td>Unlinkability of everything a request discloses; shares verifiable by the relying party.</td></tr>
<tr><td>10</td><td>Twelve threats.</td><td>Eighteen threats.</td></tr>
<tr><td>Annex B</td><td>Ten intents.</td><td>Fourteen intents.</td></tr>
<tr><td>Annex G</td><td>—</td><td>New: related work; binding to MCP, with its test vectors.</td></tr>
</table>

<h2 class="annex" data-toc="Annex F (informative) — Integration with the network stack"><span>Annex F</span><span>(informative)</span><span>Integration with the network stack</span></h2>
<h4>F.1 General</h4>
<p>ATL does not add a protocol layer in the sense of the OSI reference model [B1]. An implementation of ATL neither implements nor modifies layers 1 to 7. ATL information is carried by fields of application-layer messages. The expression “layer 8” indicates where the function sits logically: above the application protocol, and below the logic of the application itself. Table F.1 states, for each layer, its role in an ATL exchange.</p>
<div class="cap">Table F.1 — Role of each layer in an ATL exchange</div>
<table class="t">
<tr><th style="width:23%">Layer</th><th>Role in an ATL exchange</th><th style="width:24%">Changed by ATL</th></tr>
<tr><td>8 — Agent trust</td><td>On the agent side, builds the header and signs the request. On the relying-party side, verifies, records the use of the mandate, decides and issues the receipt.</td><td>Defined by this document</td></tr>
<tr><td>7 — Application</td><td>Carries the fields <code>Agent-Trust</code>, <code>Signature-Input</code>, <code>Signature</code> and <code>Content-Digest</code> in the request, and <code>Agent-Trust-Required</code> and <code>Agent-Trust-Receipt</code> in the response.</td><td>Fields added; the protocol itself is unchanged</td></tr>
<tr><td>6 and 5 — Presentation, session</td><td>Encoding and encryption of the exchange, for example by TLS.</td><td>No</td></tr>
<tr><td>4 — Transport</td><td>Delivery of the message, for example by TCP or QUIC.</td><td>No</td></tr>
<tr><td>3 to 1 — Network, data link, physical</td><td>Routing and transmission.</td><td>No</td></tr>
</table>
<h4>F.2 Integration points</h4>
<p>On the agent side, the ATL function is the last step before the HTTP client sends the request: it receives the request that the agent intends to make and returns it with the fields of Clause 6 added (see Figure F.1).</p>
<p>On the relying-party side there are two possible points, which do different work:</p>
<ol class="alpha">
<li><b>at the edge</b>, before the application: steps 1 to 5 of 8.1. A verifier there knows the method and the address but not what the request does. It can establish level L1, refuse what is malformed, expired or revoked, and pass the result on. It cannot verify a mandate against an action it does not understand;</li>
<li><b>in the application or the tool</b>, once the request is parsed: steps 6 to 10. Only there is it known that a request is a payment and which field holds its amount, including when every request goes to one address, as with GraphQL or MCP.</li>
</ol>
<p>A relying party may perform all ten steps in the application. It shall not perform steps 6 to 10 at a point that cannot classify the action (see 5.4). The relying party supplies what ATL cannot supply for it: its policy (see 7.2), its own qualification of the action, and the record of the use of mandates.</p>
<p class="note"><b>NOTE</b> — The reference implementations published with this draft include a verifier for the edge, which performs steps 1 to 5 only, passes levels L0 and L1 to the application with the result of its verification, and gives the same results as the full verifier on those steps for every test vector.</p>
<figure>{{FIG:path}}<figcaption>Figure F.1 — Path of a request and integration points</figcaption></figure>
<h4>F.3 Intermediaries and transport security</h4>
<p>Proxies, load balancers, content delivery networks and TLS termination points need no modification, on one condition: the relying party verifies the signature against its public address, taken from its own configuration (see 6.3), and not against the address at which its back end receives the request, which such intermediaries commonly change. An intermediary that alters the method, the content or the ATL fields invalidates the signature, and the request is then refused (see 7.3).</p>
<p>ATL and transport security are complementary. Transport security protects each hop and provides confidentiality. The ATL signature protects the covered components from the agent to the relying party across all hops, and provides no confidentiality: the header travels in clear within the HTTP message.</p>
<h4>F.4 Other application protocols</h4>
<p>The same placement applies to any application protocol to which ATL is bound (see 6.6 and Annex G): the ATL function sits between the logic of the agent or of the service and the protocol that carries the message.</p>

<h2 class="annex" data-toc="Annex G (informative) — Related work and binding to MCP"><span>Annex G</span><span>(informative)</span><span>Related work and binding to MCP</span></h2>
<h4>G.1 Related work</h4>
<p>Several specifications address parts of the same problem. ATL is intended to compose with them. Table G.1 states the relation as understood at the date of this draft; several of these documents are work in progress and may have changed.</p>
<div class="cap">Table G.1 — Relation to related specifications</div>
<table class="t">
<tr><th style="width:27%">Work</th><th style="width:33%">What it addresses</th><th>Relation to ATL</th></tr>
<tr><td>Signed automated traffic at the IETF [B28]</td><td>Which operator’s software sent a request, by HTTP Message Signatures.</td><td>Covers level L1. ATL may accept such a signature as L1 (see 7.3) and adds, above it, the mandate, the intent and the receipt, which that work leaves out of scope.</td></tr>
<tr><td>Identity of AI workloads at the IETF [B29]</td><td>Credentials of agents as workloads, inside and between organizations, composed from existing standards.</td><td>Complementary. It concerns an organization’s own agents; ATL concerns an agent acting towards a third party on behalf of a person.</td></tr>
<tr><td>Attenuated delegation for agents [B30]</td><td>Delegation that narrows at each hop, carried in an HTTP field.</td><td>Overlaps with 5.3. Convergence should be sought before either is final.</td></tr>
<tr><td>Transparency services [B26] and their profile for agent actions [B31]</td><td>Signed statements, registration and receipts of inclusion.</td><td>Candidate form for the receipts and logs of 5.5 and 8.3 (see Annex D).</td></tr>
<tr><td>Selective disclosure for JWTs [B25]</td><td>Disclosing some claims of a token and not others.</td><td>Candidate for the proof of 9.2. It does not by itself give unlinkability.</td></tr>
<tr><td>Authorization in MCP [B20]</td><td>Access of a client to a tool server, by OAuth.</td><td>Complementary. It authorizes the client; ATL carries the mandate of the person and the limits of the action.</td></tr>
<tr><td>Remote attestation [B7] and anonymous tokens [B8]</td><td>Evidence about the software that runs, and tokens that prove a property without identifying their holder.</td><td>Candidates for the attestation of an agent’s environment and for the proof of 9.2.</td></tr>
<tr><td>Management and regulation of AI systems [B13], [B15], [B16]</td><td>How an organization governs the AI systems it operates.</td><td>Context for the audit required at L4 (see Table 3). ATL records actions; it does not assess a system.</td></tr>
<tr><td>Payment-network protocols for agents</td><td>Mandates and signatures for card payments.</td><td>ATL does not replace them for card payments. It addresses actions outside payment, and the same principles.</td></tr>
</table>
<h4>G.2 Binding to MCP</h4>
<p>This subclause is informative. It is implemented in the reference implementations and checked by the test vectors <code>mcp-vectors.json</code> and <code>jcs-vectors.json</code> published with this draft. It may change with comments and with the Model Context Protocol itself.</p>
<p>In a tool call of the Model Context Protocol, the ATL information is carried in the field <code>_meta</code> of the parameters, under the key <code>agentTrust</code>, as a JSON object with these members: <code>atlVersion</code>, <code>agentId</code>, <code>operator</code> or <code>operatorDigest</code>, <code>principal</code>, <code>mandate</code>, <code>intent</code>, <code>provenance</code>, <code>trustLevel</code>, <code>created</code>, <code>expires</code>, <code>nonce</code>, <code>argumentsDigest</code> and <code>signature</code>.</p>
<p>The member <code>argumentsDigest</code> is the SHA-256 digest of the arguments of the call, serialized as specified in RFC 8785 [B33]; a call without arguments is digested as the empty object <code>{}</code>. The member <code>signature</code> is the Ed25519 signature, by the agent’s key, of the same serialization applied to one object with the members <code>method</code> (the value <code>tools/call</code>), <code>tool</code> (the name of the tool), <code>audience</code> (the origin of the server, <i>scheme</i>://<i>host</i>[:<i>port</i>]) and every other member of <code>agentTrust</code>. The origin of the server takes the place of <code>@target-uri</code> and shall be taken from the server’s own configuration (see 6.3). The name of the tool is what the server classifies under 5.4.</p>
<p>The members <code>operatorDigest</code>, <code>argumentsDigest</code> and <code>signature</code>, and each element of <code>provenance</code>, are encoded in base64url without padding. Tokens are carried as their compact serialization, <code>intent</code> as the verb alone, and <code>trustLevel</code>, <code>created</code> and <code>expires</code> as integers. The rules of 6.4 apply to <code>created</code>, <code>expires</code> and <code>nonce</code>; the exception of 6.4 for safe requests does not apply, a tool call not being known to be safe.</p>
<pre>{ "jsonrpc": "2.0", "id": "req-4821", "method": "tools/call",
  "params": {
    "name": "book_hotel_room",
    "arguments": { "city": "Lyon", "max_rate_eur": 280, "nights": 1 },
    "_meta": { "agentTrust": {
      "atlVersion": "0.3", "agentId": "did:key:z6Mk…",
      "operatorDigest": "…", "principal": "eyJ…", "mandate": "eyJ…",
      "intent": "book", "provenance": [ "…" ], "trustLevel": 2,
      "created": 1796115600, "expires": 1796115660, "nonce": "m9xT4LpAk7Q2",
      "argumentsDigest": "…", "signature": "…" } } } }</pre>
<p>The verification is that of Clause 8, performed by the tool server, which is the point that knows what the tool does. A server that refuses a call answers with the JSON-RPC error code <code>-32001</code> and the message <code>refused</code>, or <code>confirmation-required</code> when the decision is to suspend; when the level presented is insufficient, the member <code>requiredLevel</code> of <code>data</code> states the level required, in place of the field <code>Agent-Trust-Required</code>. A server that accepts returns the receipt of 8.3 in <code>result._meta.agentTrustReceipt</code>, in place of the field <code>Agent-Trust-Receipt</code>.</p>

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
<p>[B24] W3C Recommendation, <i>Verifiable Credentials Data Model v2.0</i>, 15 May 2025.</p>
<p>[B25] IETF RFC 9901, <i>Selective Disclosure for JSON Web Tokens</i>, November 2025.</p>
<p>[B26] IETF RFC 9943, <i>An Architecture for Trustworthy and Transparent Digital Supply Chains</i>, June 2026.</p>
<p>[B27] W3C Recommendation, <i>Bitstring Status List v1.0</i>.</p>
<p>[B28] IETF Internet-Draft draft-ietf-webbotauth-httpsig-protocol-01, <i>HTTP Message Signatures for automated traffic</i>, October 2026. Work in progress.</p>
<p>[B29] IETF Internet-Draft draft-ietf-wimse-aims-01, <i>AI Identity Management System</i>, November 2026. Work in progress.</p>
<p>[B30] IETF Internet-Draft draft-hamr-oauth-agent-delegation-04, <i>An Attenuated Delegation Profile for Automated Agents</i>, November 2026. Work in progress; individual submission.</p>
<p>[B31] IETF Internet-Draft draft-noa-scitt-ai-agent-receipt-01, <i>A SCITT Profile for AI-Agent Action Receipts</i>, August 2026. Work in progress; individual submission.</p>
<p>[B32] IETF RFC 8392, <i>CBOR Web Token (CWT)</i>, May 2018; IETF RFC 9052, <i>CBOR Object Signing and Encryption (COSE): Structures and Process</i>, August 2022.</p>
<p>[B33] IETF RFC 8785, <i>JSON Canonicalization Scheme (JCS)</i>, June 2020.</p>
</div>
`,
};
