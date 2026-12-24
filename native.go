package main

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

func validToken(n int64) bool {
	rev, op, arg := n/16384, n%16384/1024, n%1024
	if rev < 1 || rev > 30000000 {
		return false
	}
	switch op {
	case 1:
		return arg <= 1
	case 11:
		if arg <= 11 {
			return true
		}
		if arg == 13 {
			tag, length := rev/128, rev%128
			return tag >= 1 && tag <= 3839 && length >= 1 && length <= 96
		}
		if arg == 14 {
			return rev >= 1 && rev <= 3839
		}
		if arg >= 16 && arg <= 31 || arg >= 32 && arg <= 63 {
			return true
		}
		if arg < 64 || rev > 16777216 {
			return false
		}
		tag := (arg-64)/64*256 + (rev-1)/65536
		return tag >= 1 && tag <= 3839 && (arg-64)%64 < 48
	case 2, 3, 5, 6, 13:
		return arg == 0
	case 12:
		return arg < 43
	case 14:
		return true
	case 15:
		return arg > 0 && arg < 30
	case 4, 7:
		return arg <= 100
	case 8, 9:
		return arg < 43
	case 10:
		return arg/32 < 30 && arg%32 < 30 && arg/32 != arg%32
	}
	return false
}

// A query frame carries encoded text in the revision/argument; never
// preserve the raw numeric token, including in result acknowledgements.
func searchToken(n int64) bool {
	arg := n % 1024
	return n%16384/1024 == 11 && (arg >= 32 || arg == 13 || arg == 14)
}

var cover = regexp.MustCompile("^data:image/webp;base64,[A-Za-z0-9+/]+={0,2}$")

func clean(v any, max int) string {
	r := []rune(strings.Join(strings.Fields(str(v)), " "))
	if len(r) > max {
		r = r[:max]
	}
	return string(r)
}
func sanitize(s object) ([]byte, error) {
	out := object{"schema": 2, "transport": "stream", "queueMode": "loaded"}
	if s["schema"] != float64(2) {
		return nil, errors.New("invalid player schema")
	}
	switch str(s["state"]) {
	case "waiting", "ready", "queue-unavailable", "offline", "multiple-sources", "starting":
		out["state"] = s["state"]
	default:
		return nil, errors.New("invalid player state")
	}
	if s["queueMode"] == "up-next" {
		out["queueMode"] = "up-next"
	}
	switch str(s["playback"]) {
	case "playing", "paused", "buffering":
		out["playback"] = s["playback"]
	default:
		out["playback"] = "unknown"
	}
	for k, limit := range map[string]float64{"rev": 30000000, "position": 86400, "duration": 86400, "volume": 100, "observedAt": 1e14} {
		n, _ := s[k].(float64)
		if n < 0 || n > limit || k == "rev" && float64(int(n)) != n {
			n = 0
		}
		out[k] = n
	}
	track, cap := object{}, object{}
	for _, k := range []string{"title", "artist", "album"} {
		track[k] = clean(obj(s["track"])[k], 130)
	}
	for _, k := range []string{"play", "previous", "next", "seek", "volume", "shuffle", "repeat", "refresh", "sleepTimer", "like", "radio", "catalogSearch", "libraryHome", "libraryLiked", "libraryPlaylists", "libraryAlbums", "lyrics", "upNext", "recent", "switchProvider"} {
		cap[k] = obj(s["cap"])[k] == true
	}
	out["track"] = track
	if serial, ok := s["trackSerial"].(float64); ok && serial >= 1 && serial <= 30000000 && serial == float64(int(serial)) {
		out["trackSerial"] = serial
	}
	if rate, ok := s["playbackRate"].(float64); ok && rate > 0 && rate <= 16 {
		out["playbackRate"] = rate
	}
	switch str(s["clockSource"]) {
	case "player", "bar", "media", "pending":
		out["clockSource"] = s["clockSource"]
	}
	if s["provider"] == "YouTube Music" || s["provider"] == "YouTube" {
		out["provider"] = s["provider"]
	}
	out["cap"] = cap
	if cap["lyrics"] == true {
		out["lyricsOpen"] = s["lyricsOpen"] == true
		if s["lyricsOpen"] == true {
			out["lyricLine"] = clean(s["lyricLine"], 240)
		}
	}
	if cap["like"] == true {
		out["liked"] = s["liked"] == true
	}
	if deadline, ok := s["sleepDeadline"].(float64); ok && cap["sleepTimer"] == true && deadline >= out["observedAt"].(float64) && deadline <= out["observedAt"].(float64)+7200000 && deadline == float64(int64(deadline)) {
		out["sleepDeadline"] = deadline
	}
	out["shuffleOn"] = s["shuffleOn"] == true
	out["partial"] = s["partial"] == true
	out["repeatMode"] = clean(s["repeatMode"], 40)
	rows := []object{}
	artBudget := 24000
	if items, ok := s["rows"].([]any); ok && s["state"] == "ready" {
		for _, v := range items {
			r := obj(v)
			if r == nil {
				return nil, errors.New("invalid queue row")
			}
			row := object{"title": clean(r["title"], 130), "artist": clean(r["artist"], 130)}
			if art := str(r["art"]); len(art) <= 1400 && len(art) <= artBudget && cover.MatchString(art) {
				row["art"] = art
				artBudget -= len(art)
			}
			for _, k := range []string{"current", "play", "move", "remove"} {
				row[k] = r[k] == true
			}
			if r["autoplay"] == true {
				row["autoplay"], row["move"], row["remove"] = true, false, false
			}
			rows = append(rows, row)
			if len(rows) >= 30 {
				break
			}
		}
	}
	out["rows"] = rows
	if total, ok := s["queueTotal"].(float64); ok && total >= float64(len(rows)) && total <= 100000 && total == float64(int(total)) {
		out["queueTotal"] = total
		switch str(s["autoplayState"]) {
		case "off", "loading", "radio", "empty", "queue", "section":
			out["autoplayState"] = s["autoplayState"]
		}
		for _, field := range []string{"queueMatched", "queueModelTotal", "autoplayTotal"} {
			if count, ok := s[field].(float64); ok && count >= 0 && count <= 100000 && count == float64(int(count)) {
				out[field] = count
			}
		}
		switch str(s["queueOrder"]) {
		case "player", "matched", "different", "read-only", "unavailable":
			out["queueOrder"] = s["queueOrder"]
		}
		if out["queueMode"] == "loaded" {
			switch str(s["queueSource"]) {
			case "no-model", "ad", "no-video", "ambiguous", "unmatched":
				out["queueSource"] = s["queueSource"]
			}
		}
		if offset, ok := s["queueOffset"].(float64); ok && offset >= 0 && offset == float64(int(offset)) &&
			offset+float64(len(rows)) <= total && len(rows) > 0 && rows[0]["current"] == true {
			out["queueOffset"] = offset
			if page, ok := s["queuePage"].(float64); ok && page >= 0 && page <= 1023 &&
				page == float64(int(page)) && offset+page*29+float64(len(rows)) <= total {
				out["queuePage"] = page
			}
			switch str(s["queueSource"]) {
			case "entry", "playlist", "selection", "video", "marker":
				out["queueSource"] = s["queueSource"]
			}
		}
	}
	if choices, ok := s["players"].([]any); ok && s["state"] == "multiple-sources" && len(choices) <= 16 {
		names := []string{}
		for _, name := range choices {
			names = append(names, clean(name, 100))
		}
		out["players"] = names
	}
	if transfer := obj(s["searchTransfer"]); transfer != nil {
		tag, _ := transfer["tag"].(float64)
		seq, _ := transfer["seq"].(float64)
		status := str(transfer["status"])
		if tag >= 1 && tag <= 3839 && tag == float64(int(tag)) {
			switch status {
			case "ready", "received", "complete", "cancelled", "error":
				ack := object{"tag": tag, "status": status}
				if client, ok := transfer["client"].(float64); ok && status == "ready" && client >= 0 && client < 32 && client == float64(int(client)) {
					ack["client"] = client
				}
				if status == "received" && seq >= 0 && seq < 48 && seq == float64(int(seq)) {
					ack["seq"] = seq
				}
				out["searchTransfer"] = ack
			}
		}
	}
	if items, ok := s["catalog"].([]any); ok {
		results := []object{}
		for _, item := range items {
			row := obj(item)
			title := clean(row["title"], 130)
			if title == "" {
				results = []object{}
				break
			}
			entry := object{"title": title, "artist": clean(row["artist"], 130)}
			switch str(row["kind"]) {
			case "playlist", "album":
				entry["kind"], entry["open"] = row["kind"], row["open"] == true
			default:
				entry["kind"], entry["add"], entry["play"] = "song", row["add"] == true, row["play"] == true
				if entry["add"] != true && (row["addUnavailable"] == "menu" || row["addUnavailable"] == "queue") {
					entry["addUnavailable"] = row["addUnavailable"]
				}
			}
			results = append(results, entry)
			if len(results) >= 12 {
				break
			}
		}
		out["catalog"] = results
	}
	if cap["recent"] == true {
		if rev, ok := s["recentRev"].(float64); ok && rev >= 1 && rev <= 30000000 && rev == float64(int(rev)) {
			out["recentRev"] = rev
			if items, ok := s["recentTracks"].([]any); ok {
				rows := []object{}
				for _, item := range items {
					row := obj(item)
					title := clean(row["title"], 130)
					if title == "" {
						rows = []object{}
						break
					}
					rows = append(rows, object{"title": title, "artist": clean(row["artist"], 130)})
					if len(rows) >= 12 {
						break
					}
				}
				out["recentTracks"] = rows
			}
		}
	}
	out["notice"] = clean(s["notice"], 150)
	out["canWake"] = s["canWake"] == true
	art := str(s["art"])
	if len(art) <= 16100 && cover.MatchString(art) {
		out["art"] = art
	}
	ack := obj(s["ack"])
	token, _ := ack["token"].(float64)
	if float64(int64(token)) == token && validToken(int64(token)) && !searchToken(int64(token)) {
		status := "error"
		if ack["status"] == "ok" {
			status = "ok"
		}
		result := object{"token": int64(token), "status": status, "detail": clean(ack["detail"], 150)}
		if sent, ok := ack["sent"].(int64); ok && sent > 0 {
			result["sent"] = sent
		}
		out["ack"] = result
	}
	// PhoneBox limits each push to 64 KiB. Prefer controls and track metadata
	// over images when a long multilingual queue approaches the limit.
	data, err := json.Marshal(out)
	if len(data) > 64*1024 {
		for _, row := range rows {
			delete(row, "art")
		}
		data, err = json.Marshal(out)
		if len(data) > 64*1024 {
			delete(out, "art")
			return json.Marshal(out)
		}
	}
	return data, err
}

// Both the sender and host start in the private application directory. Relative
// names avoid the short sockaddr_un path limit on macOS and Windows.
const endpointFile = "live-endpoint"

var endpointPattern = regexp.MustCompile("^deck-[0-9a-f]{32}$")

func sendCommand(arg string) error {
	n, e := strconv.ParseInt(arg, 10, 64)
	if e != nil || !validToken(n) || strconv.FormatInt(n, 10) != arg {
		return errors.New("invalid command")
	}
	return sendLive(n)
}

// Zero is reserved for a local installer notification. It cannot be sent by
// the numeric PhoneBox shortcut, and can never trigger a cold launch.
func sendLive(n int64) (err error) {
	start := time.Now()
	sent := start.UnixMilli()
	if n != 0 {
		defer func() {
			entry := tracedCommand("command.sent", n, sent)
			entry.Reason = failureReason(err)
			entry.Duration = time.Since(start).Milliseconds()
			logs.write(entry)
		}()
	}
	address, e := os.ReadFile(endpointFile)
	if e != nil || !endpointPattern.Match(address) {
		if !isWake(n) {
			return errors.New("bridge offline")
		}
		return coldStartAt(n, launchMusic, sent)
	}
	conn, e := net.DialTimeout("unix", string(address), 300*time.Millisecond)
	if e != nil {
		if !isWake(n) {
			return e
		}
		return coldStartAt(n, launchMusic, sent)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(time.Second))
	e = binary.Write(conn, binary.LittleEndian, [2]int64{n, sent})
	if e != nil {
		return e
	}
	var ok [1]byte
	if _, e = io.ReadFull(conn, ok[:]); e != nil || ok[0] != 1 {
		return errors.New("command unavailable")
	}
	return nil
}

type channel struct {
	installed      installation
	out            io.Writer
	mu             sync.Mutex
	active         atomic.Bool
	wake           atomic.Bool
	wakeConfigured bool
	profile        string
	playerPort     int
}

func (c *channel) installedUpdate() bool {
	previous := c.installed
	next, err := load(".")
	if err != nil || previous.Executable == "" || previous.Executable == next.Executable ||
		previous.Folder != next.Folder || previous.Origin != next.Origin ||
		filepath.Dir(previous.Executable) != filepath.Dir(next.Executable) {
		return false
	}
	data, err := os.ReadFile(filepath.Join(next.Folder, "manifest.json"))
	var manifest struct{ Name, Version string }
	if err != nil || json.Unmarshal(data, &manifest) != nil || manifest.Name != "PhoneBox Music Deck" ||
		manifest.Version == "" || len(manifest.Version) > 24 {
		return false
	}
	if c.write(object{"event": "installed", "version": manifest.Version}) != nil {
		return false
	}
	c.installed = next
	return true
}

func (c *channel) write(msg object) error {
	b, e := json.Marshal(msg)
	if e != nil {
		return e
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if e = binary.Write(c.out, binary.LittleEndian, uint32(len(b))); e != nil {
		return e
	}
	_, e = c.out.Write(b)
	return e
}
var errProfileConflict = errors.New("Another Chrome profile is already connected. Disable Music Deck in that profile and retry.")

const ownerLock = "live-owner.lock"

func claimNativeOwner() (func(), error) {
	if info, err := os.Lstat(ownerLock); err == nil && !info.Mode().IsRegular() {
		return nil, errors.New("invalid native owner lock")
	}
	file, err := os.OpenFile(ownerLock, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := lockNativeOwner(file); err != nil {
		file.Close()
		return nil, err
	}
	// A pre-lock release might still be running during an upgrade. Never
	// overwrite a proven live endpoint even if it doesn't hold this lease.
	if address, err := os.ReadFile(endpointFile); err == nil && endpointPattern.Match(address) {
		if conn, err := net.DialTimeout("unix", string(address), 300*time.Millisecond); err == nil {
			conn.Close()
			file.Close()
			return nil, errProfileConflict
		}
	}
	var once sync.Once
	return func() { once.Do(func() { file.Close() }) }, nil
}

func (c *channel) listen() (func(), error) {
	release, err := claimNativeOwner()
	if err != nil {
		return nil, err
	}
	keep := false
	defer func() {
		if !keep {
			release()
		}
	}()
	var nonce [16]byte
	if _, e := rand.Read(nonce[:]); e != nil {
		return nil, e
	}
	name := fmt.Sprintf("deck-%x", nonce)
	ln, e := net.Listen("unix", name)
	if e != nil {
		return nil, e
	}
	if e = atomicFile(endpointFile, []byte(name), 0600); e != nil {
		ln.Close()
		return nil, e
	}
	go func() {
		for {
			conn, e := ln.Accept()
			if e != nil {
				return
			}
			conn.SetDeadline(time.Now().Add(time.Second))
			var pair [2]int64
			if binary.Read(conn, binary.LittleEndian, &pair) == nil {
				age := time.Now().UnixMilli() - pair[1]
				if age >= -50 && age < 7000 {
					n := pair[0]
					if n == 0 && c.installedUpdate() {
						conn.Write([]byte{1})
					} else if validToken(n) && ((isWake(n) && c.wake.Load()) || (!isWake(n) && c.active.Load())) &&
						c.write(object{"event": "command", "token": n, "sent": pair[1]}) == nil {
						conn.Write([]byte{1})
					}
				}
			}
			conn.Close()
		}
	}()
	keep = true
	return func() {
		ln.Close()
		// Keep ownership until the old snapshot is retired; the next
		// profile cannot publish and then be overwritten by our standby.
		if addr, _ := os.ReadFile(endpointFile); string(addr) == name {
			os.Remove(endpointFile)
			c.standby()
		}
		release()
	}, nil
}

// Chrome can exit with the PWA, so the worker may never see tabs.onRemoved.
// Only the host that still owns the endpoint should retire its last player.
func (c *channel) standby() {
	if c.playerPort == 0 {
		return
	}
	payload, err := sanitize(object{
		"schema": float64(2), "state": "offline", "canWake": c.wake.Load(),
		"observedAt": float64(time.Now().UnixMilli()),
	})
	if err == nil {
		_, _, _ = (agent{c.playerPort}).request("POST", pushPath+"?ttl=35", payload, "")
	}
}

type message struct {
	Op             string
	Port           int
	RepairVersion  string
	CommandSent    int64
	CommandToken   int64
	Active, Stream bool
	Wake           bool
	Profile        string
	State          object
}

func (c *channel) handle(m message, installedPort int) error {
	if m.Op == "setup" {
		return c.write(object{"ok": true, "port": installedPort, "installed": true})
	}
	a := agent{m.Port}
	if m.Op == "clear" {
		c.playerPort = 0
		c.wakeConfigured = false
		c.active.Store(false)
		c.wake.Store(false)
		if e := setWake(false, ""); e != nil {
			return e
		}
		_, _, e := a.request("DELETE", pushPath, nil, "")
		return e
	}
	if m.Op != "exchange" && m.Op != "publish" || m.Port < 1024 || m.Port > 65535 {
		return errors.New("invalid bridge message")
	}
	if m.Op == "exchange" && !m.Active {
		c.active.Store(false)
	}
	if m.State != nil {
		if ack := obj(m.State["ack"]); m.Op == "publish" && ack != nil && (m.CommandToken == 0 || ack["token"] == float64(m.CommandToken)) {
			ack["sent"] = m.CommandSent
		}
		payload, e := sanitize(m.State)
		if e != nil {
			return e
		}
		ttl := "35"
		if m.State["playback"] == "playing" || m.State["playback"] == "buffering" {
			// The worker refreshes these every two seconds. Also bound the
			// cached state when the OS terminates the host without cleanup.
			ttl = "7"
		}
		if _, _, e = a.request("POST", pushPath+"?ttl="+ttl, payload, ""); e != nil {
			return e
		}
		c.playerPort = m.Port
		if m.State["state"] == "offline" {
			c.playerPort = 0
		}
	}
	if m.Op == "exchange" {
		if m.Active && !c.active.Load() {
			os.Remove(launchGuard)
		}
		if !c.wakeConfigured || m.Wake != c.wake.Load() || c.profile != m.Profile {
			if e := setWake(m.Wake, m.Profile); e != nil {
				return e
			}
			c.wakeConfigured = true
			c.profile = m.Profile
		}
		c.wake.Store(m.Wake && m.Stream)
		c.active.Store(m.Active && m.Stream)
	}
	return nil
}
func host(cfg installation, origin string, in io.Reader, out io.Writer) error {
	if origin != cfg.Origin || !strings.HasPrefix(origin, "chrome-extension://") {
		return errors.New("unexpected Chrome extension")
	}
	c := channel{out: out, installed: cfg}
	closeListener, e := c.listen()
	if errors.Is(e, errProfileConflict) {
		// Read one framed request, then return a clear, redacted diagnostic.
		// This profile must not touch endpoint, Agent settings or player state.
		var size uint32
		if err := binary.Read(in, binary.LittleEndian, &size); err != nil {
			return err
		}
		if size == 0 || size > 100000 {
			return errors.New("invalid native frame")
		}
		if _, err := io.CopyN(io.Discard, in, int64(size)); err != nil {
			return err
		}
		logs.write(logEntry{Event: "bridge.profile_conflict", Reason: "profile_conflict"})
		return c.write(object{"ok": false, "error": errProfileConflict.Error()})
	}
	if e != nil {
		return e
	}
	defer closeListener()
	lastState := ""
	for {
		var size uint32
		if e = binary.Read(in, binary.LittleEndian, &size); e == io.EOF {
			return nil
		} else if e != nil || size == 0 || size > 100000 {
			return errors.New("invalid native frame")
		}
		raw := make([]byte, size)
		if _, e = io.ReadFull(in, raw); e != nil {
			return e
		}
		var m message
		result := object{"ok": true, "stream": true, "desktopVersion": desktopVersion}
		if json.Unmarshal(raw, &m) != nil {
			result = object{"ok": false, "error": "Invalid message."}
			logs.write(logEntry{Event: "bridge.invalid_message"})
		} else if m.Op == "diagnostics" {
			entries, err := logs.read()
			if err != nil {
				result = object{"ok": false, "error": "Desktop logs unavailable."}
			} else {
				result = object{"ok": true, "entries": entries}
			}
		} else if m.Op == "checkSetup" || m.Op == "repairSetup" {
			// A failed settings check must not deactivate the command stream.
			result = checkSetup(cfg, m)
			entry := logEntry{Event: "bridge." + m.Op}
			if result["missing"] != nil {
				entry.Reason = "missing_entries"
			} else if msg := str(result["error"]); msg != "" {
				entry.Reason = reasonFor(msg)
			}
			logs.write(entry)
		} else if m.Op == "launch" && c.wake.Load() {
			c.active.Store(false)
			start := time.Now()
			launched, err := startPlayer(launchMusic)
			entry := tracedCommand("player.launch", m.CommandToken, m.CommandSent)
			entry.Reason = failureReason(err)
			entry.Duration = time.Since(start).Milliseconds()
			logs.write(entry)
			result["launched"] = launched && err == nil
			if err != nil {
				result["ok"] = false
				result["error"] = "Check your Chrome installation and Music Deck profile."
			}
		} else if err := c.handle(m, cfg.Port); err != nil {
			c.active.Store(false)
			entry := tracedCommand("bridge.request", m.CommandToken, m.CommandSent)
			entry.Reason = failureReason(err)
			logs.write(entry)
			result = object{"ok": false, "error": err.Error()}
		} else if m.Op == "setup" {
			continue
		} else if m.Op == "exchange" && c.wake.Load() {
			if wake := consumeLaunch(); wake != nil {
				result["resume"] = wake
			}
		}
		if (m.Op == "exchange" || m.Op == "publish") && m.State != nil && result["ok"] == true {
			// These values have passed sanitize. Exclude track metadata and
			// repeated heartbeats, including repeated command acknowledgments.
			if state := str(m.State["state"]); state != lastState {
				lastState = state
				logs.write(logEntry{Event: "player." + state})
			}
			if m.Op == "publish" {
				ack := obj(m.State["ack"])
				if token, ok := ack["token"].(float64); ok && validToken(int64(token)) && (m.CommandToken == 0 || token == float64(m.CommandToken)) {
					entry := tracedCommand("command.result", int64(token), m.CommandSent)
					if ack["status"] != "ok" {
						entry.Reason = reasonFor(str(ack["detail"]))
					}
					logs.write(entry)
				} else if validToken(m.CommandToken) {
					entry := tracedCommand("command.result", m.CommandToken, m.CommandSent)
					entry.Reason = "no_reply"
					logs.write(entry)
				}
			}
		}
		if e = c.write(result); e != nil {
			return e
		}
	}
}

func enter(root string) error {
	info, e := os.Lstat(filepath.Clean(root))
	if e != nil || !info.IsDir() {
		return errors.New("install Music Deck first")
	}
	return os.Chdir(root)
}
