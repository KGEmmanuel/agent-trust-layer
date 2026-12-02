package atl

import (
	"strconv"
	"testing"
)

// BenchmarkVerifyToolCall: all ten steps on an accepted level-2 transfer, each call freshly signed (new nonce), on a
// "repeat" mandate so that consumption is recorded but never blocks. Signing is done before the timer starts.
func BenchmarkVerifyToolCall(b *testing.B) {
	t := &testing.T{}
	k := newKit()
	v, _ := NewToolVerifier(k.config(bankPolicy, bankClassify))
	m := k.mandate("bench", "repeat", transferScope(250000))
	calls := make([]any, b.N)
	for i := range calls {
		calls[i] = k.call(t, strconv.Itoa(i), "transfer", xaf(1000), 2, "transfer", m, "b"+strconv.Itoa(i), false)
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if d := v.VerifyToolCall(calls[i]); d.Decision != "accept" {
			b.Fatalf("not accepted: %+v", d)
		}
	}
}
