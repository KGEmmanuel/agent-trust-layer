package atl

import (
	"errors"
	"fmt"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// Several verifier processes for one relying party: the property is that a mandate is never spent twice, whichever
// process receives the call. The Redis tests need a Redis: ATL_TEST_REDIS_URL=redis://127.0.0.1:6379 (for example
// `docker run --rm -p 6379:6379 redis:7`). Without it they are SKIPPED, and say so: a skipped test is not a passed one.

func redisURL(t *testing.T) string {
	t.Helper()
	u := os.Getenv("ATL_TEST_REDIS_URL")
	if u == "" {
		t.Skip("ATL_TEST_REDIS_URL is not set: the shared-store tests did NOT run")
	}
	return u
}

// verifiers builds n verifiers for one relying party, each with its own store, as n processes would have.
func verifiers(t *testing.T, k *kit, n int, store func(i int) (NonceStore, MandateStore)) []*ToolVerifier {
	t.Helper()
	out := make([]*ToolVerifier, n)
	for i := range out {
		cfg := k.config(bankPolicy, bankClassify)
		cfg.Nonces, cfg.Mandates = store(i)
		v, err := NewToolVerifier(cfg)
		if err != nil {
			t.Fatal(err)
		}
		out[i] = v
	}
	return out
}

// spendConcurrently sends `calls` transfers of 100.00 under one budget mandate of 1,000.00, spread over the verifiers,
// all at once, and counts the accepted ones. Ten fit in the budget.
func spendConcurrently(t *testing.T, k *kit, vs []*ToolVerifier, jti string, calls int) (accepted int64, reasons map[string]int) {
	t.Helper()
	m := k.mandate(jti, "budget", transferScope(100000))
	msgs := make([]any, calls)
	for i := range msgs {
		msgs[i] = k.call(t, fmt.Sprint(i), "transfer", xaf(10000), 2, "transfer", m, fmt.Sprintf("%s-%d", jti, i), false)
	}
	var mu sync.Mutex
	reasons = map[string]int{}
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i, msg := range msgs {
		wg.Add(1)
		go func(v *ToolVerifier, msg any) {
			defer wg.Done()
			<-start
			d := v.VerifyToolCall(msg)
			if d.Decision == "accept" {
				atomic.AddInt64(&accepted, 1)
			}
			mu.Lock()
			reasons[d.Reason]++
			mu.Unlock()
		}(vs[i%len(vs)], msg)
	}
	close(start)
	wg.Wait()
	return accepted, reasons
}

// The control: two processes that keep consumption in memory DO spend a mandate twice. Without this the test below
// could pass for a reason that has nothing to do with the shared store.
func TestTwoProcessesInMemoryDoubleSpend(t *testing.T) {
	k := newKit()
	vs := verifiers(t, k, 2, func(int) (NonceStore, MandateStore) { return nil, NewMemoryMandateStore() })
	accepted, _ := spendConcurrently(t, k, vs, "mem-budget", 40)
	if accepted <= 10 {
		t.Fatalf("control failed: two in-memory processes accepted %d transfers of 100.00 on a 1,000.00 budget; expected more than 10", accepted)
	}
}

// The exit criterion of the roadmap: two processes, one shared store, no double spend under a concurrent test.
func TestTwoProcessesSharedRedisNoDoubleSpend(t *testing.T) {
	url := redisURL(t)
	k := newKit()
	prefix := fmt.Sprintf("atl-test-%d", time.Now().UnixNano())
	vs := verifiers(t, k, 2, func(int) (NonceStore, MandateStore) {
		s, err := NewRedisStore(url, prefix)
		if err != nil {
			t.Fatal(err)
		}
		return s, s
	})
	for round := 0; round < 3; round++ {
		jti := fmt.Sprintf("redis-budget-%d", round)
		accepted, reasons := spendConcurrently(t, k, vs, jti, 40)
		if accepted != 10 || reasons["mandate-exhausted"] != 30 {
			t.Fatalf("round %d: %d accepted, reasons %v; expected exactly 10 accepted and 30 exhausted", round, accepted, reasons)
		}
	}
	// A call accepted by one process is a replay for the other.
	m := k.mandate("redis-single", "single", transferScope(100000))
	msg := k.call(t, "r", "transfer", xaf(10000), 2, "transfer", m, "redis-replay", false)
	if d := vs[0].VerifyToolCall(msg); d.Decision != "accept" {
		t.Fatalf("first call: %+v", d)
	}
	if d := vs[1].VerifyToolCall(msg); d.Decision != "refuse" || d.Reason != "replay" {
		t.Fatalf("the same call at the other process: %+v; expected a replay", d)
	}
	// A single-use mandate spent at one process is spent at the other, with a fresh signature.
	if d := vs[1].VerifyToolCall(k.call(t, "r2", "transfer", xaf(10000), 2, "transfer", m, "redis-replay-2", false)); d.Reason != "mandate-exhausted" {
		t.Fatalf("single-use mandate at the other process: %+v", d)
	}
}

func TestRedisURLAndUnreachable(t *testing.T) {
	for _, bad := range []string{"", "http://x", "redis://", "redis://h:1/x"} {
		if _, err := NewRedisStore(bad, "p"); err == nil {
			t.Errorf("%q accepted", bad)
		}
	}
	// Nothing listens on port 1: the store refuses to start rather than start without its shared state.
	if _, err := NewRedisStore("redis://127.0.0.1:1", "p"); err == nil {
		t.Error("an unreachable Redis was accepted at start")
	}
}

type failingStore struct{}

func (failingStore) Add(string, string, int64, int64) (bool, error) {
	return false, errors.New("connection refused")
}
func (failingStore) Consume([]Consumption, int64) (bool, error) {
	return false, errors.New("connection refused")
}

type okNonces struct{}

func (okNonces) Add(string, string, int64, int64) (bool, error) { return true, nil }

// A store that cannot answer refuses the call: it is never let through unchecked.
func TestStoreUnavailableFailsClosed(t *testing.T) {
	k := newKit()
	m := k.mandate("down", "budget", transferScope(100000))
	v := verifiers(t, k, 1, func(int) (NonceStore, MandateStore) { return failingStore{}, nil })[0]
	if d := v.VerifyToolCall(k.call(t, "1", "transfer", xaf(10000), 2, "transfer", m, "down-1", false)); d.Decision != "refuse" || d.Reason != "store-unavailable" {
		t.Fatalf("nonce store down: %+v", d)
	}
	v = verifiers(t, k, 1, func(int) (NonceStore, MandateStore) { return okNonces{}, failingStore{} })[0]
	if d := v.VerifyToolCall(k.call(t, "2", "transfer", xaf(10000), 2, "transfer", m, "down-2", false)); d.Decision != "refuse" || d.Reason != "store-unavailable" {
		t.Fatalf("mandate store down: %+v", d)
	}
}
