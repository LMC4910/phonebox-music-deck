package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"
)

func TestCheckDeck(t *testing.T) {
	for _, missing := range []string{"page", "shortcut", "page and shortcut"} {
		t.Run(missing, func(t *testing.T) {
			state := object{"pages": []any{object{"id": "music"}}, "shortcuts": []any{object{"id": "other"}}, "large": json.Number("9007199254740993")}
			if err := merge(state, "installed", "", false); err != nil {
				t.Fatal(err)
			}
			if missing != "shortcut" {
				state["pages"] = state["pages"].([]any)[:1]
			} else {
				obj(state["pages"].([]any)[1])["title"] = "My player"
			}
			if missing != "page" {
				state["shortcuts"] = state["shortcuts"].([]any)[:1]
			} else {
				obj(state["shortcuts"].([]any)[1])["label"] = "My shortcut"
			}
			version, writes := 4, 0
			conflict := false
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodGet && r.URL.Path == "/api/info" {
					w.Write([]byte(`{"version":"0.13.0"}`))
					return
				}
				if r.URL.Path != "/api/settings" {
					t.Errorf("unexpected request %s", r.URL)
				}
				switch r.Method {
				case "GET":
					w.Header().Set("X-Config-Version", strconv.Itoa(version))
					json.NewEncoder(w).Encode(state)
				case "PUT":
					writes++
					if r.Header.Get("X-Config-Version") != strconv.Itoa(version) {
						t.Error("missing version guard")
					}
					if conflict {
						w.WriteHeader(409)
						return
					}
					decoder := json.NewDecoder(r.Body)
					decoder.UseNumber()
					if err := decoder.Decode(&state); err != nil {
						t.Error(err)
					}
					version++
				default:
					t.Errorf("unexpected method %s", r.Method)
				}
			}))
			defer server.Close()
			u, _ := url.Parse(server.URL)
			port, _ := strconv.Atoi(u.Port())
			a := agent{port}
			check := a.checkDeck("installed", false, "")
			if check["missing"] != missing || check["repairVersion"] != "4" || writes != 0 {
				t.Fatalf("check changed settings or misdiagnosed the problem: %v", check)
			}
			if a.checkDeck("installed", true, "3")["error"] == nil || writes != 0 {
				t.Fatal("stale repair was accepted")
			}
			conflict = true
			if a.checkDeck("installed", true, "4")["error"] == nil || writes != 1 {
				t.Fatal("concurrent edit was ignored or retried")
			}
			conflict = false
			if result := a.checkDeck("installed", true, "4"); result["ok"] != true {
				t.Fatal(result)
			}
			if a.checkDeck("installed", false, "")["ok"] != true || a.checkDeck("installed", true, "5")["ok"] != true || writes != 2 {
				t.Fatal("healthy setup was rewritten")
			}
			pages, shortcuts := state["pages"].([]any), state["shortcuts"].([]any)
			if len(pages) != 2 || len(shortcuts) != 2 || obj(pages[0])["id"] != "music" || obj(shortcuts[0])["id"] != "other" || state["large"] != json.Number("9007199254740993") {
				t.Fatal("unrelated settings changed")
			}
			if missing == "shortcut" && obj(pages[1])["title"] != "My player" || missing == "page" && obj(shortcuts[1])["label"] != "My shortcut" {
				t.Fatal("custom labels changed")
			}
			for _, mutate := range []func(){
				func() { obj(obj(shortcuts[1])["value"])["max"] = 100 },
				func() { obj(obj(shortcuts[1])["value"])["max"] = 500000000000; obj(shortcuts[1])["cmd"] = "foreign" },
				func() { obj(shortcuts[1])["cmd"] = "installed"; obj(pages[1])["enabled"] = false },
				func() { obj(pages[1])["enabled"] = true; options(obj(pages[1]))["html"] = "edited" },
				func() { state["pages"] = append(pages, object{"id": "MusicDeck"}) },
			} {
				mutate()
				if a.checkDeck("installed", true, "5")["error"] == nil || writes != 2 {
					t.Fatal("unsafe configuration accepted")
				}
			}
		})
	}
}
