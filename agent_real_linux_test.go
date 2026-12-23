//go:build linux

package main

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

// Opt-in, never contacts an existing Agent: starts the supplied release binary
// with a disposable configuration and verifies its identity before any writes.
func TestRealAgentSettingsLifecycle(t *testing.T) {
	binary := os.Getenv("MUSIC_DECK_TEST_AGENT")
	if binary == "" {
		t.Skip("set MUSIC_DECK_TEST_AGENT to an extracted official Linux Agent binary")
	}
	binary, err := filepath.Abs(binary)
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	for _, name := range []string{"home", "config", "runtime", "data", "cache", "instance"} {
		if err := os.Mkdir(filepath.Join(root, name), 0700); err != nil {
			t.Fatal(err)
		}
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := l.Addr().(*net.TCPAddr).Port
	l.Close()
	config := filepath.Join(root, "instance", "config.json")
	if err := os.WriteFile(config, []byte(fmt.Sprintf(`{"port":%d,"lan":{"enabled":false},"updates":{"auto":false},"pages":[{"id":"existing","title":"Existing","widgets":[]}],"shortcuts":[]}`, port)), 0600); err != nil {
		t.Fatal(err)
	}
	log, err := os.Create(filepath.Join(root, "agent.log"))
	if err != nil {
		t.Fatal(err)
	}
	defer log.Close()
	cmd := exec.Command(binary, "--config", config, "--port", fmt.Sprint(port))
	cmd.Dir = filepath.Dir(binary)
	cmd.Env = append(os.Environ(), "HOME="+filepath.Join(root, "home"), "XDG_CONFIG_HOME="+filepath.Join(root, "config"), "XDG_RUNTIME_DIR="+filepath.Join(root, "runtime"), "XDG_DATA_HOME="+filepath.Join(root, "data"), "XDG_CACHE_HOME="+filepath.Join(root, "cache"))
	cmd.Stdout = log
	cmd.Stderr = log
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { cmd.Process.Kill(); cmd.Wait() }()
	a := agent{port}
	var info object
	for deadline := time.Now().Add(60 * time.Second); time.Now().Before(deadline); {
		info, _, err = a.request(http.MethodGet, "/api/info", nil, "")
		if err == nil {
			break
		}
		time.Sleep(250 * time.Millisecond)
	}
	if err != nil {
		b, _ := os.ReadFile(log.Name())
		t.Fatalf("agent did not start: %v\n%s", err, b)
	}
	if info["version"] != testedAgentVersion || info["configPath"] != config || info["connected"] != false {
		t.Fatal("unexpected Agent version, config, or paired devices; refusing to test")
	}
	original, _, err := a.settings()
	if err != nil {
		t.Fatal(err)
	}
	p := paths{filepath.Join(root, "deck"), filepath.Join(root, "chrome", hostName+".json")}
	reg := &mockRegistration{}
	self := filepath.Join(root, "installer")
	if err := os.WriteFile(self, []byte("first test binary"), 0700); err != nil {
		t.Fatal(err)
	}
	cfg, err := install(a, p, reg, self, false)
	if err != nil {
		t.Fatal(err)
	}
	if check := a.checkDeck(cfg.Executable, false, ""); check["ok"] != true {
		t.Fatal(check)
	}
	unchanged, version, err := a.settings()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := install(a, p, reg, self, false); err != nil {
		t.Fatal(err)
	}
	_, afterVersion, err := a.settings()
	if err != nil || version != afterVersion {
		t.Fatalf("reinstall changed settings: %v", err)
	}
	// Confirm a stale revision cannot overwrite current settings.
	if _, _, err := a.request(http.MethodPut, "/api/settings", []byte(`{"pages":[],"shortcuts":[]}`), "0"); err == nil || err.Error() != "PhoneBox settings changed. Close Settings and retry" {
		t.Fatalf("stale revision was not rejected: %v", err)
	}
	current, currentVersion, err := a.settings()
	if err != nil || currentVersion != afterVersion || !reflect.DeepEqual(unchanged, current) {
		t.Fatalf("stale revision altered settings: %v", err)
	}
	// Simulate a deleted shortcut in the disposable Agent settings, and exercise
	// the same repair routine the native Chrome host calls.
	unchanged["shortcuts"] = []any{}
	raw, err := json.Marshal(unchanged)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := a.request(http.MethodPut, "/api/settings", raw, afterVersion); err != nil {
		t.Fatal(err)
	}
	check := a.checkDeck(cfg.Executable, false, "")
	if check["missing"] != "shortcut" {
		t.Fatal(check)
	}
	if result := a.checkDeck(cfg.Executable, true, str(check["repairVersion"])); result["ok"] != true {
		t.Fatal(result)
	}
	if err := os.WriteFile(self, []byte("upgraded test binary"), 0700); err != nil {
		t.Fatal(err)
	}
	upgraded, err := install(a, p, reg, self, false)
	if err != nil {
		t.Fatal(err)
	}
	if upgraded.Origin != cfg.Origin || upgraded.Folder != cfg.Folder || upgraded.Executable == cfg.Executable {
		t.Fatal("upgrade failed to preserve identity or update binary")
	}
	if result := a.checkDeck(upgraded.Executable, false, ""); result["ok"] != true {
		t.Fatal(result)
	}
	if _, err := install(a, p, reg, self, true); err != nil {
		t.Fatal(err)
	}
	removed, _, err := a.settings()
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(original, removed) || reg.path != "" {
		t.Fatal("uninstall changed unrelated settings or left registration")
	}
}
