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
// What makes a release safe is that it is BOUND TO ONE RECORDED SPEND. When a store that can release accepts a call, it
// writes down, under an identifier drawn for that call, exactly what the call cost on each mandate of the chain. A
// release names that identifier and nothing else: the store gives back what it wrote down and deletes the record, in one
// atomic step. So a release can happen at most once, cannot return more than was taken, cannot be invented for a call
// that spent nothing, and cannot be aimed at another mandate. The caller supplies no amount.
//
// A release changes the mandate's count only. The request that was released stays used: its nonce is still in the nonce
// store, so the same signed bytes are still a replay. To try again the agent signs a new request.
//
// A process that stops between spending and releasing leaves the mandate spent: the same side of the asymmetry.

// spending identifies what one accepted call consumed. id is empty when the store cannot give a spend back.
type spending struct {
	id      string
	entries []Consumption
}

func newSpendID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "" // no identifier, no record, no release: the mandate stays spent
	}
	return hex.EncodeToString(b)
}

// MandateReleaser is a MandateStore that records each spend and can give it back.
//
// ConsumeFor is Consume, and on success it records what was spent under id, until the mandates expire.
//
// Release gives back the spend recorded under id: on every mandate of its chain or on none, and at most once. It
// returns false when no spend is recorded under id (it never was, it was already released, or its mandates expired).
// What is given back is what was recorded, never more than the mandate still shows as spent, and never below zero.
// `entries` names the mandates concerned so that a shared store can be told which records it will touch; an amount in
// it is ignored. A release whose recorded mandates are not all among `entries` is refused with an error.
type MandateReleaser interface {
	MandateStore
	ConsumeFor(id string, entries []Consumption, now int64) (bool, error)
	Release(id string, entries []Consumption, now int64) (bool, error)
}

// Outcomes are what a relying party can observe for an action it accepted, and whether each gives the spend back. This
// table IS the rule of the proposal: only what is KNOWN not to have taken place is given back. test-vectors/
// release-vectors.json carries the same table, and the tests require the two to be equal.
var Outcomes = map[string]bool{
	"performed":                false, // it ran
	"not-sent":                 true,  // the relying party could not deliver the request to what performs it
	"not-performed":            true,  // what performs it said, itself, that it did not
	"confirmation-unavailable": true,  // a confirmation was required and none could be obtained: the relying party stopped it
	"unknown-error":            false, // an error with no statement: it may have run
	"timeout":                  false, // delivered, no answer: it may have run
}

// ReleasesOn reports whether an observed outcome gives the spend back. An outcome that is not in Outcomes is an error:
// an unknown outcome must never be read as "not performed".
func ReleasesOn(outcome string) (bool, error) {
	back, known := Outcomes[outcome]
	if !known {
		return false, fmt.Errorf("unknown outcome %q", outcome)
	}
	return back, nil
}

// ErrNoRelease is returned when the configured MandateStore cannot give a spend back.
var ErrNoRelease = errors.New("the mandate store does not implement Release")

// ErrReleaseMismatch is returned when a release names mandates other than those its spend was recorded on.
var ErrReleaseMismatch = errors.New("the release does not name the mandates its spend was recorded on")

// Spent reports whether accepting the call consumed a mandate.
func (d Decision) Spent() bool { return d.spent != nil }

// Release gives back what accepting the call spent. Call it only when the action is KNOWN not to have taken place.
// False, with no error, when there was nothing to give back or it was already given back.
func (t *ToolVerifier) Release(d Decision) (bool, error) {
	if d.spent == nil {
		return false, nil
	}
	r, ok := t.tc.Mandates.(MandateReleaser)
	if !ok || d.spent.id == "" {
		return false, ErrNoRelease
	}
	return r.Release(d.spent.id, d.spent.entries, t.cfg.Now())
}

// ConsumeFor spends and records the spend under id.
func (s *MemoryMandateStore) ConsumeFor(id string, entries []Consumption, now int64) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if id == "" {
		return false, errors.New("a spend needs an identifier to be recorded")
	}
	if _, taken := s.spends[id]; taken {
		return false, nil
	}
	if !s.consumeLocked(entries, now) {
		return false, nil
	}
	if s.spends == nil {
		s.spends = map[string]recordedSpend{}
	}
	for k, r := range s.spends {
		if r.exp < now {
			delete(s.spends, k)
		}
	}
	keep := now
	for _, e := range entries {
		keep = max(keep, e.Exp)
	}
	s.spends[id] = recordedSpend{entries: append([]Consumption(nil), entries...), exp: keep}
	return true, nil
}

// Release gives back the spend recorded under id, and forgets it.
func (s *MemoryMandateStore) Release(id string, entries []Consumption, now int64) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	rec, ok := s.spends[id]
	if !ok {
		return false, nil
	}
	named := map[string]bool{}
	for _, e := range entries {
		named[e.JTI] = true
	}
	for _, e := range rec.entries {
		if !named[e.JTI] {
			return false, ErrReleaseMismatch
		}
	}
	delete(s.spends, id)
	for _, e := range rec.entries {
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
	return true, nil
}

// consumeForScript is consumeScript, and it then records the spend. KEYS are the mandates' keys followed by the key of
// the record. ARGV holds, for each mandate, its way of use, its intent, the amount, its maximum (-1 for none) and its
// expiry; then the lifetime of the record in seconds.
const consumeForScript = `
local n = #KEYS - 1
for i = 1, n do
  local key = KEYS[i]
  local b = (i - 1) * 5
  local use, intent, amount, max = ARGV[b+1], ARGV[b+2], tonumber(ARGV[b+3]), tonumber(ARGV[b+4])
  if use == 'single' and tonumber(redis.call('HGET', key, 'used') or '0') > 0 then return 0 end
  if use == 'budget' and max >= 0 and tonumber(redis.call('HGET', key, 'spent:' .. intent) or '0') + amount > max then return 0 end
end
if redis.call('EXISTS', KEYS[n+1]) == 1 then return 0 end
for i = 1, n do
  local key = KEYS[i]
  local b = (i - 1) * 5
  local use, intent, amount, max, exp = ARGV[b+1], ARGV[b+2], tonumber(ARGV[b+3]), tonumber(ARGV[b+4]), ARGV[b+5]
  redis.call('HINCRBY', key, 'used', 1)
  if use == 'budget' and max >= 0 then redis.call('HINCRBY', key, 'spent:' .. intent, amount) end
  redis.call('EXPIREAT', key, exp)
  redis.call('RPUSH', KEYS[n+1], key, use, intent, ARGV[b+3], ARGV[b+4])
end
redis.call('EXPIRE', KEYS[n+1], ARGV[n*5+1])
return 1`

// releaseScript gives back the spend recorded under KEYS[1] and deletes the record: it runs once, or not at all. The
// other KEYS are the mandates the caller says the spend was on; a record that names any other key is left untouched and
// -1 is returned. The amounts come from the record, never from the caller.
const releaseScript = `
local rec = redis.call('LRANGE', KEYS[1], 0, -1)
if #rec == 0 then return 0 end
local named = {}
for i = 2, #KEYS do named[KEYS[i]] = true end
for i = 1, #rec, 5 do
  if not named[rec[i]] then return -1 end
end
redis.call('DEL', KEYS[1])
for i = 1, #rec, 5 do
  local key, use, intent, amount, max = rec[i], rec[i+1], rec[i+2], tonumber(rec[i+3]), tonumber(rec[i+4])
  if redis.call('EXISTS', key) == 1 then
    if tonumber(redis.call('HGET', key, 'used') or '0') > 0 then redis.call('HINCRBY', key, 'used', -1) end
    if use == 'budget' and max >= 0 then
      local spent = tonumber(redis.call('HGET', key, 'spent:' .. intent) or '0')
      local back = amount
      if back > spent then back = spent end
      if back > 0 then redis.call('HINCRBY', key, 'spent:' .. intent, -back) end
    end
  end
end
return 1`

func (s *RedisStore) spendKey(id string) string { return s.prefix + ":spend:" + id }

// ConsumeFor spends the chain atomically and records the spend under id, in the same script.
func (s *RedisStore) ConsumeFor(id string, entries []Consumption, now int64) (bool, error) {
	if id == "" {
		return false, errors.New("a spend needs an identifier to be recorded")
	}
	if len(entries) == 0 {
		return true, nil
	}
	args := []string{"EVAL", consumeForScript, strconv.Itoa(len(entries) + 1)}
	for _, e := range entries {
		args = append(args, s.prefix+":mandate:"+e.JTI)
	}
	args = append(args, s.spendKey(id))
	keep := int64(1)
	for _, e := range entries {
		limit := int64(-1)
		if e.Max != nil {
			limit = *e.Max
		}
		exp := e.Exp + maxSkew
		if exp <= now {
			exp = now + 1
		}
		keep = max(keep, exp-now)
		args = append(args, e.Use, e.Intent, strconv.FormatInt(e.Amount, 10), strconv.FormatInt(limit, 10), strconv.FormatInt(exp, 10))
	}
	args = append(args, strconv.FormatInt(keep, 10))
	reply, err := s.do(args...)
	if err != nil {
		return false, err
	}
	n, ok := reply.(int64)
	if !ok {
		return false, fmt.Errorf("redis: unexpected answer to the consumption script: %v", reply)
	}
	return n == 1, nil
}

// Release gives the recorded spend back, atomically and at most once, whichever process asks.
func (s *RedisStore) Release(id string, entries []Consumption, now int64) (bool, error) {
	if id == "" {
		return false, nil
	}
	args := []string{"EVAL", releaseScript, strconv.Itoa(len(entries) + 1), s.spendKey(id)}
	for _, e := range entries {
		args = append(args, s.prefix+":mandate:"+e.JTI)
	}
	reply, err := s.do(args...)
	if err != nil {
		return false, err
	}
	switch n, _ := reply.(int64); n {
	case 1:
		return true, nil
	case 0:
		return false, nil
	case -1:
		return false, ErrReleaseMismatch
	}
	return false, fmt.Errorf("redis: unexpected answer to the release script: %v", reply)
}

var _ MandateReleaser = (*MemoryMandateStore)(nil)
var _ MandateReleaser = (*RedisStore)(nil)
