// HTTP Message Signatures (RFC 9421) and Digest Fields (RFC 9530): the part ATL uses (specification, clause 6.3).
import { sha256 } from './keys.js';

/** The only components this reference signs and accepts. */
export const SUPPORTED_COMPONENTS = ['@method', '@target-uri', '@authority', 'content-digest', 'agent-trust', 'signature-agent', 'idempotency-key'];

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
 * `targetUri` is the address as the agent wrote it. A relying party behind a proxy or TLS terminator takes it from its
 * own configuration, never from what its back end happens to see (specification 6.3).
 * `paramsRaw` is the serialized inner list of covered components with its parameters, exactly as in Signature-Input.
 */
export function signatureBase({ method, targetUri, headers, components, paramsRaw }) {
  const lines = components.map((c) => {
    if (c === '@method') return `"@method": ${String(method).toUpperCase()}`;
    if (c === '@target-uri') return `"@target-uri": ${targetUri}`;
    if (c === '@authority') return `"@authority": ${new URL(targetUri).host.toLowerCase()}`;
    if (c.startsWith('@')) throw new Error(`unsupported derived component ${c}`);
    if (!(c in headers)) throw new Error(`covered field "${c}" is absent from the message`);
    return `"${c}": ${headers[c]}`;
  });
  lines.push(`"@signature-params": ${paramsRaw}`);
  return lines.join('\n');
}
