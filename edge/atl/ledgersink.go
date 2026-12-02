package atl

// Receipts appended to a public ledger without slowing the calls they cover (specification 5.5, 8.3: a relying party
// may answer before the log has confirmed inclusion). The ATL Gateway's endpoint is POST /v1/ledger/receipts: it
// verifies the receipt, checks that its issuer is a key the tenant declared, and appends SHA-256(salt || receipt).
//
// A bounded queue and one worker: a receipt that finds the queue full is dropped and counted, never allowed to hold up
// a call. Drops and failures are counted and logged, so a ledger that receives less than the guard signs is visible.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"sync/atomic"
	"time"
)

// LedgerSink sends receipts to a ledger in the background.
type LedgerSink struct {
	url, apiKey           string
	client                *http.Client
	queue                 chan string
	Sent, Failed, Dropped atomic.Int64
	logf                  func(string, ...any)
}

// NewLedgerSink starts the worker. url is the gateway's receipts endpoint; apiKey the tenant's key (never logged).
func NewLedgerSink(url, apiKey string, logf func(string, ...any)) *LedgerSink {
	s := &LedgerSink{url: url, apiKey: apiKey, client: &http.Client{Timeout: 10 * time.Second}, queue: make(chan string, 1000), logf: logf}
	go s.run()
	return s
}

// Submit queues a receipt. It never blocks.
func (s *LedgerSink) Submit(receipt string) {
	select {
	case s.queue <- receipt:
	default:
		s.Dropped.Add(1)
		if s.logf != nil {
			s.logf("ledger: queue full, a receipt was not sent (%d dropped so far)", s.Dropped.Load())
		}
	}
}

func (s *LedgerSink) run() {
	for receipt := range s.queue {
		if err := s.send(receipt); err != nil {
			s.Failed.Add(1)
			if s.logf != nil {
				s.logf("ledger: a receipt was not appended: %v (%d failed so far)", err, s.Failed.Load())
			}
			continue
		}
		s.Sent.Add(1)
	}
}

func (s *LedgerSink) send(receipt string) error {
	body, _ := json.Marshal(map[string]string{"receipt": receipt})
	for attempt := 0; ; attempt++ {
		req, _ := http.NewRequest(http.MethodPost, s.url, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+s.apiKey)
		res, err := s.client.Do(req)
		if err == nil {
			res.Body.Close()
			if res.StatusCode == http.StatusCreated {
				return nil
			}
			// A refusal (bad receipt, undeclared issuer, wrong key) will not change on retry.
			if res.StatusCode < 500 && res.StatusCode != http.StatusTooManyRequests {
				return fmt.Errorf("ledger answered HTTP %d", res.StatusCode)
			}
			err = fmt.Errorf("ledger answered HTTP %d", res.StatusCode)
		}
		if attempt >= 2 {
			return err
		}
		time.Sleep(time.Duration(attempt+1) * time.Second)
	}
}
