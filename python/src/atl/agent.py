"""The agent side: sign HTTP requests (specification, clause 6) and MCP tool calls (Annex G)."""
from __future__ import annotations

import json
import os
import time
from urllib.parse import urlsplit

from . import sf
from .jcs import canonicalize
from .keys import Identity, b64u, sha256

ATL_VERSION = "0.3"
MAX_VALIDITY = 300
HEADER_BUDGET = 4096
MCP_METHOD = "tools/call"


def content_digest(body: bytes) -> str:
    import base64
    return "sha-256=:" + base64.b64encode(sha256(body)).decode("ascii") + ":"


def authority(url: str) -> str:
    u = urlsplit(url)
    host = (u.hostname or "").lower()
    default = {"https": 443, "http": 80}.get(u.scheme)
    return host if u.port in (None, default) else f"{host}:{u.port}"


def signature_base(method: str, target_uri: str, headers: dict, components: list[str], params_raw: str) -> str:
    """RFC 9421 section 2.5. headers: lower-case names."""
    lines = []
    for c in components:
        if c == "@method":
            lines.append(f'"@method": {method.upper()}')
        elif c == "@target-uri":
            lines.append(f'"@target-uri": {target_uri}')
        elif c == "@authority":
            lines.append(f'"@authority": {authority(target_uri)}')
        elif c.startswith("@"):
            raise ValueError(f"unsupported derived component {c}")
        else:
            if c not in headers:
                raise ValueError(f'covered field "{c}" is absent from the message')
            lines.append(f'"{c}": {headers[c]}')
    lines.append(f'"@signature-params": {params_raw}')
    return "\n".join(lines)


def arguments_digest(arguments) -> str:
    return b64u(sha256(canonicalize(arguments if arguments is not None else {})))


def mcp_signing_input(tool: str, audience: str, agent_trust: dict) -> str:
    members = {k: v for k, v in agent_trust.items() if k != "signature"}
    return canonicalize({"method": MCP_METHOD, "tool": tool, "audience": audience, **members})


def _intent(intent):
    if intent is None:
        return None, {}
    if isinstance(intent, str):
        return intent, {}
    verb, params = intent
    return verb, params or {}


class Agent:
    """identity: the agent's key (use keys.pairwise_identity for an agent that works for one person).
    operator: the operator bundle from issue.operator_bundle."""

    def __init__(self, identity: Identity, operator: str):
        if not operator:
            raise ValueError("an agent needs its operator attestation bundle")
        self.identity, self.operator = identity, operator
        self.operator_digest = sha256(operator)

    def _check(self, level, ttl, mandate, principal, verb):
        if not isinstance(level, int) or not 1 <= level <= 4:
            raise ValueError("level must be an integer from 1 to 4")
        if not 0 < ttl <= MAX_VALIDITY:
            raise ValueError(f"ttl must be between 1 and {MAX_VALIDITY} seconds (6.4)")
        if level >= 2 and not (mandate and principal and verb):
            raise ValueError("level 2 and above needs a mandate, a principal proof and an intent (Table 2)")

    def sign_request(self, method: str, url: str, headers: dict | None = None, body: bytes | None = None, *, level: int = 1,
                     intent=None, mandate: str | None = None, principal: str | None = None, provenance=None,
                     operator_by_digest: bool = False, mandate_by_digest: bool = False, principal_by_digest: bool = False,
                     idempotency_key: str | None = None,
                     now: int | None = None, ttl: int = 60, nonce: str | None = None) -> dict:
        """Returns the request headers (lower-case names) with the ATL fields added.
        intent: a verb, or (verb, {param: value}).
        mandate_by_digest, principal_by_digest: send the SHA-256 digest of the mandate and of the principal proof in
        place of the tokens (proposed for Draft 0.5, spec/proposals/0.5-by-digest.md), as operator_by_digest does for
        the operator attestation. Pass the tokens as usual. The relying party must already hold them, from an earlier
        request that carried them inline; if it refuses, see inline_from_headers and with_inline."""
        verb, intent_params = _intent(intent)
        self._check(level, ttl, mandate, principal, verb)
        if not url.startswith(("http://", "https://")):
            raise ValueError("url must be an absolute http(s) URI")
        now = int(time.time()) if now is None else now
        parents = [] if provenance is None else (provenance if isinstance(provenance, list) else [provenance])

        members = [("atl-version", ATL_VERSION, None), ("agent-id", self.identity.did, None)]
        members.append(("operator-digest", self.operator_digest, None) if operator_by_digest else ("operator", self.operator, None))
        if principal:
            members.append(("principal-digest", sha256(principal), None) if principal_by_digest else ("principal", principal, None))
        if mandate:
            members.append(("mandate-digest", sha256(mandate), None) if mandate_by_digest else ("mandate", mandate, None))
        if verb:
            members.append(("intent", sf.Token(verb), {k: sf.token_or_string(v) if isinstance(v, str) else v for k, v in intent_params.items()}))
        if parents:
            members.append(("provenance", [bytes(p) for p in parents], None))
        members.append(("trust-level", level, None))

        out = {k.lower(): v for k, v in (headers or {}).items()}
        out["agent-trust"] = sf.dictionary(members)
        if len(out["agent-trust"]) > 2 * HEADER_BUDGET:
            raise ValueError(f"the Agent-Trust field is {len(out['agent-trust'])} octets; the limit is {2 * HEADER_BUDGET} (6.1)")
        components = ["@method", "@target-uri"]
        if body:
            out["content-digest"] = content_digest(body)
            components.append("content-digest")
        if idempotency_key:
            out["idempotency-key"] = sf.bare(str(idempotency_key).replace('"', "").replace("\\", ""))
            components.append("idempotency-key")
        components.append("agent-trust")
        params_raw = sf.inner_list(components, {"created": now, "expires": now + ttl, "nonce": nonce or b64u(os.urandom(12)),
                                                "keyid": self.identity.key_id, "alg": "ed25519", "tag": "atl"})
        base = signature_base(method, url, out, components, params_raw)
        out["signature-input"] = "atl=" + params_raw
        out["signature"] = "atl=" + sf.bare(self.identity.sign(base))
        return out

    def sign_tool_call(self, server: str, name: str, arguments: dict | None = None, *, id=None, level: int = 1, intent=None,
                       mandate: str | None = None, principal: str | None = None, provenance=None, operator_by_digest: bool = False,
                       mandate_by_digest: bool = False, principal_by_digest: bool = False,
                       now: int | None = None, ttl: int = 60, nonce: str | None = None) -> dict:
        """A signed JSON-RPC "tools/call" request (Annex G). server: the origin of the MCP server."""
        verb, _ = _intent(intent)
        self._check(level, ttl, mandate, principal, verb)
        u = urlsplit(server)
        if u.scheme not in ("http", "https") or not u.netloc or u.path not in ("", "/") or u.query:
            raise ValueError("server must be the origin of the MCP server, scheme://host[:port]")
        server = f"{u.scheme}://{u.netloc}"
        now = int(time.time()) if now is None else now
        args = arguments if arguments is not None else {}
        parents = [] if provenance is None else (provenance if isinstance(provenance, list) else [provenance])
        at = {"atlVersion": ATL_VERSION, "agentId": self.identity.did}
        at.update({"operatorDigest": b64u(self.operator_digest)} if operator_by_digest else {"operator": self.operator})
        if principal:
            at.update({"principalDigest": b64u(sha256(principal))} if principal_by_digest else {"principal": principal})
        if mandate:
            at.update({"mandateDigest": b64u(sha256(mandate))} if mandate_by_digest else {"mandate": mandate})
        if verb:
            at["intent"] = verb
        if parents:
            at["provenance"] = [b64u(bytes(p)) for p in parents]
        at.update({"trustLevel": level, "created": now, "expires": now + ttl, "nonce": nonce or b64u(os.urandom(12)), "argumentsDigest": arguments_digest(args)})
        if len(json.dumps(at, separators=(",", ":"))) > 2 * HEADER_BUDGET:
            raise ValueError(f"the agentTrust object exceeds {2 * HEADER_BUDGET} octets (Annex G)")
        at["signature"] = b64u(self.identity.sign(mcp_signing_input(name, server, at)))
        return {"jsonrpc": "2.0", "id": id if id is not None else b64u(os.urandom(6)), "method": MCP_METHOD,
                "params": {"name": name, "arguments": args, "_meta": {"agentTrust": at}}}


INLINE_MEMBERS = ("operator", "mandate", "principal")


def _inline(names) -> list[str] | None:
    """A hint is used only if it is exactly a list of distinct member names: it comes from the other side, and it
    decides nothing but what to send again."""
    if not isinstance(names, list) or not names or len(names) > len(INLINE_MEMBERS) or len(set(names)) != len(names):
        return None
    return names if all(n in INLINE_MEMBERS for n in names) else None


def inline_from_headers(headers) -> list[str] | None:
    """The members a relying party asks to receive inline, when it refused a request because it does not hold a value
    sent by digest (response field Agent-Trust-Inline, proposed for Draft 0.5). None when it says nothing."""
    value = {k.lower(): v for k, v in dict(headers).items()}.get("agent-trust-inline")
    return _inline([x.strip() for x in value.split(",")]) if isinstance(value, str) and value.strip() else None


def inline_from_tool_response(response: dict) -> list[str] | None:
    """The same hint in the JSON-RPC error of a refused tool call (error.data.inline)."""
    data = ((response or {}).get("error") or {}).get("data")
    return _inline(data.get("inline")) if isinstance(data, dict) else None


def with_inline(options: dict, inline: list[str] | None = None) -> dict:
    """The signing options for the one retry after such a refusal: the same options, with the members the relying
    party asked for sent inline. With no hint (None), everything is sent inline: the blind retry of clause 6.2."""
    out = dict(options)
    for member in INLINE_MEMBERS:
        if inline is None or member in inline:
            out[member + "_by_digest"] = False
    return out


def receipt_from_headers(headers) -> str | None:
    value = {k.lower(): v for k, v in dict(headers).items()}.get("agent-trust-receipt")
    return value[1:-1] if value and value.startswith('"') and value.endswith('"') else None


def receipt_from_tool_result(response: dict) -> str | None:
    return ((response or {}).get("result") or {}).get("_meta", {}).get("agentTrustReceipt")
