// HTTP Message Signatures (RFC 9421) and Digest Fields (RFC 9530): the part ATL uses (specification, clause 6.3).
import { sha256 } from './keys.js';

/** The only components this reference signs and accepts. */
export const SUPPORTED_COMPONENTS = ['@method', '@target-uri', 'content-digest', 'agent-trust'];

export const contentDigest = (body) => `sha-256=:${sha256(body ?? Buffer.alloc(0)).toString('base64')}:`;

/** Header names lower-cased; repeated fields joined with ", " as RFC 9421 section 2.1 requires. */
export function normalizeHeaders(headers = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined) continue;
    const name = k.toLowerCase(), value = (Array.isArray(v) ? v.join(', ') : String(v)).trim();
    out[name] = name in out ? `${out[name]}, ${value}` : value;
  }
  return out;
}

/**
 * The signature base of RFC 9421 section 2.5.
 * `paramsRaw` is the serialized inner list of covered components with its parameters, exactly as it appears in Signature-Input.
 */
export function signatureBase({ method, targetUri, headers, components, paramsRaw }) {
  const lines = components.map((c) => {
    if (c === '@method') return `"@method": ${String(method).toUpperCase()}`;
    if (c === '@target-uri') return `"@target-uri": ${targetUri}`;
    if (c.startsWith('@')) throw new Error(`unsupported derived component ${c}`);
    if (!(c in headers)) throw new Error(`covered field "${c}" is absent from the message`);
    return `"${c}": ${headers[c]}`;
  });
  lines.push(`"@signature-params": ${paramsRaw}`);
  return lines.join('\n');
}
