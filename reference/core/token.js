// PROVISIONAL token format of this reference implementation.
// The specification does not yet fix the format of mandates, attestations and receipts (Annex D, open issues f and g).
// Until it does, this reference uses: base64url(JSON payload) "." base64url(Ed25519 signature over the first part).
// The signer is the DID in the payload member "iss". Nothing here is a W3C Verifiable Credential.
import { sign, verify, resolveDidKey } from './keys.js';

export class TokenError extends Error {}

export function signToken(payload, identity) {
  const body = Buffer.from(JSON.stringify({ ...payload, iss: identity.did })).toString('base64url');
  return `${body}.${sign(identity.privateKey, body).toString('base64url')}`;
}

/** Verifies the signature and returns the payload. Checks neither type nor validity period: the caller does. */
export function verifyToken(token, resolve = resolveDidKey) {
  if (typeof token !== 'string') throw new TokenError('token is not a string');
  const parts = token.split('.');
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) throw new TokenError('malformed token');
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); } catch { throw new TokenError('payload is not JSON'); }
  if (!payload || typeof payload !== 'object' || typeof payload.iss !== 'string') throw new TokenError('payload has no issuer');
  let key;
  try { key = resolve(payload.iss); } catch (e) { throw new TokenError('issuer cannot be resolved: ' + e.message); }
  if (!verify(key, parts[0], Buffer.from(parts[1], 'base64url'))) throw new TokenError('signature does not verify');
  return payload;
}
