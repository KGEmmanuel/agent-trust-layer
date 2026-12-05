package atl

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
)

// A minimal issuer and agent for tests: Go-made identities, tokens and signed tool calls. The cross-language agreement
// is proven by the published vectors and interop/run.mjs; this kit only lets tests build fresh calls.

type ident struct {
	priv ed25519.PrivateKey
	did  string
	kid  string
}

func newIdent(name string) ident {
	seed := sha256.Sum256([]byte("atl-go-test:" + name))
	priv := ed25519.NewKeyFromSeed(seed[:])
	did := DIDFromPublic(priv.Public().(ed25519.PublicKey))
	return ident{priv, did, did + "#" + strings.TrimPrefix(did, "did:key:")}
}

func (i ident) jkt() string { return Thumbprint(i.priv.Public().(ed25519.PublicKey)) }

func signJWT(typ string, claims map[string]any, by ident) string {
	enc := func(v any) string { b, _ := json.Marshal(v); return base64.RawURLEncoding.EncodeToString(b) }
	claims["iss"] = by.did
	in := enc(map[string]any{"alg": "EdDSA", "typ": typ + "+jwt", "kid": by.kid}) + "." + enc(claims)
	return in + "." + base64.RawURLEncoding.EncodeToString(ed25519.Sign(by.priv, []byte(in)))
}

type kit struct {
	agent, operator, anchor, principal, personhood ident
	origin                                         string
	now                                            int64
}

func newKit() *kit {
	return &kit{newIdent("agent"), newIdent("operator"), newIdent("anchor"), newIdent("principal"), newIdent("personhood"), "https://bank.example", 1796112000}
}

func (k *kit) config(policy map[string]Rule, classify func(string, map[string]any) Action) ToolConfig {
	return ToolConfig{
		Config:           Config{Origin: k.origin, TrustAnchors: []string{k.anchor.did}, Now: func() int64 { return k.now }},
		PrincipalIssuers: []string{k.personhood.did},
		Policy:           policy,
		Classify:         classify,
	}
}

func (k *kit) bundle() string {
	op := signJWT("atl-operator-attestation", map[string]any{"sub": k.agent.did, "cnf": map[string]any{"jkt": k.agent.jkt()}, "iat": k.now, "exp": k.now + 3600}, k.operator)
	an := signJWT("atl-anchor-attestation", map[string]any{"sub": k.operator.did, "iat": k.now, "exp": k.now + 3600}, k.anchor)
	return op + "~" + an
}

func (k *kit) mandate(jti, use string, scope []map[string]any) string {
	s := make([]any, len(scope))
	for i := range scope {
		s[i] = scope[i]
	}
	return signJWT("atl-mandate", map[string]any{"sub": k.agent.did, "cnf": map[string]any{"jkt": k.agent.jkt()}, "aud": k.origin, "nbf": k.now - 60, "exp": k.now + 3600, "jti": jti, "scope": s, "use": use, "depth": 0}, k.principal)
}

func (k *kit) proof() string {
	return signJWT("atl-principal-proof", map[string]any{"sub": k.principal.did, "attr": "verified-principal", "aud": k.origin, "exp": k.now + 3600}, k.personhood)
}

// call builds a signed tools/call message, as an agent would send it, decoded as the verifier receives it.
func (k *kit) call(t *testing.T, id, tool string, args map[string]any, level int, intent, mandate, nonce string, byDigest bool) any {
	t.Helper()
	at := map[string]any{"atlVersion": "0.3", "agentId": k.agent.did, "trustLevel": level, "created": k.now, "expires": k.now + 60, "nonce": nonce}
	if byDigest {
		h := sha256.Sum256([]byte(k.bundle()))
		at["operatorDigest"] = base64.RawURLEncoding.EncodeToString(h[:])
	} else {
		at["operator"] = k.bundle()
	}
	if intent != "" {
		at["intent"] = intent
	}
	if mandate != "" {
		at["mandate"], at["principal"] = mandate, k.proof()
	}
	// Round-trip through JSON so that numbers are what a verifier decodes.
	argsJSON, _ := json.Marshal(args)
	argsVal, _ := DecodeJSON(argsJSON)
	atJSON, _ := json.Marshal(at)
	atVal, _ := DecodeJSON(atJSON)
	atm := atVal.(map[string]any)
	d, err := ArgumentsDigest(argsVal)
	if err != nil {
		t.Fatal(err)
	}
	atm["argumentsDigest"] = d
	in, err := MCPSigningInput(tool, k.origin, atm)
	if err != nil {
		t.Fatal(err)
	}
	atm["signature"] = base64.RawURLEncoding.EncodeToString(ed25519.Sign(k.agent.priv, in))
	return map[string]any{"jsonrpc": "2.0", "id": id, "method": "tools/call", "params": map[string]any{"name": tool, "arguments": argsVal, "_meta": map[string]any{"agentTrust": atm}}}
}

func lvl(n int) *int { return &n }

// The bank's tools, as the ATL Bank demonstration classifies them.
var bankPolicy = map[string]Rule{"balance": {MinLevel: lvl(1)}, "transfer": {MinLevel: lvl(2)}, "add-beneficiary": {MinLevel: lvl(3)}}

func bankClassify(tool string, args map[string]any) Action {
	switch tool {
	case "get_balance":
		return Action{Intent: "balance"}
	case "transfer":
		a := Action{Intent: "transfer"}
		if n, ok := integer(args["amount"]); ok {
			a.Amount = &n
		}
		a.Currency, _ = args["currency"].(string)
		return a
	case "add_beneficiary":
		return Action{Intent: "add-beneficiary"}
	}
	return Action{}
}

// callByDigest builds a signed level-2 tools/call that designates the operator attestation, the mandate and the
// principal proof by their digests (proposed for Draft 0.5).
func (k *kit) callByDigest(t *testing.T, id, tool string, args map[string]any, intent, mandate, nonce string) any {
	t.Helper()
	b64 := func(v string) string {
		h := sha256.Sum256([]byte(v))
		return base64.RawURLEncoding.EncodeToString(h[:])
	}
	at := map[string]any{"atlVersion": "0.3", "agentId": k.agent.did, "trustLevel": 2, "created": k.now, "expires": k.now + 60, "nonce": nonce,
		"operatorDigest": b64(k.bundle()), "mandateDigest": b64(mandate), "principalDigest": b64(k.proof()), "intent": intent}
	argsJSON, _ := json.Marshal(args)
	argsVal, _ := DecodeJSON(argsJSON)
	atJSON, _ := json.Marshal(at)
	atVal, _ := DecodeJSON(atJSON)
	atm := atVal.(map[string]any)
	d, err := ArgumentsDigest(argsVal)
	if err != nil {
		t.Fatal(err)
	}
	atm["argumentsDigest"] = d
	in, err := MCPSigningInput(tool, k.origin, atm)
	if err != nil {
		t.Fatal(err)
	}
	atm["signature"] = base64.RawURLEncoding.EncodeToString(ed25519.Sign(k.agent.priv, in))
	return map[string]any{"jsonrpc": "2.0", "id": id, "method": "tools/call", "params": map[string]any{"name": tool, "arguments": argsVal, "_meta": map[string]any{"agentTrust": atm}}}
}
