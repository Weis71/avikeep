package setup

import (
	"sync"
	"testing"
)

func TestGate(t *testing.T) {
	var nilGate *Gate
	if nilGate.IsOpen() || nilGate.Check("anything") {
		t.Fatal("a nil gate (public instance) must be closed and accept nothing")
	}

	var g Gate
	if g.IsOpen() || g.Check("") {
		t.Fatal("the zero gate must be closed")
	}
	code := "7KQ2M-XR4TD-9HFWN-C3VJP"
	g.Open(code)
	if !g.IsOpen() {
		t.Fatal("an opened gate must report open")
	}
	for _, ok := range []string{code, "7kq2m xr4td 9hfwn c3vjp", "7KQ2MXR4TD9HFWNC3VJP"} {
		if !g.Check(ok) {
			t.Errorf("Check(%q) refused the right code", ok)
		}
	}
	for _, bad := range []string{"", "7KQ2M", "7KQ2M-XR4TD-9HFWN-C3VJQ", code + "0", "x" + code} {
		if g.Check(bad) {
			t.Errorf("Check(%q) accepted a wrong code", bad)
		}
	}
	g.Close()
	if g.IsOpen() || g.Check(code) {
		t.Fatal("a closed gate must refuse even the code it used to hold")
	}
	g.Open("")
	if g.IsOpen() {
		t.Fatal("opening with an empty code must leave the gate closed")
	}
}

func TestGateConcurrentUse(t *testing.T) {
	var g Gate
	g.Open("AAAAA-BBBBB-CCCCC-DDDDD")
	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(2)
		go func() { defer wg.Done(); _ = g.Check("AAAAA-BBBBB-CCCCC-DDDDD") }()
		go func() { defer wg.Done(); _ = g.IsOpen() }()
	}
	wg.Add(1)
	go func() { defer wg.Done(); g.Close() }()
	wg.Wait()
	if g.IsOpen() {
		t.Fatal("the gate must end closed")
	}
}
