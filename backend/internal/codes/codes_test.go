package codes

import (
	"regexp"
	"strings"
	"testing"
)

func TestNew(t *testing.T) {
	shape := regexp.MustCompile(`^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$`)
	seen, counts := map[string]bool{}, map[rune]int{}
	for range 2000 {
		c := New(4, 5)
		if !shape.MatchString(c) || seen[c] {
			t.Fatalf("%q is no new code of four groups of five", c)
		}
		seen[c] = true
		for _, r := range strings.ReplaceAll(c, "-", "") {
			counts[r]++
		}
	}
	// 40,000 characters over 32 symbols: about 1,250 each. A stuck bit or a
	// skewed remainder lands far outside this band.
	for _, r := range Alphabet {
		if n := counts[r]; n < 1000 || n > 1500 {
			t.Errorf("%q came up %d times, about 1250 are expected", r, n)
		}
	}
}

func TestNormalize(t *testing.T) {
	for in, want := range map[string]string{
		"7kq2m-xr4td-9hfwn-c3vjp":    "7KQ2MXR4TD9HFWNC3VJP",
		" 7KQ2M XR4TD 9HFWN C3VJP\n": "7KQ2MXR4TD9HFWNC3VJP",
		"O0-Il-1":                    "00111",
		"ABC!":                       "ABC!",
	} {
		if got := Normalize(in); got != want {
			t.Errorf("Normalize(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestChecked(t *testing.T) {
	missed, tries := 0, 0
	for range 50 {
		c := NewChecked("BACK", 7, 4)
		if !regexp.MustCompile(`^BACK(-[0-9A-HJKMNP-TV-Z]{4}){7}$`).MatchString(c) {
			t.Fatalf("the form of %q", c)
		}
		for _, typed := range []string{c, strings.ToLower(c), strings.ReplaceAll(c, "-", " "), " " + strings.ReplaceAll(c, "-", "") + "\n"} {
			if got, ok := Check(typed, "BACK", 7, 4); !ok || got != c {
				t.Errorf("Check(%q) = %q, %v; want %q", typed, got, ok, c)
			}
		}
		for _, typed := range []string{"", c[:len(c)-1], c + "0", strings.TrimPrefix(c, "BACK-"), "BAKC" + c[4:], c[:6] + "!" + c[7:]} {
			if _, ok := Check(typed, "BACK", 7, 4); ok {
				t.Errorf("Check(%q) accepted it", typed)
			}
		}
		// One wrong character is noticed in all but one of 1,024 cases.
		for i := 5; i < len(c); i++ {
			if c[i] == '-' {
				continue
			}
			for _, r := range Alphabet {
				if byte(r) == c[i] {
					continue
				}
				tries++
				if _, ok := Check(c[:i]+string(r)+c[i+1:], "BACK", 7, 4); ok {
					missed++
				}
			}
		}
	}
	if missed > tries/300 {
		t.Errorf("%d of %d typing mistakes were not noticed", missed, tries)
	}
}
