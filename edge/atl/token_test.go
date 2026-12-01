package atl

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"testing"
)

func b64j(v any) string {
	b, _ := json.Marshal(v)
	return base64.RawURLEncoding.EncodeToString(b)
}

// A token whose Ed25519 signature is genuine is still refused when its header does not say EdDSA, or names another
// key, or has no explicit type: only the check itself stands in the way.
func TestVerifyTokenChecksEveryHeaderField(t *testing.T) {
	seed := sha256.Sum256([]byte("atl-test-key:go-token"))
	priv := ed25519.NewKeyFromSeed(seed[:])
	pub := priv.Public().(ed25519.PublicKey)
	did := "did:jwk:" + b64j(map[string]string{"kty": "OKP", "crv": "Ed25519", "x": base64.RawURLEncoding.EncodeToString(pub)})
	other := "did:jwk:" + b64j(map[string]string{"kty": "OKP", "crv": "Ed25519", "x": base64.RawURLEncoding.EncodeToString(make([]byte, 32))})
	make := func(header map[string]any) string {
		in := b64j(header) + "." + b64j(map[string]any{"iss": did, "sub": "x"})
		return in + "." + base64.RawURLEncoding.EncodeToString(ed25519.Sign(priv, []byte(in)))
	}
	if _, typ, err := VerifyToken(make(map[string]any{"alg": "EdDSA", "typ": "atl-mandate+jwt", "kid": did + "#0"})); err != nil || typ != "atl-mandate" {
		t.Fatalf("control: a correct token is refused: %v", err)
	}
	for name, h := range map[string]map[string]any{
		"another algorithm": {"alg": "HS256", "typ": "atl-mandate+jwt", "kid": did + "#0"},
		"no type":           {"alg": "EdDSA", "kid": did + "#0"},
		"type without +jwt": {"alg": "EdDSA", "typ": "atl-mandate", "kid": did + "#0"},
		"key of another":    {"alg": "EdDSA", "typ": "atl-mandate+jwt", "kid": other + "#0"},
	} {
		if _, _, err := VerifyToken(make(h)); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	if Thumbprint(ed25519.PublicKey(mustB64("11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo"))) != "kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k" {
		t.Error("RFC 8037 A.3 thumbprint")
	}
}

func mustB64(s string) []byte {
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		panic(err)
	}
	return b
}
