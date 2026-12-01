package atl

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The Go edge verifier held to the vectors the JavaScript reference publishes: for every request, the same decision,
// level, reason and identification as the reference's edge mode.

type vectorFile struct {
	Now          int64 `json:"now"`
	RelyingParty struct {
		Origin         string                       `json:"origin"`
		TrustAnchors   []string                     `json:"trustAnchors"`
		WebBotAuthKeys map[string]map[string]string `json:"webBotAuthKeys"`
	} `json:"relyingParty"`
	Vectors []struct {
		Name    string `json:"name"`
		Request struct {
			Method  string            `json:"method"`
			URL     string            `json:"url"`
			Headers map[string]string `json:"headers"`
			Body    *string           `json:"body"`
		} `json:"request"`
		ExpectEdge struct {
			Decision   string  `json:"decision"`
			Level      int     `json:"level"`
			Reason     *string `json:"reason"`
			Identified bool    `json:"identified"`
		} `json:"expectEdge"`
	} `json:"vectors"`
}

func loadVectors(t *testing.T) *vectorFile {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "test-vectors", "vectors.json"))
	if err != nil {
		t.Fatalf("vectors not found: %v", err)
	}
	var f vectorFile
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return &f
}

// ConfigFromVectors builds the configuration the vectors were made for.
func configFromVectors(t *testing.T, f *vectorFile) Config {
	keys := map[string]WBAKey{}
	for jkt, k := range f.RelyingParty.WebBotAuthKeys {
		x, err := base64.RawURLEncoding.DecodeString(k["x"])
		if err != nil {
			t.Fatal(err)
		}
		keys[jkt] = WBAKey{Public: ed25519.PublicKey(x), Operator: k["operator"]}
	}
	return Config{Origin: f.RelyingParty.Origin, TrustAnchors: f.RelyingParty.TrustAnchors, WBAKeys: keys, Now: func() int64 { return f.Now }}
}

func lower(h map[string]string) map[string]string {
	out := map[string]string{}
	for k, v := range h {
		out[strings.ToLower(k)] = v
	}
	return out
}

func TestVectors(t *testing.T) {
	f := loadVectors(t)
	if len(f.Vectors) < 40 {
		t.Fatalf("control: only %d vectors", len(f.Vectors))
	}
	outcomes := map[string]int{}
	for _, vec := range f.Vectors {
		t.Run(vec.Name, func(t *testing.T) {
			v, err := NewVerifier(configFromVectors(t, f)) // a fresh verifier: vectors are independent
			if err != nil {
				t.Fatal(err)
			}
			var body []byte
			if vec.Request.Body != nil {
				body = []byte(*vec.Request.Body)
			}
			got := v.Verify(Request{Method: vec.Request.Method, URL: vec.Request.URL, Headers: lower(vec.Request.Headers), Body: body})
			want := vec.ExpectEdge
			wantReason := ""
			if want.Reason != nil {
				wantReason = *want.Reason
			}
			if got.Decision != want.Decision || got.Level != want.Level || got.Reason != wantReason || got.Identified != want.Identified {
				t.Errorf("got %s/L%d/%q/identified=%v, want %s/L%d/%q/identified=%v", got.Decision, got.Level, got.Reason, got.Identified, want.Decision, want.Level, wantReason, want.Identified)
			}
			outcomes[got.Decision+"/"+got.Reason]++
		})
	}
	if outcomes["pass/"] == 0 || len(outcomes) < 5 {
		t.Errorf("control: the vectors exercise too few outcomes: %v", outcomes)
	}
}

func TestReplayOperatorCacheAndRevocation(t *testing.T) {
	f := loadVectors(t)
	var l2 *Request
	var byDigest *Request
	for _, vec := range f.Vectors {
		r := Request{Method: vec.Request.Method, URL: vec.Request.URL, Headers: lower(vec.Request.Headers)}
		if vec.Request.Body != nil {
			r.Body = []byte(*vec.Request.Body)
		}
		switch vec.Name {
		case "l2-book":
			l2 = &r
		case "operator-by-digest-unknown":
			byDigest = &r
		}
	}
	v, _ := NewVerifier(configFromVectors(t, f))
	if got := v.Verify(*l2); got.Decision != "pass" || got.Level != 1 || got.Claimed != 2 {
		t.Fatalf("first: %+v", got)
	}
	if got := v.Verify(*l2); got.Reason != "replay" {
		t.Fatalf("replay not caught: %+v", got)
	}
	// The verifier now holds the operator bundle sent inline above: the same operator by digest passes.
	if got := v.Verify(*byDigest); got.Decision != "pass" {
		t.Fatalf("operator by digest after learning it: %+v", got)
	}
	cfg := configFromVectors(t, f)
	agent := ""
	cfg.Revoked = func(did string) bool { return did == agent }
	rv, _ := NewVerifier(cfg)
	agent = strings.Split(strings.Split(l2.Headers["agent-trust"], `agent-id="`)[1], `"`)[0]
	if got := rv.Verify(*l2); got.Reason != "revoked" || !got.Identified {
		t.Fatalf("revocation: %+v", got)
	}
}

func TestStatelessL1(t *testing.T) {
	f := loadVectors(t)
	cfg := configFromVectors(t, f)
	cfg.StatelessL1 = true
	v, _ := NewVerifier(cfg)
	for _, vec := range f.Vectors {
		if vec.Name != "l1-search" {
			continue
		}
		r := Request{Method: vec.Request.Method, URL: vec.Request.URL, Headers: lower(vec.Request.Headers)}
		for i := 0; i < 2; i++ {
			if got := v.Verify(r); got.Decision != "pass" {
				t.Fatalf("stateless L1 attempt %d: %+v", i, got)
			}
		}
		return
	}
	t.Fatal("control: vector l1-search not found")
}

func TestParseDictionaryRejectsMalformedInput(t *testing.T) {
	for _, bad := range []string{"a=", "a=1,", `a="x`, "a=:@@:", "a=1.5", "A=1", "a=(1 2", "a=1 b=2"} {
		if _, err := ParseDictionary(bad, false); err == nil {
			t.Errorf("%q parsed", bad)
		}
	}
	if _, err := ParseDictionary("a=1, a=2", true); err == nil {
		t.Error("duplicate accepted")
	}
	d, err := ParseDictionary(`sig=("@method" "@target-uri");created=5;keyid="k", n=-12, b=:aGk=:, t=book;x=y`, false)
	if err != nil || d.Members["sig"].Raw != `("@method" "@target-uri");created=5;keyid="k"` || d.Members["n"].Value != int64(-12) || string(d.Members["b"].Value.([]byte)) != "hi" || d.Members["t"].Params["x"] != Token("y") {
		t.Fatalf("round trip: %v %+v", err, d)
	}
}
