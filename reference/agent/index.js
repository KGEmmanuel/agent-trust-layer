// ATL agent library: builds the Agent-Trust header and signs the request (specification, clause 6).
import { randomBytes } from 'node:crypto';
import { sign } from '../core/keys.js';
import { serializeDictionary, serializeInnerList, tokenOrString } from '../core/sf.js';
import { contentDigest, normalizeHeaders, signatureBase } from '../core/httpsig.js';

export const ATL_VERSION = '0.2';
export const MAX_VALIDITY = 300;

/**
 * identity: from core/keys.js (the agent's AID key).
 * operator: Buffer from core/issue.js `operatorBundle`.
 */
export function createAgent({ identity, operator }) {
  if (!identity?.privateKey) throw new Error('an agent needs an identity with a private key');
  if (!Buffer.isBuffer(operator)) throw new Error('an agent needs its operator attestation bundle');

  /**
   * request: { method, url (absolute), headers?, body? }
   * options: level (1-4), intent { verb, params? }, mandate (token), principal (token), provenance (Buffer),
   *          now (seconds), ttl (seconds, at most 300), nonce.
   * Returns a copy of the request with the ATL headers added.
   */
  function signRequest(request, options = {}) {
    const { level = 1, intent, mandate, principal, provenance } = options;
    const now = options.now ?? Math.floor(Date.now() / 1000);
    const ttl = options.ttl ?? 60;
    if (!Number.isInteger(level) || level < 1 || level > 4) throw new Error('level must be an integer from 1 to 4');
    if (ttl <= 0 || ttl > MAX_VALIDITY) throw new Error(`ttl must be between 1 and ${MAX_VALIDITY} seconds (6.4)`);
    if (level >= 2 && !(mandate && principal && intent)) throw new Error('level 2 and above needs a mandate, a principal proof and an intent (Table 2)');
    if (!/^https?:\/\/[^\s]+$/.test(request.url)) throw new Error('request.url must be an absolute http(s) URI');

    const members = [
      ['atl-version', { value: ATL_VERSION }],
      ['agent-id', { value: identity.did }],
      ['operator', { value: operator }],
    ];
    if (principal) members.push(['principal', { value: Buffer.from(principal) }]);
    if (mandate) members.push(['mandate', { value: Buffer.from(mandate) }]);
    if (intent) {
      const params = Object.fromEntries(Object.entries(intent.params ?? {}).map(([k, v]) => [k, typeof v === 'string' ? tokenOrString(v) : v]));
      members.push(['intent', { value: { token: intent.verb }, params }]);
    }
    if (provenance) members.push(['provenance', { value: provenance }]);
    members.push(['trust-level', { value: level }]);

    const body = request.body == null ? null : Buffer.from(request.body);
    const headers = normalizeHeaders(request.headers);
    headers['agent-trust'] = serializeDictionary(members);
    const components = ['@method', '@target-uri'];
    if (body && body.length) { headers['content-digest'] = contentDigest(body); components.push('content-digest'); }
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

  return { did: identity.did, signRequest };
}

/** Reads the receipt returned by a relying party, to carry it as `provenance` in the next request (5.5, 8.3). */
export function receiptFromResponse(headers) {
  const v = normalizeHeaders(headers)['agent-trust-receipt'];
  const m = v && /^:([A-Za-z0-9+/=]+):$/.exec(v);
  return m ? Buffer.from(m[1], 'base64').toString('utf8') : null;
}
