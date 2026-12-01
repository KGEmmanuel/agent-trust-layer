// The binding of ATL to Model Context Protocol tool calls (specification, Annex G).
//
// The ATL members travel in params._meta.agentTrust of a "tools/call" request. The agent signs, with Ed25519, the
// JCS serialization (RFC 8785) of one object:
//     { "method": "tools/call", "tool": <params.name>, "audience": <origin of the MCP server>, ...every member of
//       agentTrust except "signature" }
// argumentsDigest is base64url(SHA-256(JCS(params.arguments))), with {} when there are no arguments.
// Binary values (operatorDigest, provenance, argumentsDigest, signature) are base64url without padding.
import { canonicalize } from './jcs.js';
import { sha256 } from './keys.js';

export const MCP_METHOD = 'tools/call';
export const b64u = (b) => Buffer.from(b).toString('base64url');

export const argumentsDigest = (args) => b64u(sha256(canonicalize(args ?? {})));

/** The exact octets an agent signs for a tool call. */
export function mcpSigningInput({ tool, audience, agentTrust }) {
  const { signature, ...members } = agentTrust;
  return canonicalize({ method: MCP_METHOD, tool, audience, ...members });
}
