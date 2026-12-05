"""Agent Trust Layer (draft ATL-0001/D0.3), agent side. Experimental: not for production use."""
from .agent import (ATL_VERSION, Agent, arguments_digest, inline_from_headers, inline_from_tool_response, mcp_signing_input, receipt_from_headers,
                    receipt_from_tool_result, signature_base, with_inline)
from .clients import ATLAuth, call_tool
from .issue import anchor_attestation, mandate, operator_attestation, operator_bundle, principal_proof
from .jcs import canonicalize
from .keys import Identity, pairwise_identity, resolve_did, test_identity
from .tokens import TokenError, sign_token, verify_token

__all__ = [
    "ATL_VERSION", "Agent", "ATLAuth", "Identity", "TokenError", "anchor_attestation", "arguments_digest", "call_tool", "canonicalize",
    "inline_from_headers", "inline_from_tool_response", "with_inline",
    "mandate", "mcp_signing_input", "operator_attestation", "operator_bundle", "pairwise_identity", "principal_proof",
    "receipt_from_headers", "receipt_from_tool_result", "resolve_did", "sign_token", "signature_base", "test_identity", "verify_token",
]
__version__ = "0.3.0"
