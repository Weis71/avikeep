package api

import "time"

// RecheckEvery makes running transfers ask more often whether they may go on.
func RecheckEvery(d time.Duration) { recheckEvery = d }

// OfficePace makes the Office part less patient.
func OfficePace(saves, leaves, waits, looks time.Duration) {
	officeSaves, officeLeaves, officeWaits, officeLooks = saves, leaves, waits, looks
}

// CleanMime and Disposition are tested by themselves.
var (
	CleanMime   = cleanMime
	Disposition = disposition
)
