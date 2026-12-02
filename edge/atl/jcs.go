package atl

import (
	"bytes"
	"encoding/json"
	"errors"
	"math"
	"sort"
	"strconv"
	"strings"
	"unicode/utf16"
)

// JSON Canonicalization Scheme (RFC 8785): one exact text for a JSON value, so that a signature over it can be checked by
// anyone who parses and re-serializes the same value. Used by the MCP binding (specification, Annex G).
//
// Values are what DecodeJSON returns: nil, bool, string, json.Number, []any, map[string]any. Objects: members sorted by
// the UTF-16 code units of their names. Strings and numbers: as ECMAScript JSON.stringify writes them, which is what
// RFC 8785 specifies (an integer beyond 2^53 is read as the nearest double, as ECMAScript does).

// DecodeJSON parses one JSON value, keeping numbers exact until they are written.
func DecodeJSON(data []byte) (any, error) {
	d := json.NewDecoder(bytes.NewReader(data))
	d.UseNumber()
	var v any
	if err := d.Decode(&v); err != nil {
		return nil, err
	}
	if d.More() {
		return nil, errors.New("trailing data after the JSON value")
	}
	return v, nil
}

// Canonicalize returns the RFC 8785 serialization of a decoded JSON value.
func Canonicalize(v any) ([]byte, error) {
	var b strings.Builder
	if err := writeCanonical(&b, v); err != nil {
		return nil, err
	}
	return []byte(b.String()), nil
}

func writeCanonical(b *strings.Builder, v any) error {
	switch x := v.(type) {
	case nil:
		b.WriteString("null")
	case bool:
		if x {
			b.WriteString("true")
		} else {
			b.WriteString("false")
		}
	case string:
		writeJSString(b, x)
	case json.Number:
		f, err := strconv.ParseFloat(string(x), 64)
		if err != nil && !errors.Is(err, strconv.ErrRange) {
			return err
		}
		if math.IsInf(f, 0) || math.IsNaN(f) {
			return errors.New("JCS: a number must be finite")
		}
		b.WriteString(esNumber(f))
	case float64:
		if math.IsInf(x, 0) || math.IsNaN(x) {
			return errors.New("JCS: a number must be finite")
		}
		b.WriteString(esNumber(x))
	case int64:
		b.WriteString(esNumber(float64(x)))
	case int:
		b.WriteString(esNumber(float64(x)))
	case []any:
		b.WriteByte('[')
		for i, e := range x {
			if i > 0 {
				b.WriteByte(',')
			}
			if err := writeCanonical(b, e); err != nil {
				return err
			}
		}
		b.WriteByte(']')
	case map[string]any:
		keys := make([]string, 0, len(x))
		for k := range x {
			keys = append(keys, k)
		}
		sort.Slice(keys, func(i, j int) bool { return lessUTF16(keys[i], keys[j]) })
		b.WriteByte('{')
		for i, k := range keys {
			if i > 0 {
				b.WriteByte(',')
			}
			writeJSString(b, k)
			b.WriteByte(':')
			if err := writeCanonical(b, x[k]); err != nil {
				return err
			}
		}
		b.WriteByte('}')
	default:
		return errors.New("JCS: cannot represent this value")
	}
	return nil
}

func lessUTF16(a, b string) bool {
	ua, ub := utf16.Encode([]rune(a)), utf16.Encode([]rune(b))
	for i := 0; i < len(ua) && i < len(ub); i++ {
		if ua[i] != ub[i] {
			return ua[i] < ub[i]
		}
	}
	return len(ua) < len(ub)
}

// writeJSString writes a string as ECMAScript JSON.stringify does: only the quote, the backslash and control characters
// are escaped; every other character, non-ASCII included, is written as it is.
func writeJSString(b *strings.Builder, s string) {
	const hex = "0123456789abcdef"
	b.WriteByte('"')
	for _, r := range s {
		switch r {
		case '"':
			b.WriteString(`\"`)
		case '\\':
			b.WriteString(`\\`)
		case '\b':
			b.WriteString(`\b`)
		case '\f':
			b.WriteString(`\f`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		case '\t':
			b.WriteString(`\t`)
		default:
			if r < 0x20 {
				b.WriteString(`\u00`)
				b.WriteByte(hex[r>>4])
				b.WriteByte(hex[r&0xf])
			} else {
				b.WriteRune(r)
			}
		}
	}
	b.WriteByte('"')
}

// esNumber writes a double as ECMAScript Number::toString does (the shortest digits that round-trip).
func esNumber(f float64) string {
	if f == 0 {
		return "0" // -0 too
	}
	sign := ""
	if f < 0 {
		sign, f = "-", -f
	}
	// Shortest round-trip digits and the decimal exponent, from Go's own shortest formatting.
	e := strconv.FormatFloat(f, 'e', -1, 64) // d.ddddde±XX
	mant, expPart, _ := strings.Cut(e, "e")
	digits := strings.Replace(mant, ".", "", 1)
	exp, _ := strconv.Atoi(expPart)
	k, n := len(digits), exp+1 // value = 0.digits × 10^n
	switch {
	case k <= n && n <= 21:
		return sign + digits + strings.Repeat("0", n-k)
	case 0 < n && n <= 21:
		return sign + digits[:n] + "." + digits[n:]
	case -6 < n && n <= 0:
		return sign + "0." + strings.Repeat("0", -n) + digits
	}
	es := "+"
	if n-1 < 0 {
		es = "-"
	}
	d := n - 1
	if d < 0 {
		d = -d
	}
	if k == 1 {
		return sign + digits + "e" + es + strconv.Itoa(d)
	}
	return sign + digits[:1] + "." + digits[1:] + "e" + es + strconv.Itoa(d)
}

// jsLength is the length ECMAScript reports for the JSON text of a value: UTF-16 code units of its serialization.
func jsLength(v any) (int, error) {
	c, err := Canonicalize(v)
	if err != nil {
		return 0, err
	}
	return len(utf16.Encode([]rune(string(c)))), nil
}
