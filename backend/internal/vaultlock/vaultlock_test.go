package vaultlock

import (
	"testing"
	"time"
)

func TestPinFailureSchedule(t *testing.T) {
	cases := []struct {
		failures int
		wait     time.Duration
		disabled bool
	}{
		{1, 0, false}, {4, 0, false},
		{5, time.Minute, false}, {6, 2 * time.Minute, false}, {7, 4 * time.Minute, false},
		{8, 8 * time.Minute, false}, {9, 16 * time.Minute, false},
		{10, 0, true}, {11, 0, true},
	}
	for _, c := range cases {
		wait, disabled := AfterPinFailure(c.failures)
		if wait != c.wait || disabled != c.disabled {
			t.Errorf("after %d failures: wait %v disabled %v, want %v %v", c.failures, wait, disabled, c.wait, c.disabled)
		}
	}
}

func TestReauthFailureSchedule(t *testing.T) {
	cases := map[int]time.Duration{
		1: 0, 4: 0, 5: 15 * time.Minute, 6: 30 * time.Minute, 7: time.Hour,
		10: 8 * time.Hour, 11: 16 * time.Hour, 12: 24 * time.Hour, 40: 24 * time.Hour, 1000: 24 * time.Hour,
	}
	for failures, want := range cases {
		if got := AfterReauthFailure(failures); got != want {
			t.Errorf("after %d failures: %v, want %v", failures, got, want)
		}
	}
}

// RFC 6238 appendix B, SHA-1 seed "12345678901234567890", last six digits.
const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"

func TestCheckTOTPVectors(t *testing.T) {
	for _, v := range []struct {
		unix int64
		code string
	}{{59, "287082"}, {1111111109, "081804"}, {1234567890, "005924"}, {2000000000, "279037"}} {
		step, ok := CheckTOTP(rfcSecret, v.code, time.Unix(v.unix, 0))
		if !ok || step != v.unix/30 {
			t.Errorf("t=%d code %s: ok=%v step=%d", v.unix, v.code, ok, step)
		}
	}
}

func TestCheckTOTPRefusesOldCodes(t *testing.T) {
	now := time.Unix(1111111109, 0)
	step, ok := CheckTOTP(rfcSecret, "081804", now)
	if !ok {
		t.Fatal("valid code refused")
	}
	// Half a minute later it is still accepted, for the step it belongs to: the
	// caller knows whether that one was used.
	if later, ok := CheckTOTP(rfcSecret, "081804", now.Add(30*time.Second)); !ok || later != step {
		t.Fatalf("one step later: %d, %v", later, ok)
	}
	if _, ok := CheckTOTP(rfcSecret, "081804", now.Add(90*time.Second)); ok {
		t.Fatal("a code from three steps ago was accepted")
	}
	for _, bad := range []string{"", "12345", "1234567", "08180a", " 0818 4"} {
		if _, ok := CheckTOTP(rfcSecret, bad, now); ok {
			t.Fatalf("%q was accepted", bad)
		}
	}
}
