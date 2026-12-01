// Package atl verifies Agent Trust Layer requests at the edge: steps 1 to 5 of clause 8.1 of draft ATL-0001/D0.3.
package atl

import (
	"encoding/base64"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// Structured Field Values for HTTP (RFC 9651): the subset ATL needs. Strings, tokens, integers, byte sequences,
// booleans, inner lists and parameters. Anything else is a parse error.

// Token is a bare token, written without quotes.
type Token string

// Item is one value with its parameters.
type Item struct {
	Value  any // string, Token, int64, []byte, bool
	Params map[string]any
}

// Member is a dictionary member: an item, or an inner list. Raw is the member value exactly as received.
type Member struct {
	Item
	Items  []Item
	IsList bool
	Raw    string
}

// Dictionary keeps the order in which members were received.
type Dictionary struct {
	Keys    []string
	Members map[string]*Member
}

var (
	errSF   = errors.New("structured field")
	reToken = regexp.MustCompile(`^[A-Za-z*][A-Za-z0-9!#$%&'*+\-.^_` + "`" + `|~:/]*`)
	reKey   = regexp.MustCompile(`^[a-z*][a-z0-9_\-.*]*`)
	reInt   = regexp.MustCompile(`^-?[0-9]{1,15}`)
	reB64   = regexp.MustCompile(`^[A-Za-z0-9+/]*={0,2}$`)
)

type sfParser struct {
	s string
	i int
}

func (p *sfParser) fail(m string) error { return fmt.Errorf("%w: %s at offset %d", errSF, m, p.i) }
func (p *sfParser) at() byte {
	if p.i < len(p.s) {
		return p.s[p.i]
	}
	return 0
}

func (p *sfParser) key() (string, error) {
	m := reKey.FindString(p.s[p.i:])
	if m == "" {
		return "", p.fail("expected key")
	}
	p.i += len(m)
	return m, nil
}

func (p *sfParser) bare() (any, error) {
	switch c := p.at(); {
	case c == '"':
		p.i++
		var b strings.Builder
		for {
			if p.i >= len(p.s) {
				return nil, p.fail("unterminated string")
			}
			d := p.s[p.i]
			p.i++
			switch {
			case d == '\\':
				if p.i >= len(p.s) || (p.s[p.i] != '"' && p.s[p.i] != '\\') {
					return nil, p.fail("bad escape")
				}
				b.WriteByte(p.s[p.i])
				p.i++
			case d == '"':
				return b.String(), nil
			case d < ' ' || d > '~':
				return nil, p.fail("bad character in string")
			default:
				b.WriteByte(d)
			}
		}
	case c == ':':
		j := strings.IndexByte(p.s[p.i+1:], ':')
		if j < 0 {
			return nil, p.fail("unterminated byte sequence")
		}
		enc := p.s[p.i+1 : p.i+1+j]
		if !reB64.MatchString(enc) {
			return nil, p.fail("bad base64")
		}
		p.i += j + 2
		out, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(enc, "="))
		if err != nil {
			return nil, p.fail("bad base64")
		}
		return out, nil
	case c == '?':
		if p.i+1 >= len(p.s) || (p.s[p.i+1] != '0' && p.s[p.i+1] != '1') {
			return nil, p.fail("bad boolean")
		}
		v := p.s[p.i+1] == '1'
		p.i += 2
		return v, nil
	}
	if m := reInt.FindString(p.s[p.i:]); m != "" {
		next := p.i + len(m)
		if next >= len(p.s) || !(p.s[next] >= '0' && p.s[next] <= '9' || p.s[next] == '.') {
			n, _ := strconv.ParseInt(m, 10, 64)
			p.i = next
			return n, nil
		}
	}
	if m := reToken.FindString(p.s[p.i:]); m != "" {
		p.i += len(m)
		return Token(m), nil
	}
	return nil, p.fail("unsupported or malformed value")
}

func (p *sfParser) params() (map[string]any, error) {
	out := map[string]any{}
	for p.at() == ';' {
		p.i++
		for p.at() == ' ' {
			p.i++
		}
		k, err := p.key()
		if err != nil {
			return nil, err
		}
		var v any = true
		if p.at() == '=' {
			p.i++
			if v, err = p.bare(); err != nil {
				return nil, err
			}
		}
		out[k] = v
	}
	return out, nil
}

func (p *sfParser) item() (Item, error) {
	v, err := p.bare()
	if err != nil {
		return Item{}, err
	}
	ps, err := p.params()
	return Item{Value: v, Params: ps}, err
}

// ParseDictionary parses a Dictionary field value. With rejectDuplicates, a repeated key is an error.
func ParseDictionary(input string, rejectDuplicates bool) (*Dictionary, error) {
	p := &sfParser{s: strings.TrimSpace(input)}
	d := &Dictionary{Members: map[string]*Member{}}
	if p.s == "" {
		return d, nil
	}
	for {
		k, err := p.key()
		if err != nil {
			return nil, err
		}
		m := &Member{}
		start := p.i
		if p.at() == '=' {
			p.i++
			start = p.i
			if p.at() == '(' {
				p.i++
				m.IsList = true
				for {
					for p.at() == ' ' {
						p.i++
					}
					if p.at() == ')' {
						p.i++
						break
					}
					if p.i >= len(p.s) {
						return nil, p.fail("unterminated inner list")
					}
					it, err := p.item()
					if err != nil {
						return nil, err
					}
					m.Items = append(m.Items, it)
					if c := p.at(); c != ' ' && c != ')' {
						return nil, p.fail(`expected space or ")"`)
					}
				}
				if m.Params, err = p.params(); err != nil {
					return nil, err
				}
			} else {
				it, err := p.item()
				if err != nil {
					return nil, err
				}
				m.Item = it
			}
		} else {
			ps, err := p.params()
			if err != nil {
				return nil, err
			}
			m.Item = Item{Value: true, Params: ps}
		}
		m.Raw = p.s[start:p.i]
		if _, dup := d.Members[k]; dup && rejectDuplicates {
			return nil, p.fail(`duplicate member "` + k + `"`)
		}
		if _, seen := d.Members[k]; !seen {
			d.Keys = append(d.Keys, k)
		}
		d.Members[k] = m
		for p.at() == ' ' || p.at() == '\t' {
			p.i++
		}
		if p.i >= len(p.s) {
			return d, nil
		}
		if p.at() != ',' {
			return nil, p.fail(`expected ","`)
		}
		p.i++
		for p.at() == ' ' || p.at() == '\t' {
			p.i++
		}
		if p.i >= len(p.s) {
			return nil, p.fail("trailing comma")
		}
	}
}
