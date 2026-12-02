package atl

// A revocation list fetched whole from a configured address and cached (specification 5.2).
//
// The publisher (an operator, or the ATL Gateway for its tenant) serves a token of type "atl-revocation-list" whose
// claims are { iss, iat, exp, revoked: [did, …] }, with a stated lifetime exp - iat of 300 to 86 400 seconds. The feed
// accepts it only when it is signed by the issuer named in the configuration: the address is a transport, the issuer is
// who is trusted. The format is the gateway's; the specification mandates none (Annex D).
//
// What 5.2 asks, and how it is met:
//   - the list is fetched whole, without identifying the relying party or the agent being checked: one GET of a fixed
//     address, with no parameter;
//   - a revocation check is answered from the copy held, never by a request at verification time;
//   - when the copy is older than its stated lifetime and cannot be refreshed, requests at L2 and above are refused
//     (Fresh returns false) and L1 may still be accepted.
//
// The address is the relying party's own configuration, never taken from a request.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"
)

// RevocationListType is the token type of a published revocation list.
const RevocationListType = "atl-revocation-list"

// RevocationFeed holds the last valid list fetched from one address.
type RevocationFeed struct {
	url, issuer string
	client      *http.Client
	mu          sync.RWMutex
	revoked     map[string]bool
	exp         int64 // end of the stated lifetime of the copy held; 0 before the first fetch
	lastErr     error
}

// NewRevocationFeed returns a feed for the list at url, which must be signed by issuer (a did:key).
func NewRevocationFeed(url, issuer string) (*RevocationFeed, error) {
	if url == "" || issuer == "" {
		return nil, errors.New("a revocation feed needs an address and the identifier of its issuer")
	}
	if _, err := ResolveDID(issuer); err != nil {
		return nil, fmt.Errorf("revocation feed issuer: %w", err)
	}
	return &RevocationFeed{url: url, issuer: issuer, client: &http.Client{Timeout: 5 * time.Second}, revoked: map[string]bool{}}, nil
}

// Refresh fetches the list once. On any failure the copy already held is kept, and the error is returned.
func (f *RevocationFeed) Refresh(now int64) error {
	err := f.refresh(now)
	f.mu.Lock()
	f.lastErr = err
	f.mu.Unlock()
	return err
}

func (f *RevocationFeed) refresh(now int64) error {
	res, err := f.client.Get(f.url)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("revocation list: HTTP %d", res.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return err
	}
	var body struct {
		Token string `json:"token"`
	}
	if json.Unmarshal(raw, &body) != nil || body.Token == "" {
		return errors.New("revocation list: no token in the answer")
	}
	return f.accept(body.Token, now)
}

// accept installs a list token if it is valid: signed by the configured issuer, of the right type, current, with a
// stated lifetime of 300 to 86 400 seconds, and not older than the copy already held.
func (f *RevocationFeed) accept(token string, now int64) error {
	claims, typ, err := VerifyToken(token)
	if err != nil {
		return fmt.Errorf("revocation list: %w", err)
	}
	if typ != RevocationListType {
		return errors.New("revocation list: token type is " + typ)
	}
	if claims["iss"] != f.issuer {
		return errors.New("revocation list: signed by another issuer than the one configured")
	}
	iat, ok1 := intClaim(claims["iat"])
	exp, ok2 := intClaim(claims["exp"])
	if !ok1 || !ok2 || exp-iat < 300 || exp-iat > 86400 {
		return errors.New("revocation list: its lifetime must be stated, from 300 to 86400 seconds")
	}
	if iat > now+maxSkew || now > exp {
		return errors.New("revocation list: not current")
	}
	list, ok := claims["revoked"].([]any)
	if !ok {
		return errors.New("revocation list: no revoked array")
	}
	set := make(map[string]bool, len(list))
	for _, d := range list {
		s, ok := d.(string)
		if !ok || s == "" {
			return errors.New("revocation list: an entry is not an identifier")
		}
		set[s] = true
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if exp < f.exp { // an older copy, replayed or cached somewhere on the way: keep the newer one
		return errors.New("revocation list: older than the copy held")
	}
	f.revoked, f.exp = set, exp
	return nil
}

// Revoked answers from the copy held.
func (f *RevocationFeed) Revoked(did string) bool {
	f.mu.RLock()
	defer f.mu.RUnlock()
	return f.revoked[did]
}

// Fresh says whether the copy held is within its stated lifetime. False before the first successful fetch.
func (f *RevocationFeed) Fresh(now int64) bool {
	f.mu.RLock()
	defer f.mu.RUnlock()
	return f.exp > 0 && now <= f.exp
}

// Status reports, for a health page, the end of the copy's lifetime and the last error (nil when the last fetch worked).
func (f *RevocationFeed) Status() (exp int64, lastErr error) {
	f.mu.RLock()
	defer f.mu.RUnlock()
	return f.exp, f.lastErr
}

// Run refreshes the list every interval until stop is closed, and every 30 s after a failure.
func (f *RevocationFeed) Run(interval time.Duration, stop <-chan struct{}, logf func(string, ...any)) {
	for {
		wait := interval
		if err := f.Refresh(time.Now().Unix()); err != nil {
			wait = 30 * time.Second
			if logf != nil {
				logf("revocation feed: %v (keeping the copy held)", err)
			}
		}
		select {
		case <-stop:
			return
		case <-time.After(wait):
		}
	}
}
