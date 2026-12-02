package atl

// A shared store for several verifier processes: nonces (6.4) and mandate consumption (5.3) in Redis, so that a nonce
// accepted by one process is a replay for every other, and a mandate spent through one is spent for all.
//
// Standard library only: the little of the Redis protocol (RESP 2) that this needs is written here, as the rest of the
// package is. Every check-and-spend is ONE Lua script, which Redis runs atomically: two processes that consume the same
// mandate at the same instant cannot both see the last unit of budget. The keys of one chain may then live on different
// hash slots, so a Redis Cluster is not supported; one Redis (with a replica) is.
//
// Failure is closed: when Redis cannot answer, Add and Consume return an error and the request is refused
// ("store-unavailable"). A verifier never lets a call through because it could not check it.

import (
	"bufio"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// RedisStore implements NonceStore and MandateStore on one Redis.
type RedisStore struct {
	addr, user, password string
	useTLS               bool
	db                   int
	prefix               string
	timeout              time.Duration
	pool                 chan *redisConn
}

type redisConn struct {
	c net.Conn
	r *bufio.Reader
}

// NewRedisStore connects to the Redis at rawURL (redis://[user:password@]host:port[/db], or rediss:// for TLS) and
// checks that it answers. prefix separates the keys of one relying party from another's on the same Redis.
func NewRedisStore(rawURL, prefix string) (*RedisStore, error) {
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "redis" && u.Scheme != "rediss") || u.Host == "" {
		return nil, errors.New("the Redis URL must be redis://[user:password@]host:port[/db] or rediss://…")
	}
	s := &RedisStore{addr: u.Host, useTLS: u.Scheme == "rediss", prefix: prefix, timeout: 2 * time.Second, pool: make(chan *redisConn, 16)}
	if !strings.Contains(u.Host, ":") {
		s.addr = u.Host + ":6379"
	}
	if u.User != nil {
		s.user = u.User.Username()
		s.password, _ = u.User.Password()
	}
	if db := strings.TrimPrefix(u.Path, "/"); db != "" {
		if s.db, err = strconv.Atoi(db); err != nil || s.db < 0 {
			return nil, errors.New("the Redis database must be a number")
		}
	}
	if s.prefix == "" {
		s.prefix = "atl"
	}
	reply, err := s.do("PING")
	if err != nil {
		return nil, fmt.Errorf("redis: %w", err)
	}
	if reply != "PONG" {
		return nil, fmt.Errorf("redis: unexpected answer to PING: %v", reply)
	}
	return s, nil
}

func (s *RedisStore) dial() (*redisConn, error) {
	d := net.Dialer{Timeout: s.timeout}
	var c net.Conn
	var err error
	if s.useTLS {
		host, _, _ := net.SplitHostPort(s.addr)
		c, err = tls.DialWithDialer(&d, "tcp", s.addr, &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
	} else {
		c, err = d.Dial("tcp", s.addr)
	}
	if err != nil {
		return nil, err
	}
	rc := &redisConn{c: c, r: bufio.NewReader(c)}
	if s.password != "" {
		args := []string{"AUTH", s.password}
		if s.user != "" && s.user != "default" {
			args = []string{"AUTH", s.user, s.password}
		}
		if _, err := rc.do(s.timeout, args...); err != nil {
			c.Close()
			return nil, errors.New("authentication refused") // never the password
		}
	}
	if s.db != 0 {
		if _, err := rc.do(s.timeout, "SELECT", strconv.Itoa(s.db)); err != nil {
			c.Close()
			return nil, err
		}
	}
	return rc, nil
}

// do runs one command on a pooled connection. A connection that failed is dropped, never returned to the pool.
func (s *RedisStore) do(args ...string) (any, error) {
	var rc *redisConn
	select {
	case rc = <-s.pool:
	default:
		var err error
		if rc, err = s.dial(); err != nil {
			return nil, err
		}
	}
	reply, err := rc.do(s.timeout, args...)
	var rerr redisError
	if err != nil && !errors.As(err, &rerr) {
		rc.c.Close()
		return nil, err
	}
	select {
	case s.pool <- rc:
	default:
		rc.c.Close()
	}
	return reply, err
}

type redisError string

func (e redisError) Error() string { return "redis: " + string(e) }

func (rc *redisConn) do(timeout time.Duration, args ...string) (any, error) {
	_ = rc.c.SetDeadline(time.Now().Add(timeout))
	var b strings.Builder
	fmt.Fprintf(&b, "*%d\r\n", len(args))
	for _, a := range args {
		fmt.Fprintf(&b, "$%d\r\n%s\r\n", len(a), a)
	}
	if _, err := io.WriteString(rc.c, b.String()); err != nil {
		return nil, err
	}
	return readReply(rc.r)
}

// readReply reads one RESP 2 reply: simple string, error, integer, bulk string (nil when absent) or array.
func readReply(r *bufio.Reader) (any, error) {
	line, err := r.ReadString('\n')
	if err != nil {
		return nil, err
	}
	if len(line) < 3 || !strings.HasSuffix(line, "\r\n") {
		return nil, errors.New("redis: malformed reply")
	}
	body := line[1 : len(line)-2]
	switch line[0] {
	case '+':
		return body, nil
	case '-':
		return nil, redisError(body)
	case ':':
		return strconv.ParseInt(body, 10, 64)
	case '$':
		n, err := strconv.Atoi(body)
		if err != nil || n > 1<<20 {
			return nil, errors.New("redis: malformed bulk length")
		}
		if n < 0 {
			return nil, nil
		}
		buf := make([]byte, n+2)
		if _, err := io.ReadFull(r, buf); err != nil {
			return nil, err
		}
		return string(buf[:n]), nil
	case '*':
		n, err := strconv.Atoi(body)
		if err != nil || n > 1024 {
			return nil, errors.New("redis: malformed array length")
		}
		if n < 0 {
			return nil, nil
		}
		out := make([]any, n)
		for i := range out {
			if out[i], err = readReply(r); err != nil {
				return nil, err
			}
		}
		return out, nil
	}
	return nil, errors.New("redis: unknown reply type")
}

// Add records a nonce until its signature expires (plus the clock tolerance). False when it was already there.
func (s *RedisStore) Add(keyID, nonce string, expires, now int64) (bool, error) {
	ttl := expires - now + maxSkew
	if ttl < 1 {
		ttl = 1
	}
	reply, err := s.do("SET", s.prefix+":nonce:"+keyID+"\n"+nonce, "1", "NX", "EX", strconv.FormatInt(ttl, 10))
	if err != nil {
		return false, err
	}
	return reply == "OK", nil
}

// consumeScript checks every mandate of the chain, then spends on all of them, or on none. KEYS are the mandates' keys;
// ARGV holds, for each, its way of use, its intent, the amount, its maximum (-1 for none) and its expiry.
const consumeScript = `
for i, key in ipairs(KEYS) do
  local b = (i - 1) * 5
  local use, intent, amount, max = ARGV[b+1], ARGV[b+2], tonumber(ARGV[b+3]), tonumber(ARGV[b+4])
  if use == 'single' and tonumber(redis.call('HGET', key, 'used') or '0') > 0 then return 0 end
  if use == 'budget' and max >= 0 and tonumber(redis.call('HGET', key, 'spent:' .. intent) or '0') + amount > max then return 0 end
end
for i, key in ipairs(KEYS) do
  local b = (i - 1) * 5
  local use, intent, amount, max, exp = ARGV[b+1], ARGV[b+2], tonumber(ARGV[b+3]), tonumber(ARGV[b+4]), ARGV[b+5]
  redis.call('HINCRBY', key, 'used', 1)
  if use == 'budget' and max >= 0 then redis.call('HINCRBY', key, 'spent:' .. intent, amount) end
  redis.call('EXPIREAT', key, exp)
end
return 1`

// Consume spends the chain atomically: every entry or none. A mandate's record is kept until the mandate expires.
func (s *RedisStore) Consume(entries []Consumption, now int64) (bool, error) {
	if len(entries) == 0 {
		return true, nil
	}
	args := []string{"EVAL", consumeScript, strconv.Itoa(len(entries))}
	for _, e := range entries {
		args = append(args, s.prefix+":mandate:"+e.JTI)
	}
	for _, e := range entries {
		max := int64(-1)
		if e.Max != nil {
			max = *e.Max
		}
		exp := e.Exp + maxSkew
		if exp <= now {
			exp = now + 1
		}
		args = append(args, e.Use, e.Intent, strconv.FormatInt(e.Amount, 10), strconv.FormatInt(max, 10), strconv.FormatInt(exp, 10))
	}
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

// Close closes the pooled connections.
func (s *RedisStore) Close() {
	for {
		select {
		case rc := <-s.pool:
			rc.c.Close()
		default:
			return
		}
	}
}

var _ NonceStore = (*RedisStore)(nil)
var _ MandateStore = (*RedisStore)(nil)
