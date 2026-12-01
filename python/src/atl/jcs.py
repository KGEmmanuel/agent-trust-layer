"""JSON Canonicalization Scheme (RFC 8785), as the MCP binding needs it (specification, Annex G).

Two points where Python's defaults differ from RFC 8785, and are handled here:
- object members are sorted by their UTF-16 code units, not by code points;
- numbers are written as ECMAScript writes them: 1.0 is "1", 1e21 is "1e+21", 1e-7 is "1e-7".
Integers beyond 2**53 are written as the IEEE double they round to, as RFC 8785 and ECMAScript do.
"""
from __future__ import annotations

import json
import math

_MAX_SAFE = 2**53


def _es_number(x: float) -> str:
    if math.isnan(x) or math.isinf(x):
        raise ValueError("JCS: a number must be finite")
    if x == 0:
        return "0"
    sign = "-" if x < 0 else ""
    r = repr(abs(float(x)))  # shortest representation that round-trips
    mant, _, exp = r.partition("e")
    exp = int(exp) if exp else 0
    if "." in mant:
        int_part, frac = mant.split(".")
    else:
        int_part, frac = mant, ""
    digits = (int_part + frac).lstrip("0")
    n = len(int_part) + exp - (len(int_part + frac) - len((int_part + frac).lstrip("0")))
    digits = digits.rstrip("0")
    k = len(digits)
    if k <= n <= 21:
        out = digits + "0" * (n - k)
    elif 0 < n <= 21:
        out = digits[:n] + "." + digits[n:]
    elif -6 < n <= 0:
        out = "0." + "0" * (-n) + digits
    else:
        e = n - 1
        out = digits[0] + ("." + digits[1:] if k > 1 else "") + "e" + ("+" if e >= 0 else "-") + str(abs(e))
    return sign + out


def _string(s: str) -> str:
    return json.dumps(s, ensure_ascii=False)


def canonicalize(value) -> str:
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, int):
        # RFC 8785 numbers are IEEE 754 doubles. An integer beyond 2**53 is written as the double it rounds to, as every
        # ECMAScript implementation reads it; the exact integer is not preserved, and a signer should not rely on it.
        return str(value) if abs(value) <= _MAX_SAFE else _es_number(float(value))
    if isinstance(value, float):
        return _es_number(value)
    if isinstance(value, str):
        return _string(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonicalize(v) for v in value) + "]"
    if isinstance(value, dict):
        keys = sorted(value.keys(), key=lambda k: k.encode("utf-16-be"))
        return "{" + ",".join(_string(k) + ":" + canonicalize(value[k]) for k in keys) + "}"
    raise TypeError(f"JCS: cannot represent {type(value).__name__}")
