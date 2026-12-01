package atl

import (
	"sync"
	"time"
)

// Counters of what the edge did, for an operator's dashboard or a demonstration. They are aggregates only: they never
// say which check failed for a given request, so publishing them does not weaken the rule of 8.2 that a refusal names
// no reason. They live in memory and restart from zero with the process.

// StepOf gives the step of 8.1 that a refusal code belongs to: 1 syntax, size and version; 2 freshness; 3 agent
// signature; 4 operator; 5 revocation. 0 for a code the edge does not produce.
func StepOf(code string) int {
	switch code {
	case "malformed", "too-large", "unsupported-version", "unsupported-algorithm":
		return 1
	case "stale", "replay":
		return 2
	case "bad-signature", "bad-digest", "not-covered", "unresolvable-agent", "wrong-target":
		return 3
	case "operator-invalid", "operator-unknown", "untrusted-operator":
		return 4
	case "revoked":
		return 5
	}
	return 0
}

// Stats is safe for concurrent use.
type Stats struct {
	mu       sync.Mutex
	since    time.Time
	requests int64
	passed   map[int]int64 // by level passed on
	refused  map[int]int64 // by step of 8.1; 9 is a level required on this path and not shown
}

func NewStats(now time.Time) *Stats {
	return &Stats{since: now.UTC(), passed: map[int]int64{}, refused: map[int]int64{}}
}

func (s *Stats) pass(level int) {
	s.mu.Lock()
	s.requests++
	s.passed[level]++
	s.mu.Unlock()
}

func (s *Stats) refuse(step int) {
	s.mu.Lock()
	s.requests++
	s.refused[step]++
	s.mu.Unlock()
}

// StatsView is what the edge publishes.
type StatsView struct {
	Since    string           `json:"since"`
	Requests int64            `json:"requests"`
	Passed   map[string]int64 `json:"passed"`  // "level0", "level1"
	Refused  map[string]int64 `json:"refused"` // "step1" … "step5", "step9"
	// Refusals made here are requests the application, and any verification service it pays for, never received.
	RefusedTotal int64 `json:"refusedTotal"`
}

func (s *Stats) View() StatsView {
	s.mu.Lock()
	defer s.mu.Unlock()
	v := StatsView{Since: s.since.Format(time.RFC3339), Requests: s.requests, Passed: map[string]int64{}, Refused: map[string]int64{}}
	for _, l := range []int{0, 1} {
		v.Passed["level"+itoa(l)] = s.passed[l]
	}
	for _, st := range []int{1, 2, 3, 4, 5, 9} {
		v.Refused["step"+itoa(st)] = s.refused[st]
		v.RefusedTotal += s.refused[st]
	}
	return v
}

func itoa(i int) string { return string(rune('0' + i)) }
