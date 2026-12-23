package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
)

func agentForVersionTest(t *testing.T, handler http.HandlerFunc) agent {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	u, err := url.Parse(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	port, err := strconv.Atoi(u.Port())
	if err != nil {
		t.Fatal(err)
	}
	return agent{port}
}

func TestSettingsRejectUntestedAgent(t *testing.T) {
	for _, tc := range []struct {
		name, body string
		status     int
	}{
		{"newer", `{"version":"0.13.1"}`, 200},
		{"previous", `{"version":"0.12.0"}`, 200},
		{"older", `{"version":"0.11.8"}`, 200},
		{"known-vulnerable", `{"version":"0.11.0"}`, 200},
		{"pre-release", `{"version":"0.13.0-beta.1"}`, 200},
		{"missing", `{}`, 200},
		{"non-string", `{"version":11}`, 200},
		{"malformed", `{"version":`, 200},
		{"unavailable", `{}`, 404},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := agentForVersionTest(t, func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "GET" || r.URL.Path != "/api/info" {
					t.Errorf("untested Agent reached %s %s", r.Method, r.URL.Path)
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				w.WriteHeader(tc.status)
				fmt.Fprint(w, tc.body)
			})
			root := t.TempDir()
			p := paths{filepath.Join(root, "deck"), filepath.Join(root, "chrome", hostName+".json")}
			reg := &mockRegistration{}
			_, err := install(a, p, reg, "unused", false)
			if err == nil || !strings.Contains(err.Error(), "PhoneBox Agent") {
				t.Fatalf("install did not report the Agent version problem: %v", err)
			}
			if reg.path != "" {
				t.Fatalf("installation changed Chrome registration: %q", reg.path)
			}
			if _, err := os.Stat(p.root); !os.IsNotExist(err) {
				t.Fatalf("installation wrote local files: %v", err)
			}
			if err := a.verify(); err == nil || !strings.Contains(err.Error(), "PhoneBox Agent") {
				t.Fatalf("Verify did not refuse untested Agent: %v", err)
			}
			if result := a.checkDeck("unused", true, "1"); result["error"] == nil {
				t.Fatalf("Chrome repair did not refuse untested Agent: %v", result)
			}
		})
	}
}

func TestInstallRefusesAgentChangeBeforeSave(t *testing.T) {
	var checks atomic.Int32
	a := agentForVersionTest(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == "GET" && r.URL.Path == "/api/info":
			version := "0.13.0"
			if checks.Add(1) > 1 {
				version = "0.13.1"
			}
			fmt.Fprintf(w, `{"version":%q}`, version)
		case r.Method == "GET" && r.URL.Path == "/api/settings":
			w.Header().Set("X-Config-Version", "1")
			fmt.Fprint(w, `{"pages":[],"shortcuts":[]}`)
		default:
			t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusBadRequest)
		}
	})
	root := t.TempDir()
	p := paths{filepath.Join(root, "deck"), filepath.Join(root, "chrome", hostName+".json")}
	self := filepath.Join(root, "installer")
	if err := os.WriteFile(self, []byte("test executable"), 0700); err != nil {
		t.Fatal(err)
	}
	reg := &mockRegistration{}
	_, err := install(a, p, reg, self, false)
	if err == nil || !strings.Contains(err.Error(), "0.13.1") || checks.Load() != 2 {
		t.Fatalf("second version check did not stop install: %v (checks: %d)", err, checks.Load())
	}
	if reg.path != "" {
		t.Fatalf("installation did not restore registration: %q", reg.path)
	}
	for _, path := range []string{p.manifest, filepath.Join(p.root, record)} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("installation did not roll back %s: %v", path, err)
		}
	}
}
