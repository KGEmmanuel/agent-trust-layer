// ATL agent library: builds the Agent-Trust header and signs the request (specification, clause 6).
import { randomBytes } from 'node:crypto';
import { sign, sha256 } from '../core/keys.js';
import { serializeDictionary, serializeInnerList, tokenOrString } from '../core/sf.js';
import { contentDigest, normalizeHeaders, signatureBase } from '../core/httpsig.js';
import { MCP_METHOD, argumentsDigest, mcpSigningInput, b64u } from '../core/mcp.js';

export const ATL_VERSION = '0.3';
export const MAX_VALIDITY = 300;
/** A sender keeps the header under this size, and never sends more than twice this (specification 6.1). */
export const HEADER_BUDGET = 4096;

/**
 * identity: from core/keys.js (the agent's key; use `pairwiseIdentity` for an agent that works for one person).
 * operator: string from core/issue.js `operatorBundle`.
 */
export function createAgent({ identity, operator }) {
  if (!identity?.privateKey) throw new Error('an agent needs an identity with a private key');
  if (typeof operator !== 'string' || !operator) throw new Error('an agent needs its operator attestation bundle');
  const operatorDigest = sha256(operator);

  /**
   * request: { method, url (absolute), headers?, body? }
   * options:
   *   level (1-4), intent { verb, params? }, mandate (token), principal (token)
   *   provenance       one digest or a list of digests of the records this request follows from (5.5)
   *   operatorByDigest send only the digest of the operator bundle; the relying party must already hold the bundle
   *   mandateByDigest, principalByDigest  the same for the mandate and for the principal proof (proposed for Draft 0.5,
   *                    spec/proposals/0.5-by-digest.md): pass the tokens as usual, their digests are sent instead
   *   idempotencyKey   sent and signed as the Idempotency-Key field
   *   now (seconds), ttl (seconds, at most 300), nonce
   * Returns a copy of the request with the ATL headers added.
   */
  function signRequest(request, options = {}) {
    const { level = 1, mandate, principal, provenance, operatorByDigest = false, mandateByDigest = false, principalByDigest = false, idempotencyKey } = options;
    // An intent is a verb, or { verb, params }, as for tool calls.
    const intent = typeof options.intent === 'string' ? { verb: options.intent } : options.intent;
    const now = options.now ?? Math.floor(Date.now() / 1000);
    const ttl = options.ttl ?? 60;
    if (!Number.isInteger(level) || level < 1 || level > 4) throw new Error('level must be an integer from 1 to 4');
    if (ttl <= 0 || ttl > MAX_VALIDITY) throw new Error(`ttl must be between 1 and ${MAX_VALIDITY} seconds (6.4)`);
    if (level >= 2 && !(mandate && principal && intent)) throw new Error('level 2 and above needs a mandate, a principal proof and an intent (Table 2)');
    if (!/^https?:\/\/[^\s]+$/.test(request.url)) throw new Error('request.url must be an absolute http(s) URI');

    const members = [['atl-version', { value: ATL_VERSION }], ['agent-id', { value: identity.did }]];
    members.push(operatorByDigest ? ['operator-digest', { value: operatorDigest }] : ['operator', { value: operator }]);
    // By digest (proposed for Draft 0.5): the relying party must already hold the value, from an earlier request that
    // carried it inline. If the request is refused, send it once more with the values inline.
    if (principal) members.push(principalByDigest ? ['principal-digest', { value: sha256(principal) }] : ['principal', { value: principal }]);
    if (mandate) members.push(mandateByDigest ? ['mandate-digest', { value: sha256(mandate) }] : ['mandate', { value: mandate }]);
    if (intent) {
      const params = Object.fromEntries(Object.entries(intent.params ?? {}).map(([k, v]) => [k, typeof v === 'string' ? tokenOrString(v) : v]));
      members.push(['intent', { value: { token: intent.verb }, params }]);
    }
    const parents = provenance == null ? [] : (Array.isArray(provenance) ? provenance : [provenance]);
    if (parents.length) members.push(['provenance', { items: parents.map((p) => ({ value: Buffer.from(p) })) }]);
    members.push(['trust-level', { value: level }]);

    const body = request.body == null ? null : Buffer.from(request.body);
    const headers = normalizeHeaders(request.headers);
    headers['agent-trust'] = serializeDictionary(members);
    if (headers['agent-trust'].length > 2 * HEADER_BUDGET) throw new Error(`the Agent-Trust field is ${headers['agent-trust'].length} octets; the limit is ${2 * HEADER_BUDGET} (6.1). Send the operator by digest, or shorten the mandate chain`);
    const components = ['@method', '@target-uri'];
    if (body && body.length) { headers['content-digest'] = contentDigest(body); components.push('content-digest'); }
    if (idempotencyKey) { headers['idempotency-key'] = `"${String(idempotencyKey).replace(/[\\"]/g, '')}"`; components.push('idempotency-key'); }
    components.push('agent-trust');

    const paramsRaw = serializeInnerList(components.map((c) => ({ value: c })), {
      created: now, expires: now + ttl, nonce: options.nonce ?? randomBytes(12).toString('base64url'),
      keyid: identity.keyId, alg: 'ed25519', tag: 'atl',
    });
    const base = signatureBase({ method: request.method, targetUri: request.url, headers, components, paramsRaw });
    headers['signature-input'] = `atl=${paramsRaw}`;
    headers['signature'] = `atl=:${sign(identity.privateKey, base).toString('base64')}:`;
    return { method: request.method, url: request.url, headers, body };
  }

  /**
   * A signed MCP "tools/call" request (specification, Annex G).
   * call: { server (origin of the MCP server), name, arguments?, id? }
   * options: as signRequest, except that intent is a verb string or { verb }.
   * Returns the JSON-RPC request object, ready to send.
   */
  function signToolCall(call, options = {}) {
    const { level = 1, mandate, principal, provenance, operatorByDigest = false, mandateByDigest = false, principalByDigest = false } = options;
    const intent = typeof options.intent === 'string' ? options.intent : options.intent?.verb;
    const now = options.now ?? Math.floor(Date.now() / 1000);
    const ttl = options.ttl ?? 60;
    if (!Number.isInteger(level) || level < 1 || level > 4) throw new Error('level must be an integer from 1 to 4');
    if (ttl <= 0 || ttl > MAX_VALIDITY) throw new Error(`ttl must be between 1 and ${MAX_VALIDITY} seconds (6.4)`);
    if (level >= 2 && !(mandate && principal && intent)) throw new Error('level 2 and above needs a mandate, a principal proof and an intent (Table 2)');
    if (!/^https?:\/\/[^/\s]+$/.test(call.server ?? '')) throw new Error('call.server must be the origin of the MCP server, scheme://host[:port]');
    if (typeof call.name !== 'string' || !call.name) throw new Error('call.name is the name of the tool');
    const args = call.arguments ?? {};
    const parents = provenance == null ? [] : (Array.isArray(provenance) ? provenance : [provenance]);
    const agentTrust = {
      atlVersion: ATL_VERSION, agentId: identity.did,
      ...(operatorByDigest ? { operatorDigest: b64u(operatorDigest) } : { operator }),
      ...(principal ? (principalByDigest ? { principalDigest: b64u(sha256(principal)) } : { principal }) : {}),
      ...(mandate ? (mandateByDigest ? { mandateDigest: b64u(sha256(mandate)) } : { mandate }) : {}), ...(intent ? { intent } : {}),
      ...(parents.length ? { provenance: parents.map(b64u) } : {}),
      trustLevel: level, created: now, expires: now + ttl, nonce: options.nonce ?? randomBytes(12).toString('base64url'),
      argumentsDigest: argumentsDigest(args),
    };
    if (JSON.stringify(agentTrust).length > 2 * HEADER_BUDGET) throw new Error(`the agentTrust object exceeds ${2 * HEADER_BUDGET} octets (Annex G)`);
    agentTrust.signature = b64u(sign(identity.privateKey, mcpSigningInput({ tool: call.name, audience: call.server, agentTrust })));
    return { jsonrpc: '2.0', id: call.id ?? randomBytes(6).toString('hex'), method: MCP_METHOD, params: { name: call.name, arguments: args, _meta: { agentTrust } } };
  }

  return { did: identity.did, jkt: identity.jkt, operatorDigest, signRequest, signToolCall };
}

/** Reads the receipt that an MCP server returned in result._meta.agentTrustReceipt. */
export const receiptFromToolResult = (response) => response?.result?._meta?.agentTrustReceipt ?? null;

/**
 * Reads the hint a relying party gives when it refused a request because it does not hold a value sent by digest
 * (proposed for Draft 0.5): the members to send inline, among 'operator', 'mandate' and 'principal', or null.
 * Pass the response headers of an HTTP request, or the JSON-RPC response of a tool call. Anything that is not exactly
 * a list of those three names is ignored: the hint comes from the other side and decides nothing but what to resend.
 */
export function inlineFromResponse(response) {
  const known = ['operator', 'mandate', 'principal'];
  let names;
  if (response && typeof response === 'object' && response.error && typeof response.error === 'object') names = response.error.data?.inline;
  else { const v = normalizeHeaders(typeof response?.entries === 'function' ? Object.fromEntries(response.entries()) : response ?? {})['agent-trust-inline']; names = typeof v === 'string' ? v.split(',').map((x) => x.trim()) : null; }
  if (!Array.isArray(names) || names.length === 0 || names.length > known.length || !names.every((x) => known.includes(x)) || new Set(names).size !== names.length) return null;
  return names;
}

/**
 * The signing options for the one retry after such a refusal: the same options, with the members the relying party
 * asked for sent inline. With no hint (null), everything is sent inline: the blind retry of clause 6.2.
 */
export function withInline(options = {}, inline = null) {
  const all = inline == null;
  return { ...options, ...(all || inline.includes('operator') ? { operatorByDigest: false } : {}), ...(all || inline.includes('mandate') ? { mandateByDigest: false } : {}), ...(all || inline.includes('principal') ? { principalByDigest: false } : {}) };
}

/** Reads the receipt returned by a relying party. Its SHA-256 goes in `provenance` of the next request (5.5, 8.3). */
export function receiptFromResponse(headers) {
  const v = normalizeHeaders(headers)['agent-trust-receipt'];
  const m = v && /^"([A-Za-z0-9_.-]+)"$/.exec(v);
  return m ? m[1] : null;
}
