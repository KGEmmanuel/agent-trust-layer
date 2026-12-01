// ATL agent library: builds the Agent-Trust header and signs the request (specification, clause 6).
import { randomBytes } from 'node:crypto';
import { sign, sha256 } from '../core/keys.js';
import { serializeDictionary, serializeInnerList, tokenOrString } from '../core/sf.js';
import { contentDigest, normalizeHeaders, signatureBase } from '../core/httpsig.js';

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
   *   idempotencyKey   sent and signed as the Idempotency-Key field
   *   now (seconds), ttl (seconds, at most 300), nonce
   * Returns a copy of the request with the ATL headers added.
   */
  function signRequest(request, options = {}) {
    const { level = 1, intent, mandate, principal, provenance, operatorByDigest = false, idempotencyKey } = options;
    const now = options.now ?? Math.floor(Date.now() / 1000);
    const ttl = options.ttl ?? 60;
    if (!Number.isInteger(level) || level < 1 || level > 4) throw new Error('level must be an integer from 1 to 4');
    if (ttl <= 0 || ttl > MAX_VALIDITY) throw new Error(`ttl must be between 1 and ${MAX_VALIDITY} seconds (6.4)`);
    if (level >= 2 && !(mandate && principal && intent)) throw new Error('level 2 and above needs a mandate, a principal proof and an intent (Table 2)');
    if (!/^https?:\/\/[^\s]+$/.test(request.url)) throw new Error('request.url must be an absolute http(s) URI');

    const members = [['atl-version', { value: ATL_VERSION }], ['agent-id', { value: identity.did }]];
    members.push(operatorByDigest ? ['operator-digest', { value: operatorDigest }] : ['operator', { value: operator }]);
    if (principal) members.push(['principal', { value: principal }]);
    if (mandate) members.push(['mandate', { value: mandate }]);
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

  return { did: identity.did, jkt: identity.jkt, operatorDigest, signRequest };
}

/** Reads the receipt returned by a relying party. Its SHA-256 goes in `provenance` of the next request (5.5, 8.3). */
export function receiptFromResponse(headers) {
  const v = normalizeHeaders(headers)['agent-trust-receipt'];
  const m = v && /^"([A-Za-z0-9_.-]+)"$/.exec(v);
  return m ? m[1] : null;
}
