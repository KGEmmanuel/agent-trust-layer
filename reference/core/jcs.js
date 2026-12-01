// JSON Canonicalization Scheme (RFC 8785): one exact text for a JSON value, so that a signature over it can be checked
// by anyone who parses and re-serializes the same value. Used by the MCP binding (specification, Annex G).
//
// Objects: members sorted by the UTF-16 code units of their names. Strings and numbers: as ECMAScript JSON.stringify
// writes them, which is what RFC 8785 specifies. Non-finite numbers cannot be represented and are an error.
export function canonicalize(value) {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean': return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('JCS: a number must be finite');
      return JSON.stringify(value); // -0 is written "0", as RFC 8785 requires
    case 'string': return JSON.stringify(value);
    case 'object':
      if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
      return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(',')}}`;
    default: throw new TypeError(`JCS: cannot represent a value of type ${typeof value}`);
  }
}
