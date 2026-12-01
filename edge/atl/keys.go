package atl

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"strings"
)

// Self-certifying identifiers: did:key and did:jwk carry the Ed25519 key in the identifier itself, so resolving one never
// opens a connection (specification 5.2).

const b58Alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

func base58Decode(s string) ([]byte, error) {
	n := new(big.Int)
	for _, c := range s {
		i := strings.IndexRune(b58Alphabet, c)
		if i < 0 {
			return nil, errors.New("bad base58 character")
		}
		n.Mul(n, big.NewInt(58)).Add(n, big.NewInt(int64(i)))
	}
	zeros := len(s) - len(strings.TrimLeft(s, "1"))
	return append(make([]byte, zeros), n.Bytes()...), nil
}

// ResolveDID returns the Ed25519 key named by a did:key or did:jwk identifier, or a DID URL of one.
func ResolveDID(didOrURL string) (ed25519.PublicKey, error) {
	did, _, _ := strings.Cut(didOrURL, "#")
	switch {
	case strings.HasPrefix(did, "did:key:z"):
		b, err := base58Decode(did[len("did:key:z"):])
		if err != nil {
			return nil, err
		}
		if len(b) != 34 || b[0] != 0xed || b[1] != 0x01 {
			return nil, errors.New("did:key is not an Ed25519 key")
		}
		return ed25519.PublicKey(b[2:]), nil
	case strings.HasPrefix(did, "did:jwk:"):
		raw, err := base64.RawURLEncoding.DecodeString(did[len("did:jwk:"):])
		if err != nil {
			return nil, errors.New("did:jwk does not decode")
		}
		var jwk map[string]any
		if json.Unmarshal(raw, &jwk) != nil {
			return nil, errors.New("did:jwk does not decode")
		}
		x, _ := jwk["x"].(string)
		if jwk["kty"] != "OKP" || jwk["crv"] != "Ed25519" || jwk["d"] != nil || x == "" {
			return nil, errors.New("did:jwk is not an Ed25519 public key")
		}
		k, err := base64.RawURLEncoding.DecodeString(x)
		if err != nil || len(k) != ed25519.PublicKeySize {
			return nil, errors.New("did:jwk key has the wrong length")
		}
		return ed25519.PublicKey(k), nil
	}
	return nil, errors.New("unsupported DID method (did:key and did:jwk only)")
}

// Thumbprint is the RFC 7638 thumbprint of an Ed25519 key, base64url: the value of cnf.jkt.
func Thumbprint(k ed25519.PublicKey) string {
	h := sha256.Sum256([]byte(`{"crv":"Ed25519","kty":"OKP","x":"` + base64.RawURLEncoding.EncodeToString(k) + `"}`))
	return base64.RawURLEncoding.EncodeToString(h[:])
}

var reB64URL = func(s string) bool {
	if s == "" {
		return false
	}
	for _, c := range s {
		if !(c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-' || c == '_') {
			return false
		}
	}
	return true
}

// VerifyToken checks a typed JWT (specification 5.7) and returns its claims and its type without the "+jwt" suffix.
// It does not check validity periods: the caller does.
func VerifyToken(tok string) (map[string]any, string, error) {
	parts := strings.Split(tok, ".")
	if len(parts) != 3 || !reB64URL(parts[0]) || !reB64URL(parts[1]) || !reB64URL(parts[2]) {
		return nil, "", errors.New("malformed token")
	}
	hb, err1 := base64.RawURLEncoding.DecodeString(parts[0])
	cb, err2 := base64.RawURLEncoding.DecodeString(parts[1])
	sig, err3 := base64.RawURLEncoding.DecodeString(parts[2])
	var header, claims map[string]any
	if err1 != nil || err2 != nil || err3 != nil || json.Unmarshal(hb, &header) != nil || json.Unmarshal(cb, &claims) != nil {
		return nil, "", errors.New("token does not decode")
	}
	if header["alg"] != "EdDSA" {
		return nil, "", errors.New("unsupported algorithm")
	}
	typ, _ := header["typ"].(string)
	if !strings.HasSuffix(typ, "+jwt") {
		return nil, "", errors.New("token has no explicit type")
	}
	iss, _ := claims["iss"].(string)
	kid, _ := header["kid"].(string)
	if iss == "" {
		return nil, "", errors.New("token has no issuer")
	}
	if kidDID, _, _ := strings.Cut(kid, "#"); kid == "" || kidDID != iss {
		return nil, "", errors.New("kid is not a key of the issuer")
	}
	key, err := ResolveDID(kid)
	if err != nil {
		return nil, "", errors.New("issuer cannot be resolved: " + err.Error())
	}
	if !ed25519.Verify(key, []byte(parts[0]+"."+parts[1]), sig) {
		return nil, "", errors.New("signature does not verify")
	}
	return claims, strings.TrimSuffix(typ, "+jwt"), nil
}

// intClaim returns a JSON number claim as an integer, and whether it was one.
func intClaim(v any) (int64, bool) {
	f, ok := v.(float64)
	if !ok || f != float64(int64(f)) {
		return 0, false
	}
	return int64(f), true
}
