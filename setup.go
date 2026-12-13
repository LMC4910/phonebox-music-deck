package main

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
)

// Use the installed executable, never a path or command supplied by Chrome.
// A worker can briefly remain connected to the old host during an upgrade.
func checkSetup(cfg installation, m message) object {
	current, err := load(".")
	self, selfErr := os.Executable()
	running, runErr := os.Stat(self)
	installed, installErr := os.Stat(cfg.Executable)
	if err != nil || current != cfg || selfErr != nil || runErr != nil || installErr != nil || !os.SameFile(running, installed) {
		return object{"error": "Reload Music Deck to connect to the installed bridge. If this persists, run Install again."}
	}
	return (agent{m.Port}).checkDeck(cfg.Executable, m.Op == "repairSetup", m.RepairVersion)
}

func (a agent) checkDeck(exe string, repair bool, expectedVersion string) object {
	settings, version, err := a.settings()
	if err != nil {
		return object{"error": fmt.Sprintf("Check PhoneBox on port %d. %s", a.port, err)}
	}
	if repair && version != expectedVersion {
		return object{"error": "PhoneBox settings changed. Check setup again before restoring."}
	}
	page, _, pageErr := find(settings, "pages", pageID)
	shortcut, _, shortcutErr := find(settings, "shortcuts", shortcutID)
	if pageErr != nil || shortcutErr != nil {
		return object{"error": "Duplicate Music Deck IDs. Review the pages and shortcuts in PhoneBox Settings."}
	}
	if page != nil && str(options(page)["html"]) != strings.TrimSpace(widget)+"\n"+marker {
		return object{"error": "The Music Deck page differs from the installed version. Review it in PhoneBox before running Install."}
	}
	if page["enabled"] == false {
		return object{"error": "Enable the Music Deck page in PhoneBox Settings."}
	}
	if shortcut != nil && (shortcut["cmd"] != exe || shortcut["args"] != "--command {value}") {
		return object{"error": "The Music Deck shortcut has a different command. Review it in PhoneBox before running Install."}
	}
	if shortcut != nil {
		value := obj(shortcut["value"])
		if shortcut["enabled"] == false || value["min"] != json.Number("1") || value["max"] != json.Number("500000000000") || value["step"] != json.Number("1") {
			return object{"error": "Check the Music Deck shortcut and its numeric range in PhoneBox Settings."}
		}
	}
	if page != nil && shortcut != nil {
		return object{"ok": true}
	}
	if !repair {
		missing := "page and shortcut"
		if page != nil {
			missing = "shortcut"
		} else if shortcut != nil {
			missing = "page"
		}
		return object{"missing": missing, "repairVersion": version}
	}

	// Generate defaults separately. Never normalize a user's existing entries.
	defaults := object{"pages": []any{}, "shortcuts": []any{}}
	if err := merge(defaults, exe, "", false); err != nil {
		return object{"error": err.Error()}
	}
	before, err := json.Marshal(settings)
	if err != nil {
		return object{"error": "Could not read PhoneBox settings."}
	}
	if page == nil {
		settings["pages"] = append(settings["pages"].([]any), defaults["pages"].([]any)[0])
	}
	if shortcut == nil {
		settings["shortcuts"] = append(settings["shortcuts"].([]any), defaults["shortcuts"].([]any)[0])
	}
	if err := saveSettings(a, settings, version, before, false); err != nil {
		return object{"error": err.Error()}
	}
	return object{"ok": true}
}
