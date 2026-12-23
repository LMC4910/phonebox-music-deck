//go:build linux || darwin

package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"testing"
)

// Pass a freshly extracted archive's "Music Deck" folder in DECK_ARCHIVE.
func TestExtractedBundle(t *testing.T) {
	folder := os.Getenv("DECK_ARCHIVE")
	if folder == "" {
		t.Skip("set DECK_ARCHIVE for the archive smoke test")
	}
	ext := ".sh"
	if _, e := os.Stat(filepath.Join(folder, "Install.command")); e == nil {
		ext = ".command"
	}
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".config"))
	p, e := locations()
	if e != nil {
		t.Fatal(e)
	}
	state := object{"pages": []any{object{"id": "existing"}}, "shortcuts": []any{}}
	version := 1
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/api/info" {
			w.Write([]byte(`{"version":"0.13.0"}`))
			return
		}
		if r.Method == "DELETE" {
			return
		}
		if r.URL.Path != "/api/settings" {
			t.Errorf("unexpected %s", r.URL.Path)
			w.WriteHeader(400)
			return
		}
		if r.Method == "PUT" {
			if r.Header.Get("X-Config-Version") != strconv.Itoa(version) {
				w.WriteHeader(409)
				return
			}
			if e := json.NewDecoder(r.Body).Decode(&state); e != nil {
				t.Error(e)
			}
			version++
		}
		w.Header().Set("X-Config-Version", strconv.Itoa(version))
		json.NewEncoder(w).Encode(state)
	}))
	defer server.Close()
	u, _ := url.Parse(server.URL)
	launch := func(action string) {
		b, e := exec.Command(filepath.Join(folder, action+ext), "--port", u.Port(), "--quiet").CombinedOutput()
		if e != nil {
			t.Fatalf("%s: %s %v", action, b, e)
		}
	}
	launch("Install")
	launch("Install")
	cfg, e := load(p.root)
	if e != nil {
		t.Fatal(e)
	}
	if e = checkOwner(p.manifest, cfg.Folder); e != nil {
		t.Fatal(e)
	}
	if version != 2 || len(state["pages"].([]any)) != 2 {
		t.Fatal("installer was not idempotent")
	}
	if _, e = os.Stat(cfg.Executable); e != nil {
		t.Fatal(e)
	}
	launch("Uninstall")
	if version != 3 || len(state["pages"].([]any)) != 1 {
		t.Fatal("uninstall failed")
	}
	if _, e = os.Stat(p.manifest); !os.IsNotExist(e) {
		t.Fatal("manifest still present")
	}
}
