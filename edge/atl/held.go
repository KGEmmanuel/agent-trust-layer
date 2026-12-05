package atl

import (
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"sync"
)

// Values an agent may designate by digest (proposed for Draft 0.5, see spec/proposals/0.5-by-digest.md).
//
// Draft 0.4 lets an agent send the digest of its operator attestation instead of the attestation, once the relying party
// holds it. The proposal extends that to the two other large members, the mandate and the principal proof, so that a
// request at L2 carries three digests and stays a few hundred octets whatever the mandate contains.
//
// A held value earns no trust by being held. It is used only if it hashes to the digest asked for, and it is then
// verified exactly as if it had arrived inline: signatures, binding to the agent's key, audience, dates. Holding a value
// only saves sending it again.

// The kinds of value a relying party holds.
const (
	HeldOperator  = "operator"
	HeldMandate   = "mandate"
	HeldPrincipal = "principal"
)

// HeldStore keeps the values this relying party has already verified, by kind and by the lower-case hexadecimal SHA-256
// digest of the value. Held returns "" when it holds none; an error means the store could not answer, and the request
// is refused. Hold keeps a value until exp. Use RedisStore instead of MemoryHeldStore when several processes verify for
// one relying party: otherwise an agent that sends by digest is refused by the processes that did not see the value.
type HeldStore interface {
	Held(kind, digest string, now int64) (string, error)
	Hold(kind, digest, value string, exp, now int64) error
}

// MemoryHeldStore keeps held values in memory, for one process.
type MemoryHeldStore struct {
	mu   sync.Mutex
	held map[string]heldValue
	max  int
}

type heldValue struct {
	value string
	exp   int64
}

func NewMemoryHeldStore() *MemoryHeldStore {
	return &MemoryHeldStore{held: map[string]heldValue{}, max: 10000}
}

func (s *MemoryHeldStore) Held(kind, digest string, now int64) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, ok := s.held[kind+" "+digest]
	if !ok || v.exp < now {
		return "", nil
	}
	return v.value, nil
}

func (s *MemoryHeldStore) Hold(kind, digest, value string, exp, now int64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.held) >= s.max {
		for k, v := range s.held {
			if v.exp < now {
				delete(s.held, k)
			}
		}
		if len(s.held) >= s.max {
			s.held = map[string]heldValue{}
		}
	}
	s.held[kind+" "+digest] = heldValue{value, exp}
	return nil
}

func (s *RedisStore) heldKey(kind, digest string) string {
	return s.prefix + ":held:" + kind + ":" + digest
}

// Held reads a value another process may have put there.
func (s *RedisStore) Held(kind, digest string, now int64) (string, error) {
	reply, err := s.do("GET", s.heldKey(kind, digest))
	if err != nil {
		return "", err
	}
	v, _ := reply.(string)
	return v, nil
}

// Hold keeps a value until it expires (plus the clock tolerance).
func (s *RedisStore) Hold(kind, digest, value string, exp, now int64) error {
	ttl := exp - now + maxSkew
	if ttl < 1 {
		return nil // already expired: nothing worth keeping
	}
	_, err := s.do("SET", s.heldKey(kind, digest), value, "EX", strconv.FormatInt(ttl, 10))
	return err
}

var _ HeldStore = (*MemoryHeldStore)(nil)
var _ HeldStore = (*RedisStore)(nil)

func digestOf(value string) string {
	h := sha256.Sum256([]byte(value))
	return hex.EncodeToString(h[:])
}

// heldValue returns the value this relying party holds for a digest sent by the agent, or refuses with "<kind>-unknown".
// A value that does not hash to the digest is treated as not held: the store is not trusted.
func (t *ToolVerifier) heldFor(kind string, digest []byte, now int64) (string, error) {
	want := hex.EncodeToString(digest)
	value, err := t.tc.Held.Held(kind, want, now)
	if err != nil {
		return "", refuse("store-unavailable", err.Error())
	}
	if value == "" || digestOf(value) != want {
		return "", refuse(kind+"-unknown", "send the "+kind+" inline once")
	}
	return value, nil
}

// hold keeps a value that has just been verified. A store that cannot keep it costs nothing but a later resend.
func (t *ToolVerifier) hold(kind, value string, exp, now int64) {
	_ = t.tc.Held.Hold(kind, digestOf(value), value, exp, now)
}
