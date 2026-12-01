"""Serialization of Structured Field Values for HTTP (RFC 9651): the part an agent needs to write the Agent-Trust header."""
from __future__ import annotations

import base64
import re

_TOKEN = re.compile(r"^[A-Za-z*][A-Za-z0-9!#$%&'*+\-.^_`|~:/]*$")
_KEY = re.compile(r"^[a-z*][a-z0-9_\-.*]*$")


class Token(str):
    """A bare token, written without quotes."""


def token_or_string(text: str):
    return Token(text) if _TOKEN.match(text) else text


def bare(v) -> str:
    if isinstance(v, bool):
        return "?1" if v else "?0"
    if isinstance(v, Token):
        if not _TOKEN.match(v):
            raise ValueError("bad token")
        return str(v)
    if isinstance(v, str):
        if any(not (" " <= c <= "~") for c in v):
            raise ValueError("a structured-field string must be printable ASCII")
        return '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'
    if isinstance(v, int):
        if abs(v) > 999_999_999_999_999:
            raise ValueError("integer out of range")
        return str(v)
    if isinstance(v, (bytes, bytearray)):
        return ":" + base64.b64encode(bytes(v)).decode("ascii") + ":"
    raise ValueError(f"unsupported value {type(v).__name__}")


def params(p: dict | None) -> str:
    return "".join(f";{k}" if v is True else f";{k}={bare(v)}" for k, v in (p or {}).items())


def item(value, p: dict | None = None) -> str:
    return bare(value) + params(p)


def inner_list(values, p: dict | None = None) -> str:
    return "(" + " ".join(bare(v) for v in values) + ")" + params(p)


def dictionary(entries) -> str:
    """entries: [(key, value, params)] where value is a bare value, or a list for an inner list."""
    out = []
    for key, value, p in entries:
        if not _KEY.match(key):
            raise ValueError(f"bad key {key!r}")
        out.append(f"{key}=" + (inner_list(value, p) if isinstance(value, list) else item(value, p)))
    return ", ".join(out)
