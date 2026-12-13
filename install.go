package main

import (
	"bytes"
	"crypto/sha256"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"unicode/utf16"
)

//go:embed extension/*.js extension/*.png extension/setup.html extension/manifest.json
var assets embed.FS

//go:embed widget/music-deck.html
var widget string

var desktopVersion = func() string {
	var manifest struct{ Version string }
	data, _ := assets.ReadFile("extension/manifest.json")
	if json.Unmarshal(data, &manifest) != nil || manifest.Version == "" {
		panic("invalid embedded manifest")
	}
	return manifest.Version
}()

const hostName = "com.phoneboxcommunity.musicdeck"
const record = "installation.json"

// Only set at build time, after the store assigns this project an ID.
// Keep a single authorized origin per install, including legacy upgrades.
var storeID string

func storeOrigin() string {
	if regexp.MustCompile("^[a-p]{32}$").MatchString(storeID) {
		return "chrome-extension://" + storeID + "/"
	}
	return ""
}

func knownOrigin(origin, folder string) bool {
	return origin != "" && (origin == originFor(folder, runtime.GOOS == "windows") || origin == storeOrigin())
}

type installation struct {
	Origin, Folder, Executable string
	Port                       int
}
type paths struct{ root, manifest string }

func load(root string) (installation, error) {
	var cfg installation
	data, e := os.ReadFile(filepath.Join(root, record))
	if e == nil {
		e = json.Unmarshal(data, &cfg)
	}
	return cfg, e
}

func originFor(folder string, windows bool) string {
	data := []byte(folder)
	if windows {
		if len(folder) > 1 && folder[1] == ':' {
			folder = strings.ToUpper(folder[:1]) + folder[1:]
		}
		data = nil
		for _, n := range utf16.Encode([]rune(folder)) {
			data = append(data, byte(n), byte(n>>8))
		}
	}
	hash := sha256.Sum256(data)
	id := []byte{}
	for _, b := range hash[:16] {
		id = append(id, 'a'+b/16, 'a'+b%16)
	}
	return "chrome-extension://" + string(id) + "/"
}

func atomicFile(path string, data []byte, mode fs.FileMode) error {
	dir := filepath.Dir(path)
	if e := os.MkdirAll(dir, 0700); e != nil {
		return e
	}
	f, e := os.CreateTemp(dir, ".music-deck-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(data); e == nil {
		e = f.Chmod(mode)
	}
	if err := f.Close(); e == nil {
		e = err
	}
	if e != nil {
		return e
	}
	return os.Rename(f.Name(), path)
}

type transaction struct{ undo []func() error }

func (t *transaction) write(path string, data []byte, mode fs.FileMode) error {
	info, e := os.Lstat(path)
	var old []byte
	if e == nil {
		if !info.Mode().IsRegular() {
			return fmt.Errorf("unexpected file at %s", path)
		}
		if old, e = os.ReadFile(path); e != nil {
			return e
		}
		if bytes.Equal(old, data) && (runtime.GOOS == "windows" || info.Mode().Perm() == mode) {
			return nil
		}
	} else if !os.IsNotExist(e) {
		return e
	}
	if e = atomicFile(path, data, mode); e != nil {
		return e
	}
	t.undo = append(t.undo, func() error {
		if info == nil {
			return os.Remove(path)
		}
		return atomicFile(path, old, info.Mode().Perm())
	})
	return nil
}
func (t *transaction) rollback() error {
	var err error
	for i := len(t.undo) - 1; i >= 0; i-- {
		err = errors.Join(err, t.undo[i]())
	}
	return err
}

type registration interface {
	current() (string, error)
	set(string) error
}

func extensionFiles() []string {
	entries, _ := assets.ReadDir("extension")
	names := []string{}
	for _, file := range entries {
		names = append(names, file.Name())
	}
	return names
}

type manifest struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Type        string   `json:"type"`
	Path        string   `json:"path"`
	Origins     []string `json:"allowed_origins"`
}

func checkOwner(path, folder string) error {
	var m manifest
	var ext object
	data, e := os.ReadFile(path)
	if e != nil {
		return e
	}
	config, e := os.ReadFile(filepath.Join(folder, "manifest.json"))
	if e != nil {
		return e
	}
	if json.Unmarshal(data, &m) != nil || m.Name != hostName || len(m.Origins) != 1 || !knownOrigin(m.Origins[0], folder) ||
		json.Unmarshal(config, &ext) != nil || ext["name"] != "PhoneBox Music Deck" || ext["key"] != nil {
		return errors.New("another extension owns this registration. No files changed")
	}
	return nil
}

func install(a agent, p paths, reg registration, self string, remove bool) (cfg installation, err error) {
	cfg, err = load(p.root)
	fresh := os.IsNotExist(err)
	if err != nil && !fresh {
		return cfg, err
	}
	registered, err := reg.current()
	if err != nil {
		return cfg, err
	}
	if fresh {
		cfg.Folder = filepath.Join(p.root, "extension")
		if runtime.GOOS == "windows" && registered != "" {
			if registered != p.manifest {
				cfg.Folder = filepath.Join(filepath.Dir(filepath.Dir(registered)), "extension")
			} else if old, e := os.ReadFile(filepath.Join(p.root, "previous-registration.txt")); e == nil {
				cfg.Folder = filepath.Join(filepath.Dir(filepath.Dir(string(old))), "extension")
			}
		}
		if registered != "" {
			if err = checkOwner(registered, cfg.Folder); err != nil {
				return cfg, err
			}
		} else if _, e := os.Lstat(filepath.Join(cfg.Folder, "manifest.json")); e == nil {
			return cfg, errors.New("an existing extension folder needs manual review")
		}
	} else if (registered != "" && registered != p.manifest) || !knownOrigin(cfg.Origin, cfg.Folder) || filepath.Dir(cfg.Executable) != p.root {
		return cfg, errors.New("Music Deck registration changed. Check the installed copy")
	}
	if remove && fresh {
		return cfg, errors.New("no bundled Music Deck installation found")
	}
	current, v, err := a.settings()
	if err != nil {
		return cfg, err
	}
	before, err := json.Marshal(current)
	if err != nil {
		return cfg, err
	}
	old := cfg.Executable
	if fresh && registered != "" {
		old = legacySender(p.root)
	}
	binary, err := os.ReadFile(self)
	if err != nil {
		return cfg, err
	}
	hash := sha256.Sum256(binary)
	name := fmt.Sprintf("music-deck-%x", hash[:8])
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	cfg.Executable = filepath.Join(p.root, name)
	if fresh {
		cfg.Origin = originFor(cfg.Folder, runtime.GOOS == "windows")
		if registered == "" && storeOrigin() != "" {
			cfg.Origin = storeOrigin()
		}
	}
	cfg.Port = a.port
	if err = merge(current, cfg.Executable, old, remove); err != nil {
		return cfg, err
	}
	if remove {
		if err = saveSettings(a, current, v, before, true); err != nil {
			return cfg, err
		}
		if registered != "" {
			if err = reg.set(""); err != nil {
				return cfg, err
			}
		}
		a.request("DELETE", pushPath, nil, "")
		files := []string{p.manifest, old, filepath.Join(p.root, record), filepath.Join(p.root, wakeConfig), filepath.Join(p.root, pendingLaunch), filepath.Join(p.root, launchGuard)}
		if cfg.Folder == filepath.Join(p.root, "extension") {
			for _, file := range extensionFiles() {
				files = append(files, filepath.Join(cfg.Folder, file))
			}
		}
		for _, file := range files {
			if e := os.Remove(file); e != nil && !os.IsNotExist(e) {
				return cfg, e
			}
		}
		return cfg, nil
	}
	t := transaction{}
	defer func() {
		// After a successful PUT the shortcut may already point at the new
		// binary. Keep it available even if the readback was interrupted.
		if err != nil && !errors.Is(err, errReadback) {
			err = errors.Join(err, t.rollback())
		}
	}()
	if err = t.write(cfg.Executable, binary, 0700); err != nil {
		return cfg, err
	}
	for _, file := range extensionFiles() {
		data, e := assets.ReadFile("extension/" + file)
		if e != nil {
			return cfg, e
		}
		if err = t.write(filepath.Join(cfg.Folder, file), data, 0600); err != nil {
			return cfg, err
		}
	}
	state, _ := json.Marshal(cfg)
	m, _ := json.Marshal(manifest{hostName, "PhoneBox Music Deck", "stdio", cfg.Executable, []string{cfg.Origin}})
	if err = t.write(filepath.Join(p.root, record), state, 0600); err != nil {
		return cfg, err
	}
	if err = t.write(p.manifest, m, 0600); err != nil {
		return cfg, err
	}
	if registered != p.manifest {
		if err = reg.set(p.manifest); err != nil {
			return cfg, err
		}
		t.undo = append(t.undo, func() error { return reg.set(registered) })
	}
	if actual, e := reg.current(); e != nil || actual != p.manifest {
		return cfg, errors.New("could not register Music Deck with Chrome")
	}
	if err = saveSettings(a, current, v, before, false); err != nil {
		return cfg, err
	}
	if old != cfg.Executable && filepath.Dir(old) == p.root && strings.HasPrefix(filepath.Base(old), "music-deck-") {
		os.Remove(old)
	}
	return cfg, nil
}
