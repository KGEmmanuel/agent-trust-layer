// Ed25519 keys (RFC 8032) and the did:key method, the only DID method this reference resolves.
// did:key is self-certifying: the identifier is the public key, so resolution needs no network.
import { createPrivateKey, createPublicKey, sign as edSign, verify as edVerify, randomBytes, createHash } from 'node:crypto';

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
  let body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, 'hex');
  let zeros = 0; for (const c of str) { if (c !== '1') break; zeros++; }
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

export const didFromPublic = (raw) => 'did:key:z' + base58Encode(Buffer.concat([MULTICODEC_ED25519, raw]));
export const keyIdOf = (did) => `${did}#${did.slice('did:key:'.length)}`;

/** An identity from a 32-octet seed. Without a seed, a random one is drawn. */
export function identityFromSeed(seed = randomBytes(32)) {
  if (seed.length !== 32) throw new Error('seed must be 32 octets');
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, seed]), format: 'der', type: 'pkcs8' });
  const publicRaw = Buffer.from(createPublicKey(privateKey).export({ format: 'jwk' }).x, 'base64url');
  const did = didFromPublic(publicRaw);
  return { did, keyId: keyIdOf(did), privateKey, publicRaw };
}

/** Test identities only: the seed is derived from a public label, so the private key is public. */
export const testIdentity = (label) => identityFromSeed(createHash('sha256').update('atl-test-key:' + label).digest());

/** Resolves a did:key DID (or a DID URL with a fragment) to a public key. Throws on any other method. */
export function resolveDidKey(didOrUrl) {
  const did = String(didOrUrl).split('#')[0];
  if (!did.startsWith('did:key:z')) throw new Error('unsupported DID method (this reference resolves did:key only)');
  const bytes = base58Decode(did.slice('did:key:z'.length));
  if (bytes.length !== 34 || bytes[0] !== 0xed || bytes[1] !== 0x01) throw new Error('did:key is not an Ed25519 key');
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: bytes.subarray(2).toString('base64url') }, format: 'jwk' });
}

export const sign = (privateKey, data) => edSign(null, Buffer.from(data), privateKey);
export const verify = (publicKey, data, signature) => edVerify(null, Buffer.from(data), publicKey, signature);
export const sha256 = (data) => createHash('sha256').update(data).digest();
