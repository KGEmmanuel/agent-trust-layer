// Ed25519 keys (RFC 8032), JWK thumbprints (RFC 7638) and the two self-certifying DID methods this reference resolves:
// did:key and did:jwk. Both carry the public key in the identifier itself, so resolution never touches the network
// (specification 5.2: a verifier performs no outbound resolution towards an address chosen by the caller).
import { createPrivateKey, createPublicKey, sign as edSign, verify as edVerify, randomBytes, createHash, hkdfSync } from 'node:crypto';

const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');
const MULTICODEC_ED25519 = Buffer.from([0xed, 0x01]);
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Encode(buf) {
  let n = BigInt('0x' + (Buffer.from(buf).toString('hex') || '0')), out = '';
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of buf) { if (b !== 0) break; out = '1' + out; }
  return out;
}

export function base58Decode(str) {
  let n = 0n;
  for (const c of str) { const v = B58.indexOf(c); if (v < 0) throw new Error('bad base58 character'); n = n * 58n + BigInt(v); }
  let hex = n.toString(16); if (hex.length % 2) hex = '0' + hex;
  const body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, 'hex');
  let zeros = 0; for (const c of str) { if (c !== '1') break; zeros++; }
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

export const sha256 = (data) => createHash('sha256').update(data).digest();

/** RFC 7638 thumbprint of an Ed25519 public key (raw 32 octets), base64url. This is the value of `cnf.jkt`. */
export const thumbprintOfRaw = (raw) => sha256(`{"crv":"Ed25519","kty":"OKP","x":"${Buffer.from(raw).toString('base64url')}"}`).toString('base64url');
const rawOf = (publicKey) => Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url');
export const thumbprintOf = (publicKey) => thumbprintOfRaw(rawOf(publicKey));

export const didFromPublic = (raw) => 'did:key:z' + base58Encode(Buffer.concat([MULTICODEC_ED25519, raw]));
export const didJwkFromPublic = (raw) => 'did:jwk:' + Buffer.from(JSON.stringify({ kty: 'OKP', crv: 'Ed25519', x: Buffer.from(raw).toString('base64url') })).toString('base64url');
export const keyIdOf = (did) => (did.startsWith('did:jwk:') ? `${did}#0` : `${did}#${did.slice('did:key:'.length)}`);

/** An identity from a 32-octet seed. Without a seed, a random one is drawn. method: 'key' (default) or 'jwk'. */
export function identityFromSeed(seed = randomBytes(32), method = 'key') {
  if (seed.length !== 32) throw new Error('seed must be 32 octets');
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, seed]), format: 'der', type: 'pkcs8' });
  const publicRaw = rawOf(createPublicKey(privateKey));
  const did = method === 'jwk' ? didJwkFromPublic(publicRaw) : didFromPublic(publicRaw);
  return { did, keyId: keyIdOf(did), privateKey, publicRaw, jkt: thumbprintOfRaw(publicRaw) };
}

/**
 * A different identity for each relying party, derived from one secret (specification 5.2 and 9.3).
 * An agent that works for one person uses this so that its identifier does not follow that person from site to site.
 */
export const pairwiseIdentity = (masterSeed, origin, method = 'key') =>
  identityFromSeed(Buffer.from(hkdfSync('sha256', masterSeed, Buffer.alloc(0), 'atl-pairwise-agent:' + origin, 32)), method);

/** Test identities only: the seed is derived from a public label, so the private key is public. */
export const testIdentity = (label, method = 'key') => identityFromSeed(sha256('atl-test-key:' + label), method);

/** Resolves a did:key or did:jwk DID (or DID URL) to an Ed25519 public key. Throws on anything else. */
export function resolveDid(didOrUrl) {
  const did = String(didOrUrl).split('#')[0];
  let raw;
  if (did.startsWith('did:key:z')) {
    const bytes = base58Decode(did.slice('did:key:z'.length));
    if (bytes.length !== 34 || bytes[0] !== 0xed || bytes[1] !== 0x01) throw new Error('did:key is not an Ed25519 key');
    raw = bytes.subarray(2);
  } else if (did.startsWith('did:jwk:')) {
    let jwk;
    try { jwk = JSON.parse(Buffer.from(did.slice('did:jwk:'.length), 'base64url').toString('utf8')); } catch { throw new Error('did:jwk does not decode'); }
    if (jwk?.kty !== 'OKP' || jwk.crv !== 'Ed25519' || typeof jwk.x !== 'string' || jwk.d !== undefined) throw new Error('did:jwk is not an Ed25519 public key');
    raw = Buffer.from(jwk.x, 'base64url');
    if (raw.length !== 32) throw new Error('did:jwk key has the wrong length');
  } else throw new Error('unsupported DID method (this reference resolves did:key and did:jwk only)');
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' });
}
export const resolveDidKey = resolveDid; // name kept for callers written against draft 0.2

export const sign = (privateKey, data) => edSign(null, Buffer.from(data), privateKey);
export const verify = (publicKey, data, signature) => edVerify(null, Buffer.from(data), publicKey, signature);
