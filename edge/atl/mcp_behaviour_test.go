package atl

import (
	"testing"
)

func transferScope(max int64) []map[string]any {
	return []map[string]any{{"intent": "transfer", "maxAmount": max, "currency": "USD"}}
}

func xaf(n int64) map[string]any {
	return map[string]any{"account": "A1", "beneficiary": "B1", "amount": n, "currency": "USD"}
}

func TestToolCallBehaviour(t *testing.T) {
	k := newKit()
	v, err := NewToolVerifier(k.config(bankPolicy, bankClassify))
	if err != nil {
		t.Fatal(err)
	}
	seed := make([]byte, 32)
	seed[0] = 7
	cfg := k.config(bankPolicy, bankClassify)
	cfg.ReceiptSeed = seed
	vr, _ := NewToolVerifier(cfg)

	// Level 1: an identified agent reads a balance.
	if d := v.VerifyToolCall(k.call(t, "1", "get_balance", map[string]any{"account": "A1"}, 1, "balance", "", "n1", false)); d.Decision != "accept" || d.Level != 1 || !d.Identified {
		t.Fatalf("balance at L1: %+v", d)
	}
	// The same message again is a replay.
	msg := k.call(t, "2", "get_balance", map[string]any{"account": "A1"}, 1, "balance", "", "n2", false)
	v.VerifyToolCall(msg)
	if d := v.VerifyToolCall(msg); d.Reason != "replay" {
		t.Errorf("replay: %+v", d)
	}
	// The operator by digest, once the verifier holds the bundle (it learned it from the first call).
	if d := v.VerifyToolCall(k.call(t, "3", "get_balance", map[string]any{"account": "A1"}, 1, "balance", "", "n3", true)); d.Decision != "accept" {
		t.Errorf("operator by digest: %+v", d)
	}
	fresh, _ := NewToolVerifier(k.config(bankPolicy, bankClassify))
	if d := fresh.VerifyToolCall(k.call(t, "4", "get_balance", map[string]any{"account": "A1"}, 1, "balance", "", "n4", true)); d.Reason != "operator-unknown" {
		t.Errorf("operator by digest, unknown to a fresh verifier: %+v", d)
	}

	// Level 2: a budget of $2,500.00 (250,000 cents) is spent across calls, and a receipt is signed for each acceptance.
	budget := k.mandate("m-budget", "budget", transferScope(250000))
	d := vr.VerifyToolCall(k.call(t, "5", "transfer", xaf(150000), 2, "transfer", budget, "n5", false))
	if d.Decision != "accept" || d.Level != 2 || d.Receipt == "" {
		t.Fatalf("first transfer: %+v", d)
	}
	claims, typ, err := VerifyToken(d.Receipt)
	if err != nil || typ != "atl-receipt" || claims["decision"] != "accept" || claims["iss"] != vr.ReceiptDID() {
		t.Errorf("receipt: %v %s %v", err, typ, claims)
	}
	if d := vr.VerifyToolCall(k.call(t, "6", "transfer", xaf(150000), 2, "transfer", budget, "n6", false)); d.Reason != "mandate-exhausted" || d.Receipt != "" {
		t.Errorf("second transfer on the same budget: %+v", d)
	}
	if d := vr.VerifyToolCall(k.call(t, "7", "transfer", xaf(100000), 2, "transfer", budget, "n7", false)); d.Decision != "accept" {
		t.Errorf("what is left of the budget: %+v", d)
	}
	// A single-use mandate: once.
	single := k.mandate("m-single", "single", transferScope(250000))
	v.VerifyToolCall(k.call(t, "8", "transfer", xaf(1000), 2, "transfer", single, "n8", false))
	if d := v.VerifyToolCall(k.call(t, "9", "transfer", xaf(1000), 2, "transfer", single, "n9", false)); d.Reason != "mandate-exhausted" {
		t.Errorf("single-use, second time: %+v", d)
	}
	// Over the limit, and a currency the mandate does not name.
	if d := v.VerifyToolCall(k.call(t, "10", "transfer", xaf(400000), 2, "transfer", k.mandate("m-over", "budget", transferScope(250000)), "n10", false)); d.Reason != "limit-exceeded" {
		t.Errorf("over the limit: %+v", d)
	}
	// Adding a beneficiary needs level 3: the mandate covers it, and the level stops it.
	both := k.mandate("m-both", "single", append(transferScope(250000), map[string]any{"intent": "add-beneficiary"}))
	if d := v.VerifyToolCall(k.call(t, "11", "add_beneficiary", map[string]any{"account": "A1", "name": "N"}, 2, "add-beneficiary", both, "n11", false)); d.Reason != "insufficient-level" || d.Required == nil || *d.Required != 3 || d.Level != 2 {
		t.Errorf("add beneficiary: %+v", d)
	}
	// Revocation.
	cfgR := k.config(bankPolicy, bankClassify)
	cfgR.Revoked = func(did string) bool { return did == k.operator.did }
	vrev, _ := NewToolVerifier(cfgR)
	if d := vrev.VerifyToolCall(k.call(t, "12", "get_balance", map[string]any{"account": "A1"}, 1, "balance", "", "n12", false)); d.Reason != "revoked" || !d.Identified {
		t.Errorf("revoked operator: %+v", d)
	}
	// The refusal answer names the level, never the reason.
	r := MCPRefusal("11", Decision{Decision: "refuse", Required: lvl(3), Reason: "insufficient-level"})
	e := r["error"].(map[string]any)
	if e["code"] != -32001 || e["message"] != "refused" || e["data"].(map[string]any)["requiredLevel"] != 3 {
		t.Errorf("refusal: %v", r)
	}
}
