package atl

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Mandate revocation (proposed for Draft 0.5): the Go verifier held to the vectors the JavaScript reference publishes,
// over HTTP (VerifyRequest) and MCP (VerifyToolCall), with and without the relying party's list.
func TestMandateRevocationVectors(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "test-vectors", "mandate-revocation-vectors.json"))
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Now          int64 `json:"now"`
		RelyingParty struct {
			fullRP
			Revoked []string `json:"revoked"`
		} `json:"relyingParty"`
		Vectors []struct {
			Name    string          `json:"name"`
			Binding string          `json:"binding"`
			Request vecRequest      `json:"request"`
			Message json.RawMessage `json:"message"`
			Action  vecAction       `json:"action"`
			Expect  struct {
				Decision   string  `json:"decision"`
				Level      int     `json:"level"`
				Reason     *string `json:"reason"`
				Identified bool    `json:"identified"`
			} `json:"expect"`
		} `json:"vectors"`
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	revoked := map[string]bool{}
	for _, r := range f.RelyingParty.Revoked {
		revoked[r] = true
	}
	if len(f.Vectors) < 6 || len(revoked) < 4 {
		t.Fatalf("control: %d vectors, %d entries", len(f.Vectors), len(revoked))
	}
	decide := func(t *testing.T, withList bool, i int) Decision {
		v := f.Vectors[i]
		action := v.Action.action()
		tc := ToolConfig{
			Config:           Config{Origin: f.RelyingParty.Origin, TrustAnchors: f.RelyingParty.TrustAnchors, Now: func() int64 { return f.Now }},
			PrincipalIssuers: f.RelyingParty.PrincipalIssuers,
			Policy:           f.RelyingParty.Policy,
			ClassifyRequest:  func(Request) Action { return action },
			Classify:         func(string, map[string]any) Action { return action },
		}
		if withList {
			tc.Revoked = func(id string) bool { return revoked[id] }
		}
		tv, err := NewToolVerifier(tc)
		if err != nil {
			t.Fatal(err)
		}
		if v.Binding == "mcp" {
			msg, err := DecodeJSON(v.Message)
			if err != nil {
				t.Fatal(err)
			}
			return tv.VerifyToolCall(msg)
		}
		return tv.VerifyRequest(v.Request.request())
	}
	outcomes := map[string]int{}
	for i, v := range f.Vectors {
		t.Run(v.Name, func(t *testing.T) {
			want := ""
			if v.Expect.Reason != nil {
				want = *v.Expect.Reason
			}
			got := decide(t, true, i)
			if got.Decision != v.Expect.Decision || got.Level != v.Expect.Level || got.Reason != want || got.Identified != v.Expect.Identified {
				t.Errorf("got %s/L%d/%q/identified=%v (%s), want %s/L%d/%q/identified=%v", got.Decision, got.Level, got.Reason, got.Identified, got.Detail, v.Expect.Decision, v.Expect.Level, want, v.Expect.Identified)
			}
			outcomes[got.Decision+"/"+got.Reason]++
			if without := decide(t, false, i); without.Decision != "accept" {
				t.Errorf("without the list: %s/%s (%s)", without.Decision, without.Reason, without.Detail)
			}
		})
	}
	if outcomes["accept/"] == 0 || outcomes["refuse/revoked"] < 3 {
		t.Errorf("control: outcomes %v", outcomes)
	}
	// The entry format is the one the reference writes.
	if id := MandateRevocationID("did:key:zA", "j-1"); id != "urn:atl:mandate:did:key:zA:j-1" || !strings.HasPrefix(id, MandateRevocationPrefix) {
		t.Fatalf("entry format: %s", id)
	}
}
