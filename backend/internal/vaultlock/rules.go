// Package vaultlock holds the rules of the personal Vault's lock: what a wrong
// PIN costs, what a wrong password costs, and which authenticator codes count.
package vaultlock

import (
	"crypto/subtle"
	"strings"
	"time"

	"github.com/pquerna/otp"
	"github.com/pquerna/otp/totp"
)

// Wrong-PIN rules. The counter lives in the database row of the account
// (vault_keyrings.pin_failures) and is read and written under a row lock, so
// guesses sent in parallel are counted one by one.
const (
	// PinWaitFrom is the failure count from which each further failure makes
	// the PIN rest: 1 minute, then 2, 4, 8 and 16.
	PinWaitFrom = 5
	// PinDisableAt is the failure count at which the PIN stops working until
	// it is reset with the account password ("Forgot PIN").
	PinDisableAt = 10
	// PinNotifyFrom is the failure count from which the owner is told.
	PinNotifyFrom = 3
)

// AfterPinFailure says what the failure count just reached costs: how long
// the PIN now rests, and whether it is now disabled.
func AfterPinFailure(failures int) (wait time.Duration, disabled bool) {
	if failures >= PinDisableAt {
		return 0, true
	}
	if failures >= PinWaitFrom {
		return time.Minute << uint(failures-PinWaitFrom), false
	}
	return 0, false
}

// Rules for every check of the account password after sign-in ("Forgot PIN",
// confirming a change). They share one counter (account_guard.reauth_failures),
// so none of them can become a way to guess the password around the sign-in
// protections.
const (
	ReauthWaitFrom  = 5
	reauthFirstWait = 15 * time.Minute
	reauthMaxWait   = 24 * time.Hour
)

// AfterReauthFailure is how long the password check rests once the given
// failure count is reached: nothing for the first four, then 15 minutes,
// doubling, at most a day.
func AfterReauthFailure(failures int) time.Duration {
	if failures < ReauthWaitFrom {
		return 0
	}
	steps := failures - ReauthWaitFrom
	if steps > 7 { // 15 min << 7 is already past a day
		return reauthMaxWait
	}
	if d := reauthFirstWait << uint(steps); d < reauthMaxWait {
		return d
	}
	return reauthMaxWait
}

// totpPeriod matches the account authenticator (auth.GenerateTOTPSecret uses
// pquerna/otp's defaults: SHA-1, 6 digits, 30 seconds).
const totpPeriod = 30

// CheckTOTP reports whether code is the account authenticator's code for a
// 30-second step at most one step away from now, and for which. The database
// accepts each step once, so no code is used twice within its window.
func CheckTOTP(secret, code string, now time.Time) (step int64, ok bool) {
	code = strings.TrimSpace(code)
	if len(code) != 6 || strings.Trim(code, "0123456789") != "" {
		return 0, false
	}
	current := now.Unix() / totpPeriod
	opts := totp.ValidateOpts{Period: totpPeriod, Digits: otp.DigitsSix, Algorithm: otp.AlgorithmSHA1}
	for _, s := range []int64{current - 1, current, current + 1} {
		want, err := totp.GenerateCodeCustom(secret, time.Unix(s*totpPeriod, 0).UTC(), opts)
		if err != nil {
			return 0, false
		}
		// Every candidate is compared, so the time taken does not say which
		// step matched.
		if subtle.ConstantTimeCompare([]byte(want), []byte(code)) == 1 {
			step = s
		}
	}
	return step, step != 0
}
