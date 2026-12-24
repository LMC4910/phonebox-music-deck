package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

type mockRegistration struct{ path string }

func (r *mockRegistration) current() (string, error) { return r.path, nil }
func (r *mockRegistration) set(path string) error    { r.path = path; return nil }

func TestInstallLifecycle(t *testing.T) {
	root := t.TempDir()
	p := paths{filepath.Join(root, "Deck with spaces"), filepath.Join(root, "chrome", hostName+".json")}
	data := []byte("{\"pages\":[{\"id\":\"music\"}],\"shortcuts\":[],\"large\":9007199254740993}")
	version := 1
	conflict := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/api/info" {
			w.Write([]byte(`{"version":"0.13.0"}`))
			return
		}
		if r.URL.Path == pushPath && r.Method == "DELETE" {
			return
		}
		if r.URL.Path != "/api/settings" {
			t.Errorf("unexpected path %s", r.URL.Path)
			w.WriteHeader(400)
			return
		}
		if r.Method == "PUT" {
			if conflict || r.Header.Get("X-Config-Version") != strconv.Itoa(version) {
				w.WriteHeader(409)
				return
			}
			data, _ = io.ReadAll(r.Body)
			version++
		}
		w.Header().Set("X-Config-Version", strconv.Itoa(version))
		w.Write(data)
	}))
	defer server.Close()
	uri, _ := url.Parse(server.URL)
	port, _ := strconv.Atoi(uri.Port())
	a := agent{port}
	reg := &mockRegistration{}
	self := filepath.Join(root, "fake-setup")
	os.WriteFile(self, []byte("v1"), 0700)
	cfg, e := install(a, p, reg, self, false)
	if e != nil {
		t.Fatal(e)
	}
	if reg.path != p.manifest || !bytes.Contains(data, []byte("9007199254740993")) {
		t.Fatal("lost original settings or registration")
	}
	for _, name := range extensionFiles() {
		if _, e = os.Stat(filepath.Join(cfg.Folder, name)); e != nil {
			t.Fatal(e)
		}
	}
	if e = checkOwner(reg.path, cfg.Folder); e != nil {
		t.Fatal(e)
	}
	if _, e = install(a, p, reg, self, false); e != nil || version != 2 {
		t.Fatalf("duplicate setup: %v, version %d", e, version)
	}
	conflict = true
	os.WriteFile(self, []byte("v2"), 0700)
	if _, e = install(a, p, reg, self, false); e == nil {
		t.Fatal("conflict ignored")
	}
	if after, e := load(p.root); e != nil || after != cfg {
		t.Fatal("rollback failed")
	}
	conflict = false
	// Exact manifest from published community-v1.1.0 (719232b8).
	// Exercise the previous extension/record schema on every OS without
	// executing the historical unsigned binary or altering real settings.
	priorManifest, e := os.ReadFile(filepath.Join("tests", "fixtures", "community-v1.1.0-manifest.json"))
	if e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(filepath.Join(cfg.Folder, "manifest.json"), priorManifest, 0600); e != nil {
		t.Fatal(e)
	}
	// A store-enabled upgrade must keep the original unpacked approval.
	previousID := storeID
	t.Cleanup(func() { storeID = previousID })
	storeID = strings.Repeat("p", 32)
	next, e := install(a, p, reg, self, false)
	if e != nil || next.Executable == cfg.Executable || next.Origin != cfg.Origin || next.Port != cfg.Port {
		t.Fatal("upgrade failed", e)
	}
	currentManifest, e := os.ReadFile(filepath.Join(next.Folder, "manifest.json"))
	embeddedManifest, _ := assets.ReadFile("extension/manifest.json")
	if e != nil || !bytes.Equal(currentManifest, embeddedManifest) || bytes.Equal(currentManifest, priorManifest) {
		t.Fatal("previous-release manifest not upgraded", e)
	}
	if _, e := os.Stat(filepath.Join(next.Folder, "youtube-provider.js")); e != nil {
		t.Fatal("new provider asset missing after upgrade", e)
	}
	if next.Folder != cfg.Folder {
		t.Fatal("extension folder changed, losing Chrome approval")
	}
	if _, e = install(a, p, reg, self, true); e != nil {
		t.Fatal(e)
	}
	if reg.path != "" || strings.Contains(string(data), shortcutID) || !bytes.Contains(data, []byte("music")) {
		t.Fatal("uninstall failed")
	}
	fresh, e := install(a, p, reg, self, false)
	if e != nil || fresh.Origin != storeOrigin() || checkOwner(reg.path, fresh.Folder) != nil {
		t.Fatalf("fresh store installation: %v", e)
	}
}

func TestValidation(t *testing.T) {
	if originFor("C:\\Deck\\extension", true) != "chrome-extension://bmhfipgmlpfjcklggecpniihioojgfdd/" {
		t.Fatal("Windows extension ID")
	}
	if validToken(1) || validToken(16384+4096+101) || !validToken(30000000*16384+11264) {
		t.Fatal("token bounds")
	}
	state := object{"schema": 2.0, "state": "ready", "extra": "private", "art": "https://example.com", "track": object{"title": "Test", "cookie": "private"}}
	blob, e := sanitize(state)
	if e != nil || bytes.Contains(blob, []byte("private")) || bytes.Contains(blob, []byte("example.com")) {
		t.Fatal("leaked metadata")
	}
	c := object{"pages": []any{object{"id": "MusicDeck"}}, "shortcuts": []any{}}
	if merge(c, "cmd", "", false) == nil {
		t.Fatal("page collision ignored")
	}
}

func TestUpgradeNotification(t *testing.T) {
	t.Chdir(t.TempDir())
	root, _ := os.Getwd()
	first := installation{Origin: "chrome-extension://test/", Folder: filepath.Join(root, "extension"), Executable: filepath.Join(root, "music-deck-old")}
	var out bytes.Buffer
	c := channel{installed: first, out: &out}
	closeListener, err := c.listen()
	if err != nil {
		t.Fatal(err)
	}
	defer closeListener()
	write := func(cfg installation) {
		data, _ := json.Marshal(cfg)
		if err := atomicFile(record, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	manifest, _ := assets.ReadFile("extension/manifest.json")
	if err := atomicFile(filepath.Join(first.Folder, "manifest.json"), manifest, 0600); err != nil {
		t.Fatal(err)
	}
	write(first)
	if sendCommand("0") == nil || sendLive(0) == nil {
		t.Fatal("accepted shortcut or unchanged installation")
	}
	next := first
	next.Executable = filepath.Join(root, "music-deck-new")
	foreign := next
	foreign.Origin = "chrome-extension://other/"
	write(foreign)
	if sendLive(0) == nil {
		t.Fatal("accepted a different extension")
	}
	write(next)
	if sendLive(0) != nil || sendLive(0) == nil {
		t.Fatal("expected a single update notification")
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	var event object
	if out.Len() < 4 || json.Unmarshal(out.Bytes()[4:], &event) != nil || event["event"] != "installed" || str(event["version"]) == "" {
		t.Fatal("missing version notification")
	}
}

func TestQueueArtwork(t *testing.T) {
	thumb := "data:image/webp;base64,AAAA"
	rows := []any{object{"art": thumb}, object{"art": "https://example.com/private"}}
	state := object{"schema": 2.0, "state": "ready", "rows": rows, "provider": "YouTube Music"}
	data, err := sanitize(state)
	if err != nil || !bytes.Contains(data, []byte(thumb)) || bytes.Contains(data, []byte("private")) ||
		!bytes.Contains(data, []byte("YouTube Music")) {
		t.Fatal("incorrect artwork filtering")
	}
	name := string(bytes.Repeat([]byte("🎶"), 130))
	rows = nil
	for i := 0; i < 30; i++ {
		rows = append(rows, object{"art": thumb + string(bytes.Repeat([]byte("A"), 1200)), "title": name, "artist": name})
	}
	state["rows"] = rows
	state["art"] = thumb + string(bytes.Repeat([]byte("A"), 16000))
	data, err = sanitize(state)
	if err != nil || len(data) > 65536 || bytes.Count(data, []byte(name)) != 60 {
		t.Fatal("oversized push or lost metadata")
	}
}

func TestAutoplayRows(t *testing.T) {
	s := object{"schema": 2.0, "state": "ready", "queueTotal": 30.0, "autoplayTotal": 28.0,
		"rows": []any{object{"title": "Auto", "autoplay": true, "move": true, "remove": true, "play": true}}}
	data, err := sanitize(s)
	var out object
	if err != nil || json.Unmarshal(data, &out) != nil || out["autoplayTotal"] != 28.0 {
		t.Fatal("missing autoplay count")
	}
	row := obj(out["rows"].([]any)[0])
	if row["autoplay"] != true || row["move"] != false || row["remove"] != false || row["play"] != true {
		t.Fatal("autoplay row capabilities changed")
	}
}

func TestQueuePage(t *testing.T) {
	if !validToken(16384+14*1024+1) || !validToken(16384+15*1024+29) || validToken(16384+15*1024) || validToken(16384+15*1024+30) {
		t.Fatal("invalid queue operation bounds")
	}
	s := object{"schema": 2.0, "state": "ready", "queueMode": "up-next", "queueTotal": 71.0,
		"queueOffset": 0.0, "queuePage": 2.0, "queueSource": "video", "video": "private",
		"rows": []any{object{"current": true, "entry": "private"}, object{"title": "Later"}}}
	data, err := sanitize(s)
	if err != nil || !bytes.Contains(data, []byte(`"queuePage":2`)) || bytes.Contains(data, []byte("private")) {
		t.Fatal("invalid queue metadata")
	}
	s["queuePage"] = 3.0
	data, _ = sanitize(s)
	if bytes.Contains(data, []byte("queuePage")) {
		t.Fatal("invalid page exposed")
	}
}

func TestStream(t *testing.T) {
	t.Chdir(t.TempDir())
	cfg := installation{Origin: "chrome-extension://test/", Port: 9876}
	in, w := io.Pipe()
	r, out := io.Pipe()
	if host(cfg, "chrome-extension://other/", in, out) == nil {
		t.Fatal("wrong extension accepted")
	}
	done := make(chan error, 1)
	go func() { done <- host(cfg, cfg.Origin, in, out) }()
	timeout := time.AfterFunc(6*time.Second, func() { w.Close(); r.Close() })
	defer timeout.Stop()
	read := func() object {
		var n uint32
		if e := binary.Read(r, binary.LittleEndian, &n); e != nil {
			t.Fatal(e)
		}
		b := make([]byte, n)
		if _, e := io.ReadFull(r, b); e != nil {
			t.Fatal(e)
		}
		var result object
		if e := json.Unmarshal(b, &result); e != nil {
			t.Fatal(e)
		}
		return result
	}
	frame := func(m object) object {
		b, _ := json.Marshal(m)
		binary.Write(w, binary.LittleEndian, uint32(len(b)))
		w.Write(b)
		return read()
	}
	if frame(object{"op": "setup"})["port"] != 9876.0 {
		t.Fatal("no setup handshake")
	}
	if sendCommand("27648") == nil {
		t.Fatal("inactive host accepted command")
	}
	if frame(object{"op": "exchange", "active": true, "stream": true, "port": 9876})["stream"] != true {
		t.Fatal("no stream")
	}
	go func() { done <- sendCommand("27648") }()
	if msg := read(); msg["token"] != 27648.0 || msg["event"] != "command" {
		t.Fatal(msg)
	}
	if e := <-done; e != nil {
		t.Fatal(e)
	}
	w.Close()
	if e := <-done; e != nil {
		t.Fatal(e)
	}
	if sendCommand("27648") == nil {
		t.Fatal("dead endpoint accepted command")
	}
}

func TestSleepTimerProtocol(t *testing.T) {
	for arg := int64(0); arg <= 11; arg++ {
		if !validToken(16384 + 11*1024 + arg) {
			t.Fatal("valid sleep timer preset rejected", arg)
		}
	}
	if validToken(16384+11*1024+12) || validToken(16384+11*1024+1023) {
		t.Fatal("invalid sleep timer preset")
	}
	state := object{"schema": 2.0, "state": "ready", "observedAt": 1700000000000.0, "sleepDeadline": 1700000300000.0,
		"cap": object{"sleepTimer": true}, "sleepTimer": object{"profile": "PRIVATE", "tabId": 42}}
	blob, e := sanitize(state)
	if e != nil || !bytes.Contains(blob, []byte(`"sleepDeadline":1700000300000`)) || bytes.Contains(blob, []byte("PRIVATE")) {
		t.Fatal("sleep timer projection", e, string(blob))
	}
	state["sleepDeadline"] = 1700008000000.0
	blob, e = sanitize(state)
	if e != nil || bytes.Contains(blob, []byte("sleepDeadline")) {
		t.Fatal("invalid deadline forwarded", e, string(blob))
	}
}

func TestLibraryCapabilities(t *testing.T) {
	state := object{"schema": 2.0, "state": "ready", "cap": object{"like": true, "radio": true}, "liked": true, "videoId": "private"}
	blob, e := sanitize(state)
	if e != nil || !bytes.Contains(blob, []byte(`"liked":true`)) || !bytes.Contains(blob, []byte(`"radio":true`)) || bytes.Contains(blob, []byte("private")) {
		t.Fatal("current track capability projection", e, string(blob))
	}
	state["cap"] = object{}
	blob, e = sanitize(state)
	if e != nil || bytes.Contains(blob, []byte(`"liked"`)) {
		t.Fatal("like state without capability", e, string(blob))
	}
}

func TestSearchFramesDoNotLeakEncodedQuery(t *testing.T) {
	// Two private bytes in a revision field are not a player revision.
	tag, word, seq := int64(3839), int64(0x6869), int64(0)
	token := (1+tag%256*65536+word)*16384 + 11*1024 + 64 + tag/256*64 + seq
	if !validToken(token) || !searchToken(token) {
		t.Fatal("valid query frame")
	}
	if e := tracedCommand("test", token, 1700000000000); e.Command != "catalog_search" || e.Revision != 0 || e.TraceID != "" {
		t.Fatal("query frame leaked to logs", e)
	}
	state := object{"schema": 2.0, "state": "ready", "ack": object{"token": float64(token), "status": "ok"},
		"searchTransfer": object{"tag": float64(tag), "seq": 0.0, "status": "received", "query": "secret"}}
	blob, err := sanitize(state)
	if err != nil || bytes.Contains(blob, []byte(`"token"`)) || bytes.Contains(blob, []byte("secret")) ||
		!bytes.Contains(blob, []byte(`"status":"received"`)) {
		t.Fatal("encoded text or query leaked to panel", err, string(blob))
	}
}

func TestProfileExclusiveNativeOwner(t *testing.T) {
	t.Chdir(t.TempDir())
	first, err := claimNativeOwner()
	if err != nil {
		t.Fatal(err)
	}
	defer first()
	if second, err := claimNativeOwner(); !errors.Is(err, errProfileConflict) {
		if second != nil {
			second()
		}
		t.Fatal("second native owner was not refused", err)
	}
	first()
	second, err := claimNativeOwner()
	if err != nil {
		t.Fatal("lease was not released", err)
	}
	second()
}

func TestConflictingProfileGetsDiagnosticWithoutEndpointWrite(t *testing.T) {
	t.Chdir(t.TempDir())
	release, err := claimNativeOwner()
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	var request, response bytes.Buffer
	payload := []byte(`{"op":"exchange","active":true,"stream":true,"port":8765}`)
	binary.Write(&request, binary.LittleEndian, uint32(len(payload)))
	request.Write(payload)
	cfg := installation{Origin: "chrome-extension://test/"}
	if err := host(cfg, cfg.Origin, &request, &response); err != nil {
		t.Fatal(err)
	}
	var n uint32
	if err := binary.Read(&response, binary.LittleEndian, &n); err != nil {
		t.Fatal(err)
	}
	var reply object
	if err := json.Unmarshal(response.Next(int(n)), &reply); err != nil || reply["ok"] != false || reply["error"] != errProfileConflict.Error() {
		t.Fatal("missing conflict diagnostic", err, reply)
	}
	if _, err := os.Stat(endpointFile); !os.IsNotExist(err) {
		t.Fatal("conflicting profile touched endpoint")
	}
}


func TestCatalogActionProjection(t *testing.T) {
    for arg := int64(30); arg < 42; arg++ {
        if !validToken(16384+8*1024+arg) { t.Fatal("catalog Play now rejected",arg) }
    }
    state := object{"schema": 2.0,"state":"ready","catalog":[]any{
        object{"title":"Result","kind":"song","play":true,"add":false,"addUnavailable":"queue","videoId":"PRIVATE"},
        object{"title":"Collection","kind":"album","play":true,"open":true},
    }}
    blob,e:=sanitize(state)
    if e!=nil || !bytes.Contains(blob,[]byte(`"play":true`)) || !bytes.Contains(blob,[]byte(`"addUnavailable":"queue"`)) || bytes.Contains(blob,[]byte("PRIVATE")) {
        t.Fatal("catalog action projection",e,string(blob))
    }
}
