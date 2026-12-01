// Text of ATL-0001 Draft 0.3, English, for the regions that changed from Draft 0.2. Applied by d03-apply.cjs.
module.exports = {
  file: 'en.js',
  meta: [
    ["file: 'Layer8_Agent_Trust_Layer_Specification_D0.2_EN.pdf'", "file: 'Layer8_Agent_Trust_Layer_Specification_D0.3_EN.pdf'"],
    ["title: 'ATL-0001 Draft 0.2 — Layer 8: Agent Trust Layer'", "title: 'ATL-0001 Draft 0.3 — Layer 8: Agent Trust Layer'"],
    ["desig: 'ATL-0001/D0.2, December 2026'", "desig: 'ATL-0001/D0.3, December 2026'"],
    ["['Request 1', 'signed by the agent', 'provenance = d0']", "['Request 1', 'signed by the agent', 'provenance = (d0)']"],
    ["['Request 2', 'signed by the agent', 'provenance = d1']", "['Request 2', 'signed by the agent', 'provenance = (d1, …)']"],
    ["<div><b>ATL-0001</b><br>Draft 0.2</div>", "<div><b>ATL-0001</b><br>Draft 0.3</div>"],
    ["Supersedes version 0.1</span>", "Supersedes Draft 0.2</span>"],
    ["(ATL-0001/D0.2 FR)", "(ATL-0001/D0.3 FR)"],
  ],
  abbreviations: `<tr><td>JWK</td><td>JSON Web Key</td></tr>
<tr><td>JWT</td><td>JSON Web Token</td></tr>
`,
  abbreviationsBefore: '<tr><td>MCP</td>',
  fm: `<section class="fm">
  <div class="blk"><h4>Abstract</h4>
  <p>The Internet protocol suite and the OSI reference model carry data between machines; they do not distinguish a person from a script or from an autonomous artificial intelligence (AI) agent, and they offer no means of verifying that an automated action was authorized by an accountable party. This document specifies the Agent Trust Layer (ATL), a trust function positioned above the application layer. ATL attaches to each agent request a signed trust header carrying an agent identity, a delegated mandate, a declared intent and links to a provenance graph. A mandate is bound to the key of the agent and to a single relying party, and states how many times, or up to what total, it may be used. The document defines five trust levels (L0 to L4), the format of tokens, a verification procedure that opens no network connection, privacy and security requirements, and conformance classes for agents, operators, relying parties, trust anchors and transparency logs. ATL is designed to be open, royalty-free, free of any single root of authority, backward compatible, incrementally deployable and privacy-preserving by default, and to compose with existing work on signed automated traffic instead of replacing it.</p></div>
  <div class="blk kw"><h4>Keywords</h4>
  <p>agent identity; AI agent; accountability; delegated authority; double spending; intent declaration; JSON Web Token; key binding; layer 8; mandate; privacy; provenance; selective disclosure; transparency log; trust level</p></div>
  <div class="notice"><h4>Notice</h4>
  <p>This draft is published for discussion. It may change substantially or be withdrawn. Conformance claims against a draft are meaningful only when they cite its exact designation (ATL-0001/D0.3). Draft 0.3 is not wire-compatible with Draft 0.2.</p>
  <p>The text and figures of this specification are licensed under the Creative Commons Attribution 4.0 International licence (CC BY 4.0). The specification is intended to be implementable without patent licence or royalty (see 4.4, principle P1). <b>The patent commitment that gives effect to this intention is not yet in force.</b> The steward intends to make it under the Open Web Foundation Final Specification Agreement (OWFa 1.0); that agreement has not been executed at the date of this draft, and nothing in this document is a patent grant.</p>
  <p style="margin:0">Statements about the capabilities of cited third-party specifications are informative. In case of discrepancy, the cited specification prevails. Internet-Drafts are cited as work in progress.</p></div>
</section>
`,
  foreword: `<h2 class="front">Foreword</h2>
<p>Draft 0.2 restated the Agent Trust Layer in the form customary for technical standards. It was then examined clause by clause against its own requirements and against work in progress elsewhere. That examination found contradictions and gaps, which this Draft 0.3 corrects. The drafting follows the structure and verbal forms of the ISO/IEC Directives, Part 2, and the presentation conventions of the IEEE SA Standards Style Manual [B23], without claiming the status of a document of either organization.</p>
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
<p>Annex E lists the changes clause by clause. Annex G places ATL among related specifications and gives a provisional binding to the Model Context Protocol.</p>

`,
  clause2: `<h2><span class="num">2</span> Normative references</h2>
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

`,
  clause5: `<h3><span class="num">5.2</span> Agent identity document (AID)</h3>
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
<li>the limits applicable to each intent, including where relevant a maximum amount and its currency;</li>
<li>the audience (<code>aud</code>): exactly one relying party, designated by its origin;</li>
<li>a validity period with a start (<code>nbf</code>) and an end (<code>exp</code>);</li>
<li>a unique identifier (<code>jti</code>);</li>
<li>the way it may be used (<code>use</code>): <code>single</code>, <code>budget</code> or <code>repeat</code>;</li>
<li>the maximum depth of sub-delegation. When this term is absent, the depth is zero.</li>
</ol>
<p>The principle of least privilege [B17] applies: whatever a mandate does not authorize is forbidden. A relying party shall refuse an action that falls outside any term of the mandate presented, and shall refuse a mandate whose <code>cnf.jkt</code> is not the thumbprint of the key that signed the request.</p>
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
<p>An agent may issue a derived mandate to a sub-agent only if the remaining depth of sub-delegation is greater than zero. A derived mandate shall be signed with the key to which its parent is bound, shall carry its parent, and shall name the same relying party. Every term of a derived mandate shall be equal to or narrower than the corresponding term of its parent, its way of use included (<code>single</code> is narrower than <code>budget</code>, which is narrower than <code>repeat</code>), and its depth shall be strictly smaller. A relying party shall verify the complete chain of derivation up to the mandate signed by the principal, and shall apply the consumption of an accepted action to every mandate of the chain.</p>
<p class="note"><b>EXAMPLE</b> — “May book one flight of up to USD 800 with this airline; valid for 48 hours.” Three airlines require three mandates.</p>
<p class="note"><b>NOTE 3</b> — The model is that of scope-restricted OAuth 2.0 access tokens [B2], token exchange [B3], rich authorization requests [B4], proof of possession [B5] and attenuable bearer credentials [B19]. An attenuated delegation profile for agents is being drafted at the IETF [B30].</p>

<h3><span class="num">5.4</span> Intent declaration</h3>
<p>Each request for a sensitive action shall carry an intent. An intent consists of a verb and optional parameters qualifying its object. The verb is either taken from the ATL intent registry (see Annex B), or an identifier of an operation of the relying party containing at least one full stop, such as a reversed domain name followed by the name of the operation.</p>
<p>The relying party shall verify the following three-way consistency and shall refuse the request if any of the conditions fails:</p>
<ol class="alpha">
<li>the declared intent is within the scope of the mandate;</li>
<li>the action actually requested, as the relying party itself classifies it, corresponds to the declared intent;</li>
<li>the parameters of the action, taken from the request as the application parses it, are within the limits of the mandate.</li>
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

`,
  clause6: `<h2 class="pb"><span class="num">6</span> ATL header</h2>
<h3><span class="num">6.1</span> General</h3>
<p>ATL information travels in a signed header added to application-layer requests. This clause specifies the HTTP binding. In HTTP, the header is the field <code>Agent-Trust</code>, whose value shall be a Dictionary as defined in RFC 9651. A request without this field is at trust level L0, subject to 7.3.</p>
<p>A sender should keep the <code>Agent-Trust</code> field within 4 096 octets and shall not send one of more than 8 192 octets. A relying party shall refuse a field of more than 8 192 octets.</p>
<p class="note"><b>NOTE</b> — Servers and intermediaries commonly refuse requests whose header fields exceed a few thousand octets, and do so before any application code runs. The operator attestation is the largest member; sending it by digest (see Table 2) keeps a request with a mandate well within the budget.</p>

<h3><span class="num">6.2</span> Members</h3>
<p>The members of the dictionary are specified in Table 2. A sender shall not include a member twice. A relying party shall ignore members it does not recognize, unless the version of the specification states otherwise.</p>
<div class="cap">Table 2 — Members of the ATL header</div>
<table class="t">
<tr><th style="width:18%">Member</th><th style="width:16%">Type (RFC 9651)</th><th>Content</th><th style="width:19%">Presence</th></tr>
<tr><td><code>atl-version</code></td><td>String</td><td>Version of this specification (for this draft, “0.3”).</td><td>Required</td></tr>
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
<p>The same information model may be bound to other application protocols, such as MCP [B20], electronic mail and message-oriented interfaces. A binding shall preserve the members of Table 2, shall sign the equivalent of the components listed in 6.3, and shall provide the freshness guarantees of 6.4. Annex G gives a provisional binding to MCP. Other bindings are outside the scope of this draft.</p>

`,
  clause7add: `<p>A relying party may treat as level L1 a request that carries no <code>Agent-Trust</code> field but is signed in accordance with the IETF work on signed automated traffic [B28], with a key that the relying party has registered. Such a request identifies the agent and its operator; it carries no mandate and shall not be treated as L2 or above. A relying party that has not chosen to do so shall treat such a request as L0.</p>`,
  clause8: `<h2><span class="num">8</span> Verification procedure</h2>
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

`,
  clause9: `<h2 class="pb"><span class="num">9</span> Privacy considerations</h2>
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

`,
  clause10: `<h2><span class="num">10</span> Security considerations</h2>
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

`,
  clause11: `<h2><span class="num">11</span> Conformance</h2>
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

`,
  annexA: `<h2 class="annex" data-toc="Annex A (informative) — Worked example"><span>Annex A</span><span>(informative)</span><span>Worked example</span></h2>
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

`,
  annexB: `<h2 class="annex" data-toc="Annex B (informative) — Initial intent vocabulary"><span>Annex B</span><span>(informative)</span><span>Initial intent vocabulary</span></h2>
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

`,
  annexD: `<h2 class="annex" data-toc="Annex D (informative) — Limitations and open issues"><span>Annex D</span><span>(informative)</span><span>Limitations and open issues</span></h2>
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
<li><b>Binding to MCP.</b> The binding of Annex G is provisional and has not been implemented.</li>
<li><b>Patent commitment.</b> It is not in force (see the Notice).</li>
</ol>

<h2 class="annex" data-toc="Annex E (informative) — Changes from Draft 0.2"><span>Annex E</span><span>(informative)</span><span>Changes from Draft 0.2</span></h2>
<p>Table E.1 lists the changes. Draft 0.3 is not wire-compatible with Draft 0.2: the version member, the form of tokens and several members of the header differ.</p>
<div class="cap">Table E.1 — Changes from Draft 0.2</div>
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
<tr><td>Annex G</td><td>—</td><td>New: related work; provisional MCP binding.</td></tr>
</table>

`,
  annexF: `<h2 class="annex" data-toc="Annex F (informative) — Integration with the network stack"><span>Annex F</span><span>(informative)</span><span>Integration with the network stack</span></h2>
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
<figure>{{FIG:path}}<figcaption>Figure F.1 — Path of a request and integration points</figcaption></figure>
<h4>F.3 Intermediaries and transport security</h4>
<p>Proxies, load balancers, content delivery networks and TLS termination points need no modification, on one condition: the relying party verifies the signature against its public address, taken from its own configuration (see 6.3), and not against the address at which its back end receives the request, which such intermediaries commonly change. An intermediary that alters the method, the content or the ATL fields invalidates the signature, and the request is then refused (see 7.3).</p>
<p>ATL and transport security are complementary. Transport security protects each hop and provides confidentiality. The ATL signature protects the covered components from the agent to the relying party across all hops, and provides no confidentiality: the header travels in clear within the HTTP message.</p>
<h4>F.4 Other application protocols</h4>
<p>The same placement applies to any application protocol to which ATL is bound (see 6.6 and Annex G): the ATL function sits between the logic of the agent or of the service and the protocol that carries the message.</p>

`,
  annexG: `<h2 class="annex" data-toc="Annex G (informative) — Related work and provisional MCP binding"><span>Annex G</span><span>(informative)</span><span>Related work and provisional MCP binding</span></h2>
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
<h4>G.2 Provisional binding to MCP</h4>
<p>This subclause is provisional. It has not been implemented and is given to gather comments.</p>
<p>In a tool call of the Model Context Protocol, the ATL information is carried in the field <code>_meta</code> of the parameters, under the key <code>agentTrust</code>, as a JSON object with these members: <code>atlVersion</code>, <code>agentId</code>, <code>operator</code> or <code>operatorDigest</code>, <code>principal</code>, <code>mandate</code>, <code>intent</code>, <code>provenance</code>, <code>trustLevel</code>, <code>created</code>, <code>expires</code>, <code>nonce</code>, <code>argumentsDigest</code> and <code>signature</code>.</p>
<p>The member <code>argumentsDigest</code> is the SHA-256 digest of the arguments of the call, serialized as specified in RFC 8785 [B33]. The member <code>signature</code> is the Ed25519 signature, by the agent’s key, of the same serialization applied to an object containing the method, the name of the tool, the origin of the server and every other member of <code>agentTrust</code>. The origin of the server takes the place of <code>@target-uri</code>, and the name of the tool is what the server classifies under 5.4.</p>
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
<p>The verification is that of Clause 8, performed by the tool server, which is the point that knows what the tool does.</p>

`,
  bibliographyAdd: `<p>[B24] W3C Recommendation, <i>Verifiable Credentials Data Model v2.0</i>, 15 May 2025.</p>
<p>[B25] IETF RFC 9901, <i>Selective Disclosure for JSON Web Tokens</i>, November 2025.</p>
<p>[B26] IETF RFC 9943, <i>An Architecture for Trustworthy and Transparent Digital Supply Chains</i>, June 2026.</p>
<p>[B27] W3C Recommendation, <i>Bitstring Status List v1.0</i>.</p>
<p>[B28] IETF Internet-Draft draft-ietf-webbotauth-httpsig-protocol-01, <i>HTTP Message Signatures for automated traffic</i>, October 2026. Work in progress.</p>
<p>[B29] IETF Internet-Draft draft-ietf-wimse-aims-01, <i>AI Identity Management System</i>, November 2026. Work in progress.</p>
<p>[B30] IETF Internet-Draft draft-hamr-oauth-agent-delegation-04, <i>An Attenuated Delegation Profile for Automated Agents</i>, November 2026. Work in progress; individual submission.</p>
<p>[B31] IETF Internet-Draft draft-noa-scitt-ai-agent-receipt-01, <i>A SCITT Profile for AI-Agent Action Receipts</i>, August 2026. Work in progress; individual submission.</p>
<p>[B32] IETF RFC 8392, <i>CBOR Web Token (CWT)</i>, May 2018; IETF RFC 9052, <i>CBOR Object Signing and Encryption (COSE): Structures and Process</i>, August 2022.</p>
<p>[B33] IETF RFC 8785, <i>JSON Canonicalization Scheme (JCS)</i>, June 2020.</p>
`,
};
