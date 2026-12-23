package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type object = map[string]any

const pageID = "musicdeck"
const shortcutID = "musicdeckcmd"
const marker = "<!-- PhoneBox Music Deck managed widget -->"
const pushPath = "/api/push/music_deck_v2"

// Update only after validating the settings lifecycle with that exact Agent release.
const testedAgentVersion = "0.13.0"

var agentVersionPattern = regexp.MustCompile(`^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$`)

type agent struct{ port int }

var localHTTP = &http.Client{
	Transport:     &http.Transport{Proxy: nil, MaxIdleConnsPerHost: 2},
	Timeout:       4 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func (a agent) request(method, path string, body []byte, version string) (reply object, header string, failure error) {
	start := time.Now()
	status := 0
	defer func() {
		event := "phonebox.snapshot"
		if path == "/api/info" {
			event = "phonebox.agent_version"
		} else if path == "/api/settings" {
			event = "phonebox.settings_read"
			if method == "PUT" {
				event = "phonebox.settings_write"
			}
		} else if strings.HasPrefix(path, "/api/run/") {
			event = "phonebox.verify"
		} else if method == "DELETE" {
			event = "phonebox.clear"
		} else if failure == nil {
			return
		}
		logs.write(logEntry{Event: event, HTTP: status, Reason: failureReason(failure), Duration: time.Since(start).Milliseconds()})
	}()
	if a.port < 1024 || a.port > 65535 {
		return nil, "", errors.New("invalid PhoneBox port")
	}
	req, err := http.NewRequest(method, fmt.Sprintf("http://127.0.0.1:%d%s", a.port, path), bytes.NewReader(body))
	if err != nil {
		return nil, "", err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if version != "" {
		req.Header.Set("X-Config-Version", version)
	}
	resp, err := localHTTP.Do(req)
	if err != nil {
		return nil, "", fmt.Errorf("start PhoneBox on port %d and retry", a.port)
	}
	defer resp.Body.Close()
	status = resp.StatusCode
	if resp.StatusCode == 409 {
		return nil, "", errors.New("PhoneBox settings changed. Close Settings and retry")
	}
	if resp.StatusCode == 404 && method == "DELETE" {
		return nil, "", nil
	}
	if resp.StatusCode/100 != 2 {
		return nil, "", fmt.Errorf("PhoneBox %s failed (HTTP %d)", strings.Split(path, "?")[0], resp.StatusCode)
	}
	if method != "GET" {
		io.Copy(io.Discard, io.LimitReader(resp.Body, 65536))
		return nil, "", nil
	}
	d := json.NewDecoder(io.LimitReader(resp.Body, 32<<20))
	d.UseNumber()
	var result object
	if d.Decode(&result) != nil {
		return nil, "", errors.New("unexpected response from PhoneBox")
	}
	return result, resp.Header.Get("X-Config-Version"), nil
}

func (a agent) requireTestedAgentVersion() error {
	info, _, err := a.request(http.MethodGet, "/api/info", nil, "")
	if err != nil {
		return fmt.Errorf("Could not confirm the PhoneBox Agent version: %w", err)
	}
	actual := str(info["version"])
	if actual == testedAgentVersion {
		return nil
	}
	if !agentVersionPattern.MatchString(actual) {
		actual = "unknown or non-release version"
	}
	return fmt.Errorf("PhoneBox Agent %s is not validated for Music Deck internal APIs. This build targets Agent %s only; use a Music Deck build validated for your Agent or manage the entries in PhoneBox Settings", actual, testedAgentVersion)
}

func (a agent) settings() (object, string, error) {
	if err := a.requireTestedAgentVersion(); err != nil {
		return nil, "", err
	}
	return a.readSettings()
}

func (a agent) readSettings() (object, string, error) {
	c, v, e := a.request("GET", "/api/settings", nil, "")
	if e != nil {
		return nil, "", e
	}
	if !regexp.MustCompile("^[0-9]{1,19}$").MatchString(v) {
		return nil, "", errors.New("PhoneBox must support versioned settings")
	}
	for _, key := range []string{"pages", "shortcuts"} {
		list, ok := c[key].([]any)
		if !ok {
			return nil, "", errors.New("unexpected PhoneBox configuration")
		}
		for _, item := range list {
			if str(obj(item)["id"]) == "" {
				return nil, "", fmt.Errorf("invalid %s list", key)
			}
		}
	}
	return c, v, nil
}

func obj(v any) object { m, _ := v.(object); return m }
func str(v any) string { s, _ := v.(string); return s }
func find(c object, key, id string) (object, int, error) {
	var found object
	index := -1
	for i, item := range c[key].([]any) {
		if strings.EqualFold(str(obj(item)["id"]), id) {
			if index >= 0 {
				return nil, -1, fmt.Errorf("duplicate ID %s in PhoneBox", id)
			}
			found, index = obj(item), i
		}
	}
	return found, index, nil
}

func options(p object) object {
	widgets, _ := p["widgets"].([]any)
	if len(widgets) != 1 {
		return nil
	}
	w := obj(widgets[0])
	if w["type"] != "html" || w["id"] != "musicdeckplayer" {
		return nil
	}
	return obj(w["options"])
}

func merge(c object, exe, old string, remove bool) error {
	p, pi, e := find(c, "pages", pageID)
	if e != nil {
		return e
	}
	s, si, e := find(c, "shortcuts", shortcutID)
	if e != nil {
		return e
	}
	if p != nil && !strings.Contains(str(options(p)["html"]), marker) {
		return errors.New("an unrelated page uses musicdeck")
	}
	cmd := str(s["cmd"])
	if s != nil && (s["args"] != "--command {value}" || !(cmd == exe || (cmd != "" && old != "" && cmd == old && p != nil))) {
		return errors.New("an unrelated shortcut uses musicdeckcmd")
	}
	if remove {
		for k, i := range map[string]int{"pages": pi, "shortcuts": si} {
			if i >= 0 {
				items := c[k].([]any)
				c[k] = append(items[:i], items[i+1:]...)
			}
		}
		return nil
	}
	if p == nil {
		p = object{"id": pageID, "title": "Music Deck", "icon": "🎧", "enabled": true, "widgets": []any{
			object{"id": "musicdeckplayer", "type": "html", "x": 0, "y": 0, "w": 12, "h": 6, "options": object{}},
		}}
		c["pages"] = append(c["pages"].([]any), p)
	}
	options(p)["html"] = strings.TrimSpace(widget) + "\n" + marker
	if s == nil {
		s = object{"id": shortcutID, "label": "Music Deck command", "icon": "🎧", "toggle": false}
		c["shortcuts"] = append(c["shortcuts"].([]any), s)
	}
	s["cmd"] = exe
	s["args"] = "--command {value}"
	s["value"] = object{"min": 1, "max": 500000000000, "step": 1}
	return nil
}

func (a agent) verify() error {
	if err := a.requireTestedAgentVersion(); err != nil {
		return err
	}
	read := func() object { r, _, _ := a.request("GET", pushPath, nil, ""); return obj(r["data"]) }
	state := read()
	rev, _ := state["rev"].(json.Number)
	n, _ := rev.Int64()
	observed, _ := state["observedAt"].(json.Number)
	t, _ := observed.Int64()
	age := time.Now().UnixMilli() - t
	if n < 1 || n > 30000000 || age < -1000 || age > 35000 || obj(state["cap"])["refresh"] != true {
		return errors.New("open one YouTube Music player and enable Music Deck in Chrome")
	}
	token := n*16384 + 11*1024
	if _, _, e := a.request("POST", fmt.Sprintf("/api/run/%s?value=%d", shortcutID, token), nil, ""); e != nil {
		return e
	}
	for deadline := time.Now().Add(9 * time.Second); time.Now().Before(deadline); {
		time.Sleep(200 * time.Millisecond)
		result := read()
		ack := obj(result["ack"])
		if fmt.Sprint(ack["token"]) == fmt.Sprint(token) && ack["status"] == "ok" && result["rev"] != rev {
			return nil
		}
	}
	return errors.New("no reply. Reload Music Deck in Chrome and reopen YouTube Music")
}

var errReadback = errors.New("PhoneBox saved the update but verification failed. Retry setup")

func saveSettings(a agent, c object, v string, before []byte, remove bool) error {
	raw, e := json.Marshal(c)
	if e != nil {
		return e
	}
	if bytes.Equal(raw, before) {
		return nil
	}
	// The desktop Agent can restart between reading settings and saving them.
	if e = a.requireTestedAgentVersion(); e != nil {
		return e
	}
	if _, _, e = a.request("PUT", "/api/settings", raw, v); e != nil {
		return e
	}
	cur, _, e := a.settings()
	if e != nil {
		return errors.Join(errReadback, e)
	}
	p, _, _ := find(cur, "pages", pageID)
	s, _, _ := find(cur, "shortcuts", shortcutID)
	if remove && p == nil && s == nil {
		return nil
	}
	expected, _, _ := find(c, "shortcuts", shortcutID)
	if !remove && s != nil && s["cmd"] == expected["cmd"] && s["args"] == expected["args"] &&
		str(options(p)["html"]) == strings.TrimSpace(widget)+"\n"+marker {
		return nil
	}
	return errReadback
}

func legacySender(root string) string {
	path := filepath.Join(root, "DeckSend.exe")
	if _, err := os.Stat(path); err == nil {
		return path
	}
	return ""
}
