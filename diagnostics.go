package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

const logName = "music-deck.jsonl"
const previousLog = "music-deck.previous.jsonl"
const logLimit = 256 << 10

// Never serialize arbitrary native messages, errors, paths or player data.
// Event names come from the application and reasons from fixed categories.
type logEntry struct {
	Time     string `json:"time"`
	Version  string `json:"version"`
	Platform string `json:"platform"`
	Process  int    `json:"pid"`
	Event    string `json:"event"`
	Reason   string `json:"reason,omitempty"`
	Command  string `json:"command,omitempty"`
	Revision int64  `json:"revision,omitempty"`
	TraceID  string `json:"traceId,omitempty"`
	HTTP     int    `json:"http,omitempty"`
	Duration int64  `json:"durationMs,omitempty"`
}

type journal struct {
	mu  sync.Mutex
	dir string
}

// Set once in main. Library tests never write to the user's installation.
var logs journal

func (j *journal) prepare() error {
	if j.dir == "" {
		return errors.New("log folder unavailable")
	}
	if err := os.MkdirAll(j.dir, 0700); err != nil {
		return err
	}
	info, err := os.Lstat(j.dir)
	if err != nil || !info.IsDir() {
		return errors.New("invalid log folder")
	}
	return nil
}

func (j *journal) write(entry logEntry) {
	if j.dir == "" {
		return
	}
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.prepare() != nil {
		return
	}
	entry.Time = time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
	entry.Version = desktopVersion
	entry.Platform = runtime.GOOS + "/" + runtime.GOARCH
	entry.Process = os.Getpid()
	data, err := json.Marshal(entry)
	if err != nil {
		return
	}
	path := filepath.Join(j.dir, logName)
	if info, err := os.Lstat(path); err == nil {
		if !info.Mode().IsRegular() {
			return
		}
		if info.Size()+int64(len(data))+1 > logLimit {
			if os.Rename(path, filepath.Join(j.dir, previousLog)) != nil {
				return
			}
		}
	}
	// Short-lived command senders share the file with the long-lived host.
	// Append each complete line with a single write. Never touch native stdout.
	file, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return
	}
	defer file.Close()
	file.Write(append(data, '\n'))
}

// Return only complete records from the two fixed files. One native response
// stays well below Chrome's 1 MiB limit, even during a rotation.
func (j *journal) read() ([]logEntry, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	if err := j.prepare(); err != nil {
		return nil, err
	}
	var records []logEntry
	for _, name := range []string{previousLog, logName} {
		path := filepath.Join(j.dir, name)
		info, err := os.Lstat(path)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil || !info.Mode().IsRegular() {
			return nil, errors.New("invalid log file")
		}
		f, err := os.Open(path)
		if err != nil {
			return nil, err
		}
		scanner := bufio.NewScanner(io.LimitReader(f, logLimit))
		for scanner.Scan() {
			var entry logEntry
			if json.Unmarshal(scanner.Bytes(), &entry) != nil || entry.Event == "" || entry.Time == "" {
				continue
			}
			// Ignore modified files with additional fields or noncanonical data.
			raw, _ := json.Marshal(entry)
			if bytes.Equal(raw, scanner.Bytes()) {
				records = append(records, entry)
			}
		}
		f.Close()
		if err := scanner.Err(); err != nil {
			return nil, err
		}
	}
	return records, nil
}

func failureReason(err error) string {
	if err == nil {
		return ""
	}
	if errors.Is(err, os.ErrPermission) {
		return "permission_denied"
	}
	if errors.Is(err, os.ErrNotExist) {
		return "file_missing"
	}
	if errors.Is(err, errReadback) {
		return "settings_readback_failed"
	}
	if os.IsTimeout(err) {
		return "timeout"
	}
	return reasonFor(err.Error())
}

func reasonFor(message string) string {
	message = strings.ToLower(message)
	for _, pair := range [][2]string{
		{"settings changed", "settings_conflict"}, {"versioned settings", "unsupported_settings"},
		{"unrelated", "id_conflict"}, {"duplicate", "duplicate_id"}, {"different command", "shortcut_modified"},
		{"differs", "page_modified"}, {"enable the music deck page", "page_disabled"},
		{"numeric range", "shortcut_range"}, {"start phonebox", "agent_unreachable"},
		{"invalid phonebox port", "invalid_port"}, {"unexpected response", "invalid_response"},
		{"registration", "registration_conflict"}, {"unexpected chrome", "origin_rejected"},
		{"invalid native frame", "invalid_frame"}, {"invalid bridge", "invalid_message"},
		{"invalid command", "invalid_command"}, {"bridge offline", "bridge_offline"},
		{"command unavailable", "command_rejected"}, {"background start is off", "launch_disabled"},
		{"profile", "profile_unavailable"}, {"no reply", "refresh_timeout"}, {"open one", "player_required"},
		{"interrupted", "play_interrupted"}, {"aborterror", "play_interrupted"}, {"notallowed", "autoplay_blocked"},
		{"user gesture", "autoplay_blocked"}, {"user didn't interact", "autoplay_blocked"}, {"not allowed", "autoplay_blocked"},
		{"not supported", "unsupported_media"}, {"no supported source", "unsupported_media"}, {"sign in", "signed_out"},
		{"no track change", "track_unchanged"}, {"waiting for the player", "player_loading"},
		{"control unavailable", "control_missing"}, {"controlled on the computer", "desktop_interaction"},
		{"unable to start youtube music", "launch_failed"}, {"chrome installation", "launch_failed"},
		{"cannot be selected", "queue_action_unavailable"}, {"cannot be removed", "queue_action_unavailable"},
		{"cannot be reordered", "queue_action_unavailable"}, {"identical player ids", "duplicate_tracks"},
		{"did not accept remote drag", "reorder_failed"},
		{"choose which player", "multiple_players"}, {"start a track", "no_track"},
		{"player changed", "stale_command"}, {"queue", "queue_changed"}, {"did not confirm", "unconfirmed"},
		{"not confirmed", "unconfirmed"}, {"not start", "playback_not_started"}, {"could not resume", "autoplay_blocked"},
		{"unavailable", "unavailable"}, {"chrome", "chrome_unavailable"}, {"closed", "player_closed"},
		{"connection refused", "connection_refused"}, {"broken pipe", "broken_pipe"}, {"http ", "http_error"},
	} {
		if strings.Contains(message, pair[0]) {
			return pair[1]
		}
	}
	return "failed"
}

func commandEntry(event string, token int64) logEntry {
	entry := logEntry{Event: event}
	if validToken(token) {
		if searchToken(token) {
			entry.Command = "catalog_search"
			return entry
		}
		names := [...]string{"", "playback", "previous", "next", "seek", "shuffle", "repeat", "volume", "select", "remove", "move", "refresh", "player", "resume", "page", "play_next"}
		entry.Command = names[token%16384/1024]
		if entry.Command == "playback" {
			entry.Command = "pause"
			if token%1024 == 1 {
				entry.Command = "play"
			}
		}
		entry.Revision = token / 16384
	}
	return entry
}

func tracedCommand(event string, token, sent int64) logEntry {
	entry := commandEntry(event, token)
	if entry.Revision > 0 && sent > 0 {
		entry.TraceID = fmt.Sprintf("%d-%d", entry.Revision, sent)
	}
	return entry
}

func recordResult(event string, start time.Time, err error) {
	logs.write(logEntry{Event: event, Reason: failureReason(err), Duration: time.Since(start).Milliseconds()})
}

func logProcess(args []string) func(error) {
	start := time.Now()
	event := "install"
	if len(args) > 0 && strings.HasPrefix(args[0], "chrome-extension://") {
		event = "bridge"
	} else if len(args) > 0 && args[0] == "--command" {
		return func(err error) {
			// Valid attempts are recorded by sendLive with the same timestamp
			// that travels over the socket, including failed deliveries.
			if err != nil && (len(args) != 2 || err.Error() == "invalid command" || err.Error() == "install Music Deck first") {
				recordResult("command.invalid", start, err)
			}
		}
	} else {
		for _, arg := range args {
			switch arg {
			case "--verify":
				event = "verify"
			case "--uninstall":
				event = "uninstall"
			case "--logs":
				event = "logs"
			}
		}
	}
	logs.write(logEntry{Event: event + ".start"})
	return func(err error) { recordResult(event+".end", start, err) }
}
