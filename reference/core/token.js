// ATL tokens are JSON Web Tokens in JWS compact serialization (RFC 7519, RFC 7515), signed with EdDSA (RFC 8037).
// The protected header carries an explicit type, one per kind of token, so that a token of one kind is never accepted
// as another:   { "alg": "EdDSA", "typ": "atl-mandate+jwt", "kid": "<DID URL of the signing key>" }
// The signer is the DID in the `iss` claim; `kid` must be a verification method of that DID.
import { sign, verify, resolveDid } from './keys.js';

export class TokenError extends Error {}
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const PART = /^[A-Za-z0-9_-]+$/;

/** type: for example "atl-mandate". The `iss` claim is set to the signer. */
export function signToken(type, claims, identity) {
  const input = `${b64({ alg: 'EdDSA', typ: `${type}+jwt`, kid: identity.keyId })}.${b64({ ...claims, iss: identity.did })}`;
  return `${input}.${sign(identity.privateKey, input).toString('base64url')}`;
}

/** Decodes without verifying. Never use the result for a decision. */
export function decodeToken(token) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3 || !parts.every((p) => PART.test(p))) throw new TokenError('malformed token');
  try { return { header: JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')), claims: JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')), parts }; } catch { throw new TokenError('token does not decode'); }
}

/**
 * Verifies the signature and returns the claims, with `type` set from the header (without the "+jwt" suffix).
 * Checks neither the expected type nor the validity period: the caller does.
 */
export function verifyToken(token, resolve = resolveDid) {
  const { header, claims, parts } = decodeToken(token);
  if (!header || header.alg !== 'EdDSA') throw new TokenError('unsupported algorithm');
  if (typeof header.typ !== 'string' || !header.typ.endsWith('+jwt')) throw new TokenError('token has no explicit type');
  if (!claims || typeof claims !== 'object' || typeof claims.iss !== 'string') throw new TokenError('token has no issuer');
  if (typeof header.kid !== 'string' || header.kid.split('#')[0] !== claims.iss) throw new TokenError('kid is not a key of the issuer');
  let key;
  try { key = resolve(header.kid); } catch (e) { throw new TokenError('issuer cannot be resolved: ' + e.message); }
  if (!verify(key, `${parts[0]}.${parts[1]}`, Buffer.from(parts[2], 'base64url'))) throw new TokenError('signature does not verify');
  return { ...claims, type: header.typ.slice(0, -4) };
}
