package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestSetupSession(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/api/info" {
			w.Write([]byte(`{"version":"0.13.0"}`))
			return
		}
		if r.Method != "GET" || r.URL.Path != "/api/settings" {
			t.Errorf("unexpected change %s %s", r.Method, r.URL)
		}
		w.Header().Set("X-Config-Version", "14")
		w.Write([]byte(`{"pages":[],"shortcuts":[]}`))
	}))
	defer server.Close()
	u, _ := url.Parse(server.URL)
	port, _ := strconv.Atoi(u.Port())
	const addr = "127.0.0.1:12345"
	s := &setupSession{address: addr, key: "private", port: port, paths: paths{root: t.TempDir()}, done: make(chan struct{})}
	post := func(origin, key, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "http://"+addr+"/setup", strings.NewReader(body))
		req.Header.Set("Origin", origin)
		req.Header.Set("X-Music-Deck", key)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, req)
		return w
	}
	const origin = "http://" + addr
	const inspect = `{"action":"inspect"}`
	if post("https://example.org", "private", inspect).Code != 403 || post(origin, "", inspect).Code != 403 {
		t.Fatal("unexpected origin or absent key accepted")
	}
	w := post(origin, "private", inspect)
	var info object
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &info) != nil || info["port"] != float64(port) || info["agentError"] != nil || info["version"] != desktopVersion {
		t.Fatal(w.Body.String())
	}
	if _, err := s.action("install", 1); err == nil {
		t.Fatal("accepted unchecked port")
	}
	if _, err := s.action("inspect", 65536); err == nil {
		t.Fatal("accepted invalid port")
	}
	if _, err := s.action("verify", port); err == nil {
		t.Fatal("verified before install")
	}
	post(origin, "private", `{"action":"finish"}`)
	if post(origin, "private", inspect).Code != 410 {
		t.Fatal("session remained active")
	}
}

func TestChromeScanAndStoreOrigin(t *testing.T) {
	base := t.TempDir()
	for _, name := range []string{"Default", "Profile 1", "System Profile"} {
		path := filepath.Join(base, name)
		if name != "Default" {
			path = filepath.Join(path, "Web Applications", "Manifest Resources", musicApp)
		}
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	profiles, apps := scanChrome(base)
	if len(profiles) != 2 || len(apps) != 1 || apps[0] != "Profile 1" {
		t.Fatal(profiles, apps)
	}
	old := storeID
	t.Cleanup(func() { storeID = old })
	storeID = "invalid"
	if storeOrigin() != "" {
		t.Fatal("invalid ID accepted")
	}
	storeID = strings.Repeat("a", 32)
	if !knownOrigin("chrome-extension://"+storeID+"/", base) || knownOrigin("chrome-extension://"+strings.Repeat("b", 32)+"/", base) {
		t.Fatal("invalid store binding")
	}
}
