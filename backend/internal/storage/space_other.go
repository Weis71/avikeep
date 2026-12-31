//go:build !linux

package storage

import "errors"

// The server runs on Linux (in its container). Elsewhere the package still
// builds, for tests and editors, but cannot tell how much room there is.
func diskSpace(string) (Space, error) {
	return Space{}, errors.New("storage: free space is only known on Linux")
}

func sameDevice(string, string) bool { return false }
