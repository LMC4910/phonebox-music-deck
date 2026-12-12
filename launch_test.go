package main

import (
	"errors"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestOnePlayerLaunchAcrossHandoff(t *testing.T) {
	t.Chdir(t.TempDir())
	if err := setWake(true, "Default"); err != nil {
		t.Fatal(err)
	}
	var calls atomic.Int32
	launch := func(bool) (bool, error) { calls.Add(1); return true, nil }
	const token = 16384 + 13*1024
	var wg sync.WaitGroup
	for i := range 16 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := coldStart(token+int64(i)*16384, launch); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if consumeLaunch() == nil || calls.Load() != 1 {
		t.Fatal("concurrent phone taps did not share one launch")
	}
	if ok, err := startPlayer(launch); err != nil || !ok || calls.Load() != 1 {
		t.Fatal("handoff duplicated the PWA")
	}
	c := channel{}
	for _, active := range []bool{true, false} {
		if err := c.handle(message{Op: "exchange", Port: 8765, Stream: true, Wake: true, Active: active}, 8765); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := startPlayer(launch); err != nil || calls.Load() != 2 {
		t.Fatal("closing a connected player should permit a new launch")
	}
	if err := coldStart(token, launch); err != nil || calls.Load() != 2 {
		t.Fatal("a sender duplicated a live host launch")
	}
	stale := time.Now().Add(-launchTimeout - time.Second)
	if err := os.Chtimes(launchGuard, stale, stale); err != nil {
		t.Fatal(err)
	}
	if _, err := startPlayer(func(bool) (bool, error) { return false, errors.New("unavailable") }); err == nil {
		t.Fatal("old reservation never expired")
	}
	if _, err := startPlayer(launch); err != nil || calls.Load() != 3 {
		t.Fatal("failed launch blocked retry")
	}
}

func TestProfileChoice(t *testing.T) {
	base := t.TempDir()
	for _, profile := range []string{"Default", "Profile 2"} {
		if e := os.MkdirAll(filepath.Join(base, profile), 0700); e != nil {
			t.Fatal(e)
		}
	}
	if _, e := chooseProfile(base, ""); e == nil {
		t.Fatal("ambiguous profile")
	}
	if _, e := chooseProfile(base, "../Default"); e == nil {
		t.Fatal("untrusted path")
	}
	for i, p := range []string{"Profile 2", "Default"} {
		os.MkdirAll(filepath.Join(base, p, "Web Applications", "Manifest Resources", musicApp), 0700)
		name, e := chooseProfile(base, "")
		if i == 0 && (e != nil || name != "Profile 2") {
			t.Fatal(e, name)
		}
		if i == 1 && e == nil {
			t.Fatal("two PWAs should require profile choice")
		}
	}
	if n, e := chooseProfile(base, "Default"); e != nil || n != "Default" {
		t.Fatal("explicit profile")
	}
}
func TestColdLaunch(t *testing.T) {
	t.Chdir(t.TempDir())
	launches := 0
	launch := func(cold bool) (bool, error) { launches++; return true, nil }
	const token = 16384 + 13*1024
	if coldStart(token, launch) == nil {
		t.Fatal("launched without opt-in")
	}
	if e := setWake(true, "Default"); e != nil {
		t.Fatal(e)
	}
	if coldStart(16384+1024, launch) == nil {
		t.Fatal("normal command woke Chrome")
	}
	for range 3 {
		if e := coldStart(token, launch); e != nil {
			t.Fatal(e)
		}
	}
	if launches != 1 {
		t.Fatal("duplicate launch")
	}
	if req := consumeLaunch(); req == nil || req.Token != token || consumeLaunch() != nil {
		t.Fatal("one-time handoff")
	}
	atomicFile(pendingLaunch, []byte(`{"token":29696,"sent":5000}`), 0600)
	if consumeLaunch() != nil {
		t.Fatal("stale launch")
	}
	if e := coldStart(token, launch); e != nil {
		t.Fatal(e)
	}
	if e := setWake(false, ""); e != nil {
		t.Fatal(e)
	}
	if consumeLaunch() != nil || sendCommand("29696") == nil {
		t.Fatal("disabled launch accepted")
	}
}
func TestWakeWhileStandby(t *testing.T) {
	t.Chdir(t.TempDir())
	c := channel{out: os.Stdout}
	if e := c.handle(message{Op: "exchange", Port: 8765, Stream: true, Wake: true}, 8765); e != nil {
		t.Fatal(e)
	}
	if !c.wake.Load() || c.active.Load() {
		t.Fatal("standby incorrectly routes normal controls")
	}
	if e := c.handle(message{Op: "exchange", Port: 8765, Stream: true}, 8765); e != nil {
		t.Fatal(e)
	}
	if _, err := os.Stat(wakeConfig); !os.IsNotExist(err) {
		t.Fatal("wake permission still present")
	}
}
