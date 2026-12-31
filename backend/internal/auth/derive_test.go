package auth

import (
	"encoding/json"
	"os"
	"testing"
)

// The examples were computed with another library. The browser's code is tested
// with the same file.
func TestSignInKey(t *testing.T) {
	raw, err := os.ReadFile("testdata/sign-in-keys.json")
	if err != nil {
		t.Fatal(err)
	}
	var examples []struct {
		What, Password, Salt string
		Rounds               int
		Key                  string `json:"sign_in_key"`
	}
	if err := json.Unmarshal(raw, &examples); err != nil || len(examples) < 10 {
		t.Fatal(len(examples), err)
	}
	for _, e := range examples {
		if key, err := SignInKey(e.Password, e.Salt, e.Rounds); err != nil || key != e.Key {
			t.Errorf("%s: %s, %v; want %s", e.What, key, err, e.Key)
		} else if !ValidKey(key) || !ValidSalt(e.Salt) {
			t.Errorf("%s: the server would not take it", e.What)
		}
	}
	for _, salt := range []string{"", "00", "zz0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"} {
		if _, err := SignInKey("password", salt, 1000); err == nil {
			t.Errorf("the salt %q was taken", salt)
		}
	}
}
