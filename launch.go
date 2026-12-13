package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

const musicApp = "cinhimbnkkaeohfgghhklpknlkffjgod"
const wakeConfig = "wake-profile"
const pendingLaunch = "pending-launch"
const launchGuard = "launch-in-progress"
const launchTimeout = 45 * time.Second
const startupMS = 15000

var chromeProfile = regexp.MustCompile("^(Default|Profile [1-9][0-9]{0,3})$")

func isWake(n int64) bool { return validToken(n) && n%16384 == 13*1024 }

func hasApp(base, profile string) bool {
	dir := filepath.Join(base, profile, "Web Applications")
	for _, name := range []string{"_crx_" + musicApp, filepath.Join("Manifest Resources", musicApp)} {
		if info, e := os.Stat(filepath.Join(dir, name)); e == nil && info.IsDir() {
			return true
		}
	}
	return false
}

// Only look for YouTube Music's app directory. Never read browser preferences,
// account data, history, cookies or other installed apps.
func chooseProfile(base, explicit string) (string, error) {
	if explicit != "" {
		if !chromeProfile.MatchString(explicit) {
			return "", errors.New("invalid Chrome profile folder")
		}
		if info, e := os.Stat(filepath.Join(base, explicit)); e != nil || !info.IsDir() {
			return "", errors.New("Chrome profile not found")
		}
		return explicit, nil
	}
	dirs, e := os.ReadDir(base)
	if e != nil {
		return "", errors.New("Chrome profile unavailable")
	}
	selected := ""
	profiles := []string{}
	for _, dir := range dirs {
		if !dir.IsDir() || !chromeProfile.MatchString(dir.Name()) {
			continue
		}
		profiles = append(profiles, dir.Name())
		if hasApp(base, dir.Name()) {
			if selected != "" {
				return "", errors.New("choose your Chrome profile in Music Deck options")
			}
			selected = dir.Name()
		}
	}
	if selected != "" {
		return selected, nil
	}
	if len(profiles) == 1 {
		return profiles[0], nil
	}
	return "", errors.New("choose your Chrome profile in Music Deck options")
}

func setWake(enabled bool, profile string) error {
	if !enabled {
		os.Remove(pendingLaunch)
		os.Remove(launchGuard)
		if e := os.Remove(wakeConfig); e != nil && !os.IsNotExist(e) {
			return e
		}
		return nil
	}
	if profile != "" && !chromeProfile.MatchString(profile) {
		return errors.New("invalid Chrome profile")
	}
	if b, e := os.ReadFile(wakeConfig); e == nil && string(b) == profile {
		return nil
	}
	return atomicFile(wakeConfig, []byte(profile), 0600)
}

func launchMusic(cold bool) (bool, error) {
	b, e := os.ReadFile(wakeConfig)
	if e != nil {
		return false, errors.New("background start is off")
	}
	base := chromeHome()
	profile, e := chooseProfile(base, string(b))
	if e != nil {
		// A connected extension can use its own profile without guessing
		// which Chrome installation or profile to launch on the desktop.
		if !cold {
			return false, nil
		}
		return false, e
	}
	app := hasApp(base, profile)
	// A running extension can create an inactive tab in the correct profile.
	if !app && !cold {
		return false, nil
	}
	target := "--app=https://music.youtube.com/"
	if app {
		target = "--app-id=" + musicApp
	}
	return true, startChrome([]string{"--profile-directory=" + profile, "--start-minimized", target})
}

type wakeRequest struct {
	Token int64 `json:"token"`
	Sent  int64 `json:"sent"`
}

// Both the one-shot sender (Chrome closed) and the live host can start
// Chrome. Keep one reservation across the handoff, including worker restarts.
// Consuming the command does not mean a player is visible to chrome.tabs yet.
func reserveLaunch() (bool, error) {
	if info, err := os.Stat(launchGuard); err == nil && time.Since(info.ModTime()) >= launchTimeout {
		if err = os.Remove(launchGuard); err != nil && !os.IsNotExist(err) {
			return false, err
		}
	}
	f, err := os.OpenFile(launchGuard, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if os.IsExist(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, f.Close()
}

func startPlayer(launch func(bool) (bool, error)) (bool, error) {
	acquired, err := reserveLaunch()
	if err != nil || !acquired {
		// An earlier launch is already opening the app. Wait for it and
		// suppress the worker's new-tab fallback.
		return !acquired && err == nil, err
	}
	launched, err := launch(false)
	if err != nil {
		os.Remove(launchGuard)
	}
	return launched, err
}

// Only an explicit resume can cold-start Chrome. Normal playback and queue
// commands fail closed if their original browser session is gone.
func coldStart(token int64, launch func(bool) (bool, error)) error {
	return coldStartAt(token, launch, time.Now().UnixMilli())
}
func coldStartAt(token int64, launch func(bool) (bool, error), sent int64) error {
	if !isWake(token) {
		return errors.New("player offline")
	}
	if _, e := os.Stat(wakeConfig); e != nil {
		return errors.New("background start is off")
	}
	if acquired, err := reserveLaunch(); err != nil || !acquired {
		return err
	}
	if info, e := os.Stat(pendingLaunch); e == nil && time.Since(info.ModTime()) > startupMS*time.Millisecond {
		os.Remove(pendingLaunch)
	}
	f, e := os.OpenFile(pendingLaunch, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if os.IsExist(e) {
		return nil
	}
	if e != nil {
		os.Remove(launchGuard)
		return e
	}
	e = json.NewEncoder(f).Encode(wakeRequest{token, sent})
	if closeErr := f.Close(); e == nil {
		e = closeErr
	}
	if e == nil {
		_, e = launch(true)
	}
	if e != nil {
		os.Remove(pendingLaunch)
		os.Remove(launchGuard)
	}
	return e
}
func consumeLaunch() *wakeRequest {
	data, e := os.ReadFile(pendingLaunch)
	if e != nil {
		return nil
	}
	var request wakeRequest
	if json.Unmarshal(data, &request) != nil || !isWake(request.Token) || os.Remove(pendingLaunch) != nil {
		return nil
	}
	age := time.Now().UnixMilli() - request.Sent
	if age < -50 || age >= startupMS {
		return nil
	}
	return &request
}
