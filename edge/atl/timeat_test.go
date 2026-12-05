package atl

import "time"

// timeAt is the time of a Unix date, for the test Redis.
func timeAt(unix int64) time.Time { return time.Unix(unix, 0) }
