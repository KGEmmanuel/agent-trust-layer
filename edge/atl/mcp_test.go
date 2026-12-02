package atl

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

type mcpVectorFile struct {
	Now          int64 `json:"now"`
	RelyingParty struct {
		Origin           string          `json:"origin"`
		TrustAnchors     []string        `json:"trustAnchors"`
		PrincipalIssuers []string        `json:"principalIssuers"`
		Policy           map[string]Rule `json:"policy"`
	} `json:"relyingParty"`
	Vectors []struct {
		Name    string          `json:"name"`
		Message json.RawMessage `json:"message"`
		Action  struct {
			Intent   string `json:"intent"`
			Amount   *int64 `json:"amount"`
			Currency string `json:"currency"`
			Payee    string `json:"payee"`
		} `json:"action"`
		Expect struct {
			Decision string  `json:"decision"`
			Level    int     `json:"level"`
			Reason   *string `json:"reason"`
			Required *int    `json:"required"`
		} `json:"expect"`
	} `json:"vectors"`
}

func loadMCPVectors(t *testing.T) *mcpVectorFile {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "test-vectors", "mcp-vectors.json"))
	if err != nil {
		t.Fatal(err)
	}
	var f mcpVectorFile
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return &f
}

func toolConfigFor(f *mcpVectorFile, action func() Action) ToolConfig {
	rp := f.RelyingParty
	return ToolConfig{
		Config:           Config{Origin: rp.Origin, TrustAnchors: rp.TrustAnchors, Now: func() int64 { return f.Now }},
		PrincipalIssuers: rp.PrincipalIssuers,
		Policy:           rp.Policy,
		Classify:         func(string, map[string]any) Action { return action() },
	}
}

// Every published MCP vector gets the decision, level, reason and required level the JavaScript reference gives.
func TestMCPVectors(t *testing.T) {
	f := loadMCPVectors(t)
	if len(f.Vectors) < 15 {
		t.Fatalf("control: only %d vectors", len(f.Vectors))
	}
	outcomes := map[string]bool{}
	for _, vec := range f.Vectors {
		t.Run(vec.Name, func(t *testing.T) {
			a := Action{Intent: vec.Action.Intent, Amount: vec.Action.Amount, Currency: vec.Action.Currency, Payee: vec.Action.Payee}
			v, err := NewToolVerifier(toolConfigFor(f, func() Action { return a }))
			if err != nil {
				t.Fatal(err)
			}
			msg, err := DecodeJSON(vec.Message)
			if err != nil {
				t.Fatal(err)
			}
			got := v.VerifyToolCall(msg)
			want := vec.Expect
			wantReason := ""
			if want.Reason != nil {
				wantReason = *want.Reason
			}
			gotReq, wantReq := -1, -1
			if got.Required != nil {
				gotReq = *got.Required
			}
			if want.Required != nil {
				wantReq = *want.Required
			}
			if got.Decision != want.Decision || got.Level != want.Level || got.Reason != wantReason || gotReq != wantReq {
				t.Errorf("got %s/L%d/%q/required %d (%s), want %s/L%d/%q/required %d", got.Decision, got.Level, got.Reason, gotReq, got.Detail, want.Decision, want.Level, wantReason, wantReq)
			}
			outcomes[got.Decision+"/"+got.Reason] = true
		})
	}
	if len(outcomes) < 8 {
		t.Errorf("control: the vectors exercise too few outcomes: %v", outcomes)
	}
}
