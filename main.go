package main

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

func run(args []string) (string, error) {
	p, e := locations()
	if e != nil {
		return "", e
	}
	if len(args) == 1 && args[0] == "--logs" {
		if err := logs.prepare(); err != nil {
			return "", err
		}
		reveal(logs.dir)
		return "", nil
	}
	if len(args) > 0 && strings.HasPrefix(args[0], "chrome-extension://") {
		cfg, e := load(p.root)
		if e != nil {
			return "", e
		}
		if e = enter(p.root); e != nil {
			return "", e
		}
		return "", host(cfg, args[0], os.Stdin, os.Stdout)
	}
	if len(args) > 0 && args[0] == "--command" {
		if len(args) != 2 {
			return "", errors.New("expected one command")
		}
		if e = enter(p.root); e != nil {
			return "", e
		}
		return "", sendCommand(args[1])
	}
	flags := flag.NewFlagSet("Music Deck", flag.ContinueOnError)
	port := flags.Int("port", 0, "PhoneBox desktop port")
	verify := flags.Bool("verify", false, "send a refresh only")
	remove := flags.Bool("uninstall", false, "remove Music Deck")
	quiet := flags.Bool("quiet", false, "skip dialogs")
	if e = flags.Parse(args); e != nil || flags.NArg() != 0 || *verify && *remove {
		return "", errors.New("invalid setup arguments")
	}
	if *port == 0 {
		*port = 8765
		if old, e := load(p.root); e == nil {
			*port = old.Port
		}
	}
	a := agent{*port}
	if *verify {
		return "Refresh acknowledged.", a.verify()
	}
	if !*quiet && !*remove {
		return "", wizard(p, *port)
	}
	self, e := os.Executable()
	if e != nil {
		return "", e
	}
	if e = os.MkdirAll(p.root, 0700); e != nil {
		return "", e
	}
	if e = enter(p.root); e != nil {
		return "", e
	}
	if e = os.Chmod(p.root, 0700); e != nil {
		return "", e
	}
	previous, priorErr := load(p.root)
	cfg, e := install(a, p, registry{p.manifest}, self, *remove)
	if e != nil {
		return "", e
	}
	if *remove {
		return "Music Deck removed. Remove the extension in Chrome as well.", nil
	}
	if cfg.Origin == storeOrigin() {
		return "Music Deck is installed. Approve the extension in your YouTube Music profile at https://chromewebstore.google.com/detail/" + storeID, nil
	}
	if priorErr == nil {
		if previous.Executable != cfg.Executable && sendLive(0) == nil {
			return "Music Deck updated. The connected Chrome extension will reload after any pending commands finish.", nil
		}
		return "Music Deck is installed. Open the Music Deck extension in Chrome and select Reload Music Deck to reconnect. You can also use Reload at chrome://extensions.\n\nExtension folder\n" + cfg.Folder, nil
	}
	return "Music Deck is installed in PhoneBox.\n\nIn your YouTube Music Chrome profile, open chrome://extensions. Enable Developer mode, select Load unpacked and choose the extension folder shown in the file manager. If already installed, select Reload instead.\n\n" + cfg.Folder + "\n\nSelect Music Deck on your phone. Approving the extension enables local sharing and playback controls. You can disable them in the extension popup.", nil
}
func main() {
	args := os.Args[1:]
	if p, err := locations(); err == nil {
		logs.dir = filepath.Join(p.root, "Logs")
	}
	finish := logProcess(args)
	silent := len(args) > 0 && (strings.HasPrefix(args[0], "chrome-extension://") || args[0] == "--command")
	for _, arg := range args {
		if arg == "--quiet" {
			silent = true
		}
	}
	text, e := run(args)
	finish(e)
	if e != nil {
		text = e.Error()
	}
	if !silent && text != "" {
		notify(text)
	} else if text != "" && len(args) > 0 && !strings.HasPrefix(args[0], "chrome-extension://") && args[0] != "--command" {
		fmt.Fprintln(os.Stderr, text)
	}
	if e != nil {
		os.Exit(1)
	}
}
