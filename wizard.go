package main

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"sync"
	"time"
)

//go:embed installer/index.html installer/setup.js installer/setup.css
var installer embed.FS

type setupSession struct {
	mu           sync.Mutex
	address, key string
	paths        paths
	port         int
	installed    *installation
	done         chan struct{}
}

func scanChrome(base string) (profiles, apps []string) {
	dirs, _ := os.ReadDir(base)
	for _, d := range dirs {
		if d.IsDir() && chromeProfile.MatchString(d.Name()) {
			profiles = append(profiles, d.Name())
			if hasApp(base, d.Name()) {
				apps = append(apps, d.Name())
			}
		}
	}
	return
}

func (s *setupSession) inspect() object {
	profiles, apps := scanChrome(chromeHome())
	var manifest struct{ Version string }
	old, err := load(s.paths.root)
	info := object{
		"os":      map[string]string{"darwin": "macOS", "linux": "Linux", "windows": "Windows"}[runtime.GOOS],
		"cpu":     map[string]string{"amd64": "x64", "arm64": "ARM64"}[runtime.GOARCH],
		"version": desktopVersion, "upgrade": err == nil, "port": s.port,
		"chrome": chromeExecutable() != "", "profiles": profiles, "apps": apps,
	}
	if err == nil {
		if b, e := os.ReadFile(filepath.Join(old.Folder, "manifest.json")); e == nil && json.Unmarshal(b, &manifest) == nil {
			info["previous"] = manifest.Version
		}
	}
	if _, _, e := (agent{s.port}).settings(); e != nil {
		info["agentError"] = e.Error()
	}
	return info
}

func (s *setupSession) action(action string, port int) (object, error) {
	if action == "finish" {
		select {
		case <-s.done:
		default:
			close(s.done)
		}
		return object{}, nil
	}
	if s.installed == nil {
		if action == "inspect" {
			if port != 0 {
				if port < 1024 || port > 65535 {
					return nil, errors.New("Enter a port from 1024 to 65535.")
				}
				s.port = port
			}
			return s.inspect(), nil
		}
		if action != "install" || port != s.port {
			return nil, errors.New("Check the PhoneBox port before continuing.")
		}
		if _, err := run([]string{"--quiet", "--port", strconv.Itoa(s.port)}); err != nil {
			return nil, err
		}
		cfg, err := load(s.paths.root)
		if err != nil {
			return nil, err
		}
		s.installed = &cfg
	}
	cfg := s.installed
	switch action {
	case "install", "inspect":
		result := object{"folder": cfg.Folder, "port": cfg.Port}
		if storeOrigin() != "" && cfg.Origin == storeOrigin() {
			result["store"] = storeID
		}
		return result, nil
	case "reveal":
		reveal(filepath.Dir(cfg.Folder))
	case "verify":
		if check := (agent{cfg.Port}).checkDeck(cfg.Executable, false, ""); check["ok"] != true {
			if message := str(check["error"]); message != "" {
				return nil, errors.New(message)
			}
			return nil, errors.New("Open Check setup in the Chrome extension to restore missing PhoneBox entries.")
		}
		if err := (agent{cfg.Port}).verify(); err != nil {
			return nil, err
		}
	default:
		return nil, errors.New("Unknown setup step.")
	}
	return object{}, nil
}

func (s *setupSession) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
	if r.Host != s.address {
		http.Error(w, "Wrong host", 403)
		return
	}
	if r.Method == "GET" {
		file := map[string]string{"/": "index.html", "/setup.js": "setup.js", "/setup.css": "setup.css"}[r.URL.Path]
		if file == "" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", map[string]string{"index.html": "text/html; charset=utf-8", "setup.js": "text/javascript", "setup.css": "text/css"}[file])
		b, _ := installer.ReadFile("installer/" + file)
		w.Write(b)
		return
	}
	if r.Method != "POST" || r.URL.Path != "/setup" || r.Header.Get("Origin") != "http://"+s.address || r.Header.Get("X-Music-Deck") != s.key {
		http.Error(w, "Forbidden", 403)
		return
	}
	var request struct {
		Action string
		Port   int
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 512)).Decode(&request) != nil {
		http.Error(w, "Invalid request", 400)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	select {
	case <-s.done:
		http.Error(w, "Setup closed", 410)
		return
	default:
	}
	start := time.Now()
	result, err := s.action(request.Action, request.Port)
	switch request.Action {
	case "inspect", "install", "verify", "reveal", "finish":
		recordResult("wizard."+request.Action, start, err)
	default:
		logs.write(logEntry{Event: "wizard.invalid_request"})
	}
	w.Header().Set("Content-Type", "application/json")
	if err != nil {
		result = object{"error": err.Error()}
	}
	json.NewEncoder(w).Encode(result)
}

// Only interactive installation opens a short-lived loopback listener. The
// random capability lives in the URL fragment, outside HTTP request paths.
func wizard(p paths, port int) error {
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer ln.Close()
	var key [32]byte
	if _, err = rand.Read(key[:]); err != nil {
		return err
	}
	s := &setupSession{address: ln.Addr().String(), key: fmt.Sprintf("%x", key), paths: p, port: port, done: make(chan struct{})}
	server := &http.Server{Handler: s, ReadTimeout: 5 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 20 * time.Second}
	stopped := make(chan error, 1)
	go func() { stopped <- server.Serve(ln) }()
	if err = openSetup("http://" + s.address + "/#" + s.key); err != nil {
		server.Close()
		return err
	}
	select {
	case <-s.done:
	case <-time.After(15 * time.Minute):
	case err := <-stopped:
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	return server.Shutdown(ctx)
}
