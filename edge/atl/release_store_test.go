package atl

import (
	"fmt"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
)

// The release, at the level of the store, on BOTH stores: in memory, and Redis. The Redis here is miniredis, a Redis
// written in Go that runs inside the test and executes the Lua scripts, so these tests need nothing installed and are
// never skipped. (redis_test.go still has tests against a real Redis, which are skipped without ATL_TEST_REDIS_URL.)
//
// What is proved, on each store:
//   - a release is bound to one recorded spend: it gives back what was recorded, once, and nothing else;
//   - no sequence of releases, repeated, concurrent, invented or aimed elsewhere, brings a count below zero or makes
//     room that the mandate never had, on a parent or on a child;
//   - a released request is still a replay: only a freshly signed request can use what was given back.

const relNow, relExp = int64(1_800_000_000), int64(1_800_003_600)

// backend is one store under test, with a way to read what it holds for a mandate.
type backend struct {
	name  string
	store MandateReleaser
	// state returns the count of uses and the amount spent for an intent, as the store records them; ok is false when
	// the store holds no record for the mandate.
	state func(jti, intent string) (used, spent int64, ok bool)
	// second returns another handle on the same data, as a second process would have.
	second func() MandateReleaser
	nonces func() NonceStore
	// setClock tells the store what time it is, for a store that keeps its own clock (Redis expires keys by its own).
	setClock func(unix int64)
	// tamper overwrites what the store holds for a mandate, as a repair by hand or a partial expiry could.
	tamper func(jti, intent string, used, spent int64)
}

func backends(t *testing.T) []backend {
	t.Helper()
	mem := NewMemoryMandateStore()
	memory := backend{
		name: "memory", store: mem,
		state: func(jti, intent string) (int64, int64, bool) {
			mem.mu.Lock()
			defer mem.mu.Unlock()
			st := mem.state[jti]
			if st == nil {
				return 0, 0, false
			}
			return int64(st.used), st.spent[intent], true
		},
		second:   func() MandateReleaser { return mem },
		nonces:   func() NonceStore { return nil },
		setClock: func(int64) {},
		tamper: func(jti, intent string, used, spent int64) {
			mem.mu.Lock()
			defer mem.mu.Unlock()
			mem.state[jti].used, mem.state[jti].spent[intent] = int(used), spent
		},
	}
	mr := miniredis.RunT(t)
	const prefix = "atl-unit"
	open := func() *RedisStore {
		s, err := NewRedisStore("redis://"+mr.Addr(), prefix)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(s.Close)
		return s
	}
	rs := open()
	redis := backend{
		name: "redis", store: rs,
		state: func(jti, intent string) (int64, int64, bool) {
			key := prefix + ":mandate:" + jti
			if !mr.Exists(key) {
				return 0, 0, false
			}
			n := func(field string) int64 {
				v := mr.HGet(key, field)
				if v == "" {
					return 0
				}
				x, err := strconv.ParseInt(v, 10, 64)
				if err != nil {
					t.Fatalf("redis holds %q in %s %s", v, key, field)
				}
				return x
			}
			return n("used"), n("spent:" + intent), true
		},
		second:   func() MandateReleaser { return open() },
		nonces:   func() NonceStore { return open() },
		setClock: func(unix int64) { mr.SetTime(time.Unix(unix, 0)) },
		tamper: func(jti, intent string, used, spent int64) {
			mr.HSet(prefix+":mandate:"+jti, "used", strconv.FormatInt(used, 10), "spent:"+intent, strconv.FormatInt(spent, 10))
		},
	}
	return []backend{memory, redis}
}

func budgetEntry(jti string, amount, limit int64) Consumption {
	return Consumption{JTI: jti, Use: "budget", Intent: "pay", Amount: amount, Max: &limit, Exp: relExp}
}
func singleEntry(jti string) Consumption {
	return Consumption{JTI: jti, Use: "single", Intent: "pay", Exp: relExp}
}

type storeT struct {
	t *testing.T
	b backend
}

func (x storeT) consume(id string, want bool, entries ...Consumption) {
	x.t.Helper()
	ok, err := x.b.store.ConsumeFor(id, entries, relNow)
	if err != nil || ok != want {
		x.t.Fatalf("%s: spend %s: got %v (%v), expected %v", x.b.name, id, ok, err, want)
	}
}
func (x storeT) release(id string, want bool, entries ...Consumption) {
	x.t.Helper()
	ok, err := x.b.store.Release(id, entries, relNow)
	if err != nil || ok != want {
		x.t.Fatalf("%s: release %s: got %v (%v), expected %v", x.b.name, id, ok, err, want)
	}
}
func (x storeT) holds(jti string, used, spent int64) {
	x.t.Helper()
	u, s, ok := x.b.state(jti, "pay")
	if !ok || u != used || s != spent {
		x.t.Fatalf("%s: mandate %s holds used=%d spent=%d (recorded: %v), expected used=%d spent=%d", x.b.name, jti, u, s, ok, used, spent)
	}
}

func TestReleaseIsBoundToOneRecordedSpend(t *testing.T) {
	for _, b := range backends(t) {
		x := storeT{t, b}
		parent := func(a int64) Consumption { return budgetEntry("p", a, 300) }
		child := func(a int64) Consumption { return budgetEntry("c", a, 200) }

		// A derived mandate: what the child spends is spent on the parent too.
		x.consume("A", true, parent(180), child(180))
		x.holds("p", 1, 180)
		x.holds("c", 1, 180)
		x.consume("B", false, parent(180), child(180)) // control: neither the child's 200 nor the parent's 300 has room
		x.holds("p", 1, 180)

		// A release for a spend that was never recorded gives nothing back: it cannot be invented.
		x.release("never-spent", false, parent(180), child(180))
		x.holds("p", 1, 180)
		x.holds("c", 1, 180)

		// A release that does not name the mandates of its spend is refused, and the record survives it.
		if ok, err := b.store.Release("A", []Consumption{budgetEntry("someone-else", 180, 300)}, relNow); ok || err != ErrReleaseMismatch {
			t.Fatalf("%s: a release aimed at another mandate: %v, %v", b.name, ok, err)
		}
		if ok, err := b.store.Release("A", []Consumption{parent(180)}, relNow); ok || err != ErrReleaseMismatch {
			t.Fatalf("%s: a release that names only part of the chain: %v, %v", b.name, ok, err)
		}
		x.holds("p", 1, 180)
		x.holds("c", 1, 180)

		// The amount the caller writes is ignored: what comes back is what was recorded.
		x.release("A", true, parent(999_999), child(999_999))
		x.holds("p", 0, 0)
		x.holds("c", 0, 0)

		// The same release again is a no-op, however often it is asked.
		for i := 0; i < 5; i++ {
			x.release("A", false, parent(180), child(180))
		}
		x.holds("p", 0, 0)
		x.holds("c", 0, 0)

		// What came back is exactly what was taken: the limits are where they were.
		x.consume("C", false, parent(201), child(201)) // the child still stops at 200
		x.consume("D", true, parent(200), child(200))
		x.consume("E", false, parent(101)) // 200 + 101 would pass the parent's 300
		x.consume("F", true, parent(100))
		x.holds("p", 2, 300)

		// An identifier is recorded once: a second spend cannot hide behind it.
		x.consume("D", false, budgetEntry("other", 1, 300))
		if _, _, ok := b.state("other", "pay"); ok {
			t.Fatalf("%s: a spend refused for a reused identifier left a record", b.name)
		}

		// Releasing everything, in any order and more than once, ends at zero and never below.
		x.release("F", true, parent(0))
		x.release("D", true, parent(0), child(0))
		x.release("F", false, parent(0))
		x.release("D", false, parent(0), child(0))
		x.holds("p", 0, 0)
		x.holds("c", 0, 0)
	}
}

// A mandate whose own record is gone or lower than a spend's record (it cannot happen through this code; it can after an
// operator's repair or a partial expiry) still never goes below zero.
func TestReleaseNeverGoesBelowZero(t *testing.T) {
	for _, b := range backends(t) {
		x := storeT{t, b}
		x.consume("big", true, budgetEntry("u", 250, 300))
		x.consume("small", true, budgetEntry("u", 50, 300))
		x.release("big", true, budgetEntry("u", 0, 300))
		x.holds("u", 1, 50)
		// The record of "small" says 50 and one use; the mandate holds exactly that. Release it, then try what is left.
		x.release("small", true, budgetEntry("u", 0, 300))
		x.holds("u", 0, 0)
		x.release("small", false, budgetEntry("u", 0, 300))
		x.release("big", false, budgetEntry("u", 0, 300))
		x.holds("u", 0, 0)
		x.consume("after", false, budgetEntry("u", 301, 300))
		x.consume("after", true, budgetEntry("u", 300, 300))

		// The mandate now holds LESS than a spend recorded on it: the release gives back what is there and stops at zero.
		x.consume("recorded-250", true, budgetEntry("low", 250, 300))
		b.tamper("low", "pay", 0, 10)
		x.release("recorded-250", true, budgetEntry("low", 0, 300))
		x.holds("low", 0, 0)
		x.consume("low-after", false, budgetEntry("low", 301, 300))

		// A single-use mandate: used once, given back once, used once.
		x.consume("s1", true, singleEntry("one"))
		x.consume("s2", false, singleEntry("one"))
		x.release("s1", true, singleEntry("one"))
		x.release("s1", false, singleEntry("one"))
		x.holds("one", 0, 0)
		x.consume("s3", true, singleEntry("one"))
		x.consume("s4", false, singleEntry("one"))
		x.release("s2", false, singleEntry("one")) // the refused attempt recorded nothing
		x.holds("one", 1, 0)
	}
}

func TestConcurrentReleasesGiveBackExactlyOnce(t *testing.T) {
	for _, b := range backends(t) {
		x := storeT{t, b}
		other := b.second()
		handle := func(i int) MandateReleaser {
			if i%2 == 0 {
				return b.store
			}
			return other
		}

		// Fifty releases of ONE spend at the same moment, from two processes: one succeeds.
		x.consume("one", true, budgetEntry("cp", 100, 1000), budgetEntry("cc", 100, 500))
		var won atomic.Int64
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := 0; i < 50; i++ {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				<-start
				if ok, err := handle(i).Release("one", []Consumption{budgetEntry("cp", 0, 1000), budgetEntry("cc", 0, 500)}, relNow); err != nil {
					t.Errorf("%s: %v", b.name, err)
				} else if ok {
					won.Add(1)
				}
			}(i)
		}
		close(start)
		wg.Wait()
		if won.Load() != 1 {
			t.Fatalf("%s: %d of 50 concurrent releases of one spend succeeded; expected exactly 1", b.name, won.Load())
		}
		x.holds("cp", 0, 0)
		x.holds("cc", 0, 0)

		// Spends and releases racing on one budget of 1,000 in amounts of 100, from two processes. Whatever the order:
		// the budget is never exceeded, nothing goes below zero, and at the end what is held equals what was spent and
		// not given back.
		var accepted, releasedOK atomic.Int64
		ids := make(chan string, 400)
		start = make(chan struct{})
		for i := 0; i < 200; i++ {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				<-start
				id := fmt.Sprintf("race-%d", i)
				ok, err := handle(i).ConsumeFor(id, []Consumption{budgetEntry("race", 100, 1000)}, relNow)
				if err != nil {
					t.Errorf("%s: %v", b.name, err)
					return
				}
				if !ok {
					return
				}
				accepted.Add(1)
				if u, s, _ := b.state("race", "pay"); s > 1000 || s < 0 || u < 0 {
					t.Errorf("%s: the mandate held used=%d spent=%d during the race", b.name, u, s)
				}
				if i%3 != 0 {
					ids <- id // two spends in three are given back, each asked twice
				}
			}(i)
		}
		var releasers sync.WaitGroup
		for r := 0; r < 4; r++ {
			releasers.Add(1)
			go func(r int) {
				defer releasers.Done()
				<-start
				for id := range ids {
					for twice := 0; twice < 2; twice++ {
						if ok, err := handle(r).Release(id, []Consumption{budgetEntry("race", 0, 1000)}, relNow); err != nil {
							t.Errorf("%s: %v", b.name, err)
						} else if ok {
							releasedOK.Add(1)
						}
					}
				}
			}(r)
		}
		close(start)
		// The releasers run while the spenders do; once every spender has returned, the channel is closed and the
		// releasers drain what is left.
		wg.Wait()
		close(ids)
		releasers.Wait()
		used, held, _ := b.state("race", "pay")
		if want := (accepted.Load() - releasedOK.Load()) * 100; held != want || used != accepted.Load()-releasedOK.Load() || held < 0 || held > 1000 {
			t.Fatalf("%s: after the race the mandate holds used=%d spent=%d; accepted %d, released %d, so expected spent=%d", b.name, used, held, accepted.Load(), releasedOK.Load(), want)
		}
		if accepted.Load() < 10 {
			t.Fatalf("%s: control: only %d spends were accepted on a budget that holds 10 at a time", b.name, accepted.Load())
		}
	}
}

// A released request is still a replay. The mandate's count came back; the request's nonce did not.
func TestReleasedRequestIsStillAReplay(t *testing.T) {
	for _, b := range backends(t) {
		k := newKit()
		// The test kit signs at a fixed date. A Redis expires records by its OWN clock, so it is told the same date:
		// otherwise it would drop the mandate records as already expired, and the test would prove nothing about them.
		b.setClock(k.now)
		build := func() *ToolVerifier {
			cfg := k.config(bankPolicy, bankClassify)
			cfg.Mandates = b.second()
			if n := b.nonces(); n != nil {
				cfg.Nonces = n
			}
			v, err := NewToolVerifier(cfg)
			if err != nil {
				t.Fatal(err)
			}
			return v
		}
		v := build()
		for _, use := range []string{"single", "budget"} {
			jti := "replay-" + use + "-" + b.name
			m := k.mandate(jti, use, transferScope(250000))
			failed := k.call(t, "1", "transfer", xaf(150000), 2, "transfer", m, jti+"-n1", false)
			d := v.VerifyToolCall(failed)
			if d.Decision != "accept" || !d.Spent() {
				t.Fatalf("%s %s: first call: %+v", b.name, use, d)
			}
			if ok, err := v.Release(d); !ok || err != nil {
				t.Fatalf("%s %s: release: %v, %v", b.name, use, ok, err)
			}
			if u, s, _ := b.state(jti, "transfer"); u != 0 || s != 0 {
				t.Fatalf("%s %s: after the release the mandate holds used=%d spent=%d", b.name, use, u, s)
			}
			// The exact bytes of the released call, sent again: a replay, and nothing is spent by the attempt.
			if again := v.VerifyToolCall(failed); again.Decision != "refuse" || again.Reason != "replay" || again.Spent() {
				t.Fatalf("%s %s: the released call replayed: %+v; expected a replay", b.name, use, again)
			}
			if u, s, _ := b.state(jti, "transfer"); u != 0 || s != 0 {
				t.Fatalf("%s %s: the replay changed the mandate: used=%d spent=%d", b.name, use, u, s)
			}
			// On a shared store, the other process refuses the same bytes too.
			if b.name == "redis" {
				if again := build().VerifyToolCall(failed); again.Reason != "replay" {
					t.Fatalf("%s %s: the released call replayed at another process: %+v", b.name, use, again)
				}
			}
			// A freshly signed request for the same action uses what was given back, once.
			fresh := v.VerifyToolCall(k.call(t, "2", "transfer", xaf(150000), 2, "transfer", m, jti+"-n2", false))
			if fresh.Decision != "accept" {
				t.Fatalf("%s %s: a fresh request after the release: %+v", b.name, use, fresh)
			}
			if over := v.VerifyToolCall(k.call(t, "3", "transfer", xaf(150000), 2, "transfer", m, jti+"-n3", false)); over.Reason != "mandate-exhausted" {
				t.Fatalf("%s %s: and only once: %+v", b.name, use, over)
			}
			// Releasing the first, already released, decision again gives nothing back.
			if ok, err := v.Release(d); ok || err != nil {
				t.Fatalf("%s %s: a second release of the same decision: %v, %v", b.name, use, ok, err)
			}
			if u, _, _ := b.state(jti, "transfer"); u != 1 {
				t.Fatalf("%s %s: the mandate holds %d uses, expected 1", b.name, use, u)
			}
		}
	}
}
