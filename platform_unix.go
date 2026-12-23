//go:build linux || darwin

package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"syscall"
)

func chromeHome() string { p, _ := locations(); return filepath.Dir(filepath.Dir(p.manifest)) }
func openSetup(url string) error {
	opener := "xdg-open"
	if runtime.GOOS == "darwin" {
		opener = "/usr/bin/open"
	}
	cmd := exec.Command(opener, url)
	if err := cmd.Start(); err != nil {
		return errors.New("open a desktop session or run the installer with --quiet")
	}
	go cmd.Wait()
	return nil
}
func chromeExecutable() string {
	paths := []string{"/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/opt/google/chrome/google-chrome"}
	if runtime.GOOS == "darwin" {
		home, _ := os.UserHomeDir()
		const chrome = "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
		paths = []string{"/" + chrome, filepath.Join(home, chrome)}
	}
	for _, path := range paths {
		if info, e := os.Stat(path); e == nil && info.Mode().IsRegular() && info.Mode().Perm()&0111 != 0 {
			return path
		}
	}
	return ""
}
func startChrome(args []string) error {
	if runtime.GOOS == "darwin" {
		home, _ := os.UserHomeDir()
		shim := filepath.Join(home, "Applications", "Chrome Apps.localized", "YouTube Music.app")
		if info, e := os.Stat(shim); e == nil && info.IsDir() && args[len(args)-1] == "--app-id="+musicApp {
			return exec.Command("/usr/bin/open", "-g", "-j", shim).Run()
		}
		return exec.Command("/usr/bin/open", append([]string{"-g", "-j", "-a", "Google Chrome", "--args"}, args...)...).Run()
	}
	if path := chromeExecutable(); path != "" {
		cmd := exec.Command(path, args...)
		if e := cmd.Start(); e != nil {
			return e
		}
		return cmd.Process.Release()
	}
	return errors.New("could not locate Google Chrome")
}

func locations() (paths, error) {
	base, e := os.UserConfigDir()
	if e != nil {
		return paths{}, e
	}
	chrome := filepath.Join(base, "google-chrome")
	if runtime.GOOS == "darwin" {
		chrome = filepath.Join(base, "Google", "Chrome")
	}
	return paths{filepath.Join(base, "PhoneBoxMusicDeck"), filepath.Join(chrome, "NativeMessagingHosts", hostName+".json")}, nil
}

type registry struct{ path string }

func (r registry) current() (string, error) {
	_, e := os.Stat(r.path)
	if os.IsNotExist(e) {
		return "", nil
	}
	return r.path, e
}
func (registry) set(string) error { return nil } // Chrome discovers the manifest directly.
func notify(s string) {
	fmt.Println(s)
	if runtime.GOOS == "darwin" {
		exec.Command("/usr/bin/osascript", "-e", "on run argv", "-e", "display dialog (item 1 of argv) with title \"PhoneBox Music Deck\" buttons {\"OK\"} default button 1", "-e", "end run", s).Run()
	} else if exec.Command("zenity", "--info", "--no-markup", "--width=460", "--title=PhoneBox Music Deck", "--text", s).Run() != nil {
		exec.Command("kdialog", "--msgbox", s).Run()
	}
}
func reveal(folder string) {
	if runtime.GOOS == "darwin" {
		exec.Command("/usr/bin/open", folder).Run()
	} else {
		exec.Command("xdg-open", folder).Run()
	}
}


// The OS releases the lease automatically if the native host dies.
func lockNativeOwner(file *os.File) error {
	if err := syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		if errors.Is(err, syscall.EWOULDBLOCK) || errors.Is(err, syscall.EAGAIN) {
			return errProfileConflict
		}
		return err
	}
	return nil
}
