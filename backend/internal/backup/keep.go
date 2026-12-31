package backup

import (
	"fmt"
	"time"
)

// keep chooses which backups stay. The times are sorted, the newest first. Of
// each of the last days, weeks and months that have a backup, the newest one
// stays. So does everything of the 24 hours before the newest of all: a backup
// made after a mishap must not push out the one from before it.
//
// It counts days with a backup, not days on the calendar: a server that was
// off for a month does not lose its earlier backups with the first new one.
func keep(times []time.Time, daily, weekly, monthly int) []bool {
	stays := make([]bool, len(times))
	for i, t := range times {
		stays[i] = times[0].Sub(t) < 24*time.Hour
	}
	for _, rule := range []struct {
		number int
		period func(time.Time) string
	}{
		{daily, func(t time.Time) string { return t.Format("2006-01-02") }},
		{weekly, func(t time.Time) string { y, w := t.ISOWeek(); return fmt.Sprint(y, "-", w) }},
		{monthly, func(t time.Time) string { return t.Format("2006-01") }},
	} {
		seen := map[string]bool{}
		for i, t := range times {
			p := rule.period(t.UTC())
			if seen[p] || len(seen) == rule.number {
				continue
			}
			seen[p], stays[i] = true, true
		}
	}
	return stays
}

// due says whether the backup of today, at hour (UTC), has to start now. runs
// are the runs since yesterday, the last one first. What fails is tried again,
// at growing distances, until the next day's turn comes.
func due(now time.Time, hour int, runs []run) bool {
	now = now.UTC()
	turn := lastTurn(now, hour)
	failed := 0
	var last time.Time
	for _, r := range runs {
		if r.started.Before(turn) {
			continue
		}
		if !r.failed {
			return false // it is done, or being done
		}
		if failed++; r.ended.After(last) {
			last = r.ended
		}
	}
	if failed == 0 {
		return true
	}
	return failed <= len(retries) && now.Sub(last) >= retries[failed-1]
}

// retries is how long to wait after the first, the second, … failure.
var retries = []time.Duration{15 * time.Minute, time.Hour, 4 * time.Hour}

type run struct {
	started, ended time.Time
	failed         bool
}

// lastTurn is the last time the clock showed the hour.
func lastTurn(now time.Time, hour int) time.Time {
	t := time.Date(now.Year(), now.Month(), now.Day(), hour, 0, 0, 0, time.UTC)
	if t.After(now) {
		t = t.AddDate(0, 0, -1)
	}
	return t
}

// Late reports whether the last good backup is too old.
func Late(now, last time.Time) bool { return overdue(now, last) != "" }

// overdue says how bad it is that the last good backup is from last. A server
// without one counts from its first day.
func overdue(now, last time.Time) (severity string) {
	switch age := now.Sub(last); {
	case age > 7*24*time.Hour:
		return "critical"
	case age > 50*time.Hour: // two turns were missed
		return "high"
	}
	return ""
}
