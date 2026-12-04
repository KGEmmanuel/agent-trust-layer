package atl

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
)

// Giving back what an accepted call spent (proposed for Draft 0.5, see spec/proposals/0.5-release.md).
//
// Step 10 spends the mandate BEFORE the action runs, because a verifier that spent afterwards would let two calls pass on
// one budget. The cost is that an action which then does not take place has still been paid for out of the person's
// mandate. Release corrects that, under one rule: a spend is given back only when the relying party KNOWS the action did
// not take place. A call that may have run (a timeout after it was sent, a broken connection, a 5xx with no statement)
// stays spent: giving a budget back for a transfer that did happen is a loss for the person, and a spent budget for a
// transfer that did not is an inconvenience the relying party can settle. The asymmetry is deliberate.
//
// A process that stops between spending and releasing leaves the mandate spent: the same side of that asymmetry.

// spending is what one accepted call consumed, with an identifier drawn for it, so that it is given back at most once.
type spending struct {
	id      string
	entries []Consumption
}

func newSpending(entries []Consumption) *spending {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return nil // no identifier, no release: the mandate stays spent
	}
	return &spending{id: hex.EncodeToString(b), entries: entries}
}

// MandateReleaser is a MandateStore that can give back what one accepted call spent. Release applies to every mandate of
// the chain or to none, and at most once for an id: false when that id was already released. It never brings a count or
// an amount below zero.
type MandateReleaser interface {
	Release(id string, entries []Consumption, now int64) (bool, error)
}

// ErrNoRelease is returned when the configured MandateStore cannot give a spend back.
var ErrNoRelease = errors.New("the mandate store does not implement Release")

// Spent reports whether accepting the call consumed a mandate, so that there is something to give back.
func (d Decision) Spent() bool { return d.spent != nil }

// Release gives back what accepting the call spent. Call it only when the action is KNOWN not to have taken place.
// False, with no error, when there was nothing to give back or it was already given back.
func (t *ToolVerifier) Release(d Decision) (bool, error) {
	if d.spent == nil {
		return false, nil
	}
	r, ok := t.tc.Mandates.(MandateReleaser)
	if !ok {
		return false, ErrNoRelease
	}
	return r.Release(d.spent.id, d.spent.entries, t.cfg.Now())
}

// Release gives one spend back. The identifiers already released are remembered until the mandates expire.
func (s *MemoryMandateStore) Release(id string, entries []Consumption, now int64) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.released == nil {
		s.released = map[string]int64{}
	}
	for k, exp := range s.released {
		if exp < now {
			delete(s.released, k)
		}
	}
	if _, done := s.released[id]; done {
		return false, nil
	}
	keep := now
	for _, e := range entries {
		if e.Exp > keep {
			keep = e.Exp
		}
		st := s.state[e.JTI]
		if st == nil {
			continue // the mandate expired meanwhile: nothing is left to give back
		}
		if st.used > 0 {
			st.used--
		}
		if e.Use == "budget" && e.Max != nil {
			st.spent[e.Intent] = max(st.spent[e.Intent]-e.Amount, 0)
		}
	}
	s.released[id] = keep
	return true, nil
}

// releaseScript marks the spend as released, or stops when it already was; then gives back on every mandate of the chain
// that still has a record. KEYS[1] is the marker; the others are the mandates' keys. ARGV[1] is the marker's lifetime in
// seconds; then, for each mandate, its way of use, its intent, the amount and its maximum (-1 for none).
const releaseScript = `
if not redis.call('SET', KEYS[1], '1', 'NX', 'EX', ARGV[1]) then return 0 end
for i = 2, #KEYS do
  local key = KEYS[i]
  local b = 1 + (i - 2) * 4
  local use, intent, amount, max = ARGV[b+1], ARGV[b+2], tonumber(ARGV[b+3]), tonumber(ARGV[b+4])
  if redis.call('EXISTS', key) == 1 then
    if tonumber(redis.call('HGET', key, 'used') or '0') > 0 then redis.call('HINCRBY', key, 'used', -1) end
    if use == 'budget' and max >= 0 then
      local spent = tonumber(redis.call('HGET', key, 'spent:' .. intent) or '0')
      local back = amount
      if back > spent then back = spent end
      redis.call('HINCRBY', key, 'spent:' .. intent, -back)
    end
  end
end
return 1`

// Release gives one spend back, atomically and at most once, whichever process asks.
func (s *RedisStore) Release(id string, entries []Consumption, now int64) (bool, error) {
	if len(entries) == 0 {
		return false, nil
	}
	keep := int64(1)
	args := []string{"EVAL", releaseScript, strconv.Itoa(len(entries) + 1), s.prefix + ":released:" + id}
	for _, e := range entries {
		args = append(args, s.prefix+":mandate:"+e.JTI)
		if ttl := e.Exp + maxSkew - now; ttl > keep {
			keep = ttl
		}
	}
	args = append(args, strconv.FormatInt(keep, 10))
	for _, e := range entries {
		limit := int64(-1)
		if e.Max != nil {
			limit = *e.Max
		}
		args = append(args, e.Use, e.Intent, strconv.FormatInt(e.Amount, 10), strconv.FormatInt(limit, 10))
	}
	reply, err := s.do(args...)
	if err != nil {
		return false, err
	}
	n, ok := reply.(int64)
	if !ok {
		return false, fmt.Errorf("redis: unexpected answer to the release script: %v", reply)
	}
	return n == 1, nil
}

var _ MandateReleaser = (*MemoryMandateStore)(nil)
var _ MandateReleaser = (*RedisStore)(nil)
