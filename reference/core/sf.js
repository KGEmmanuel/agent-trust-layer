// Structured Field Values for HTTP (RFC 9651): the subset ATL needs.
// Supported: Dictionary, Item, Inner List, parameters; bare items String, Token, Integer, Byte Sequence, Boolean.
// Not supported: Decimal, Date, Display String. A value of an unsupported type is a parse error.

export class SfError extends Error {}

const TOKEN = /^[A-Za-z*][A-Za-z0-9!#$%&'*+\-.^_`|~:/]*/;
const KEY = /^[a-z*][a-z0-9_\-.*]*/;

/** Parses a Dictionary. Returns Map<key, {value, params, raw} | {items, params, raw}>; `raw` is the member value as received. */
export function parseDictionary(input, { rejectDuplicates = false } = {}) {
  if (typeof input !== 'string') throw new SfError('not a string');
  const s = input.trim();
  const out = new Map();
  let i = 0;
  const fail = (m) => { throw new SfError(`${m} at offset ${i}`); };
  const ows = () => { while (s[i] === ' ' || s[i] === '\t') i++; };
  const sp = () => { while (s[i] === ' ') i++; };
  const key = () => { const m = KEY.exec(s.slice(i)); if (!m) fail('expected key'); i += m[0].length; return m[0]; };
  const bare = () => {
    const c = s[i];
    if (c === '"') {
      i++; let r = '';
      for (;;) {
        const d = s[i++];
        if (d === undefined) fail('unterminated string');
        if (d === '\\') { const e = s[i++]; if (e !== '"' && e !== '\\') fail('bad escape'); r += e; }
        else if (d === '"') return r;
        else { if (d < ' ' || d > '~') fail('bad character in string'); r += d; }
      }
    }
    if (c === ':') {
      const j = s.indexOf(':', i + 1);
      if (j < 0) fail('unterminated byte sequence');
      const b = s.slice(i + 1, j);
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b)) fail('bad base64');
      i = j + 1;
      return Buffer.from(b, 'base64');
    }
    if (c === '?') { const v = s[i + 1]; if (v !== '0' && v !== '1') fail('bad boolean'); i += 2; return v === '1'; }
    let m = /^-?\d{1,15}(?![\d.])/.exec(s.slice(i));
    if (m) { i += m[0].length; return Number(m[0]); }
    m = TOKEN.exec(s.slice(i));
    if (m) { i += m[0].length; return { token: m[0] }; }
    return fail('unsupported or malformed value');
  };
  const params = () => {
    const p = {};
    while (s[i] === ';') { i++; sp(); const k = key(); let v = true; if (s[i] === '=') { i++; v = bare(); } p[k] = v; }
    return p;
  };
  const item = () => ({ value: bare(), params: params() });
  const innerList = () => {
    i++; const items = [];
    for (;;) {
      sp();
      if (s[i] === ')') { i++; break; }
      if (i >= s.length) fail('unterminated inner list');
      items.push(item());
      if (s[i] !== ' ' && s[i] !== ')') fail('expected space or ")"');
    }
    return { items, params: params() };
  };
  if (s.length === 0) return out;
  for (;;) {
    const k = key();
    let member, start = i;
    if (s[i] === '=') { i++; start = i; member = s[i] === '(' ? innerList() : item(); }
    else member = { value: true, params: params() };
    member.raw = s.slice(start, i);
    if (rejectDuplicates && out.has(k)) fail(`duplicate member "${k}"`);
    out.set(k, member);
    ows();
    if (i >= s.length) return out;
    if (s[i] !== ',') fail('expected ","');
    i++; ows();
    if (i >= s.length) fail('trailing comma');
  }
}

export function serializeBare(v) {
  if (typeof v === 'string') {
    if (/[^ -~]/.test(v)) throw new SfError('string is not printable ASCII');
    return `"${v.replace(/[\\"]/g, '\\$&')}"`;
  }
  if (typeof v === 'number') { if (!Number.isInteger(v) || Math.abs(v) > 999999999999999) throw new SfError('integer out of range'); return String(v); }
  if (typeof v === 'boolean') return v ? '?1' : '?0';
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return `:${Buffer.from(v).toString('base64')}:`;
  if (v && typeof v.token === 'string') { if (TOKEN.exec(v.token)?.[0] !== v.token) throw new SfError('bad token'); return v.token; }
  throw new SfError('unsupported value');
}

export function serializeParams(p = {}) {
  return Object.entries(p).map(([k, v]) => (v === true ? `;${k}` : `;${k}=${serializeBare(v)}`)).join('');
}

export const serializeItem = (value, params) => serializeBare(value) + serializeParams(params);

export const serializeInnerList = (items, params) =>
  `(${items.map((it) => serializeItem(it.value, it.params)).join(' ')})${serializeParams(params)}`;

/** entries: [key, {value, params} | {items, params}] in order. */
export function serializeDictionary(entries) {
  return entries.map(([k, m]) => {
    if (KEY.exec(k)?.[0] !== k) throw new SfError(`bad key "${k}"`);
    return `${k}=${m.items ? serializeInnerList(m.items, m.params) : serializeItem(m.value, m.params)}`;
  }).join(', ');
}

/** A token when the text is a valid token, a string otherwise. */
export const tokenOrString = (text) => (TOKEN.exec(text)?.[0] === text ? { token: text } : text);
