package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestJournalRotationAndPrivacy(t *testing.T) {
	j := journal{dir: filepath.Join(t.TempDir(), "Logs")}
	entry := commandEntry("command.result", 33*16384+11*1024)
	entry.Reason = failureReason(errors.New("Player changed. Refresh. secret-account /private/folder"))
	j.write(entry)
	file := filepath.Join(j.dir, logName)
	raw, err := os.ReadFile(file)
	if err != nil || strings.Contains(string(raw), "secret-account") || strings.Contains(string(raw), "private") {
		t.Fatal("unsafe diagnostic", err)
	}
	var result logEntry
	if json.Unmarshal(raw, &result) != nil || result.Reason != "stale_command" || result.Command != "refresh" || result.Revision != 33 || result.Time == "" || result.Version != desktopVersion {
		t.Fatal(result)
	}
	// Force rotation without writing thousands of separate files.
	if err := os.WriteFile(file, []byte(strings.Repeat(string(raw), logLimit/len(raw))), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(file, logLimit); err != nil {
		t.Fatal(err)
	}
	j.write(logEntry{Event: "bridge.start"})
	entries, err := j.read()
	if err != nil || len(entries) != logLimit/len(raw)+1 || entries[len(entries)-1].Event != "bridge.start" {
		t.Fatal(len(entries), err)
	}
	for _, name := range []string{logName, previousLog} {
		info, err := os.Stat(filepath.Join(j.dir, name))
		if err != nil || info.Size() > logLimit {
			t.Fatal(name, err)
		}
	}
	for _, line := range []string{"incomplete line", `{"time":"now","event":"bad","track":"private"}`} {
		if err := os.WriteFile(file, []byte(line), 0600); err != nil {
			t.Fatal(err)
		}
		entries, err = j.read()
		if err != nil || len(entries) != logLimit/len(raw) {
			t.Fatal("unexpected record exported", err)
		}
	}
}

func TestUnavailableJournal(t *testing.T) {
	file := filepath.Join(t.TempDir(), "Logs")
	if err := os.WriteFile(file, []byte("unrelated"), 0600); err != nil {
		t.Fatal(err)
	}
	j := journal{dir: file}
	j.write(logEntry{Event: "install.start"})
	if _, err := j.read(); err == nil {
		t.Fatal("invalid log directory was accepted")
	}
	raw, err := os.ReadFile(file)
	if err != nil || string(raw) != "unrelated" {
		t.Fatal("overwrote unrelated file")
	}
}
