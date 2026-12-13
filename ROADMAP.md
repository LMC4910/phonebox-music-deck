# Music Deck roadmap

**Next up is easier installation.** The goal is to download one installer, approve the Chrome extension and open Music Deck on a paired phone. If setup fails, the installer should identify the problem and offer a repair.

[Music Deck v1.0.0](https://github.com/LMC4910/phonebox-music-deck/releases/tag/v1.0.0) shipped with YouTube Music controls, queue management and desktop bundles for Windows, macOS and Linux. See the [user guide](docs/guide.md) for current behavior. The versions below are proposed targets. Scope and order may change as we test with real players and devices.

## Release targets

| Target | Focus | What changes for listeners | Progress |
| --- | --- | --- | --- |
| [v1.1.0](https://github.com/LMC4910/phonebox-music-deck/milestone/1) | Installation and onboarding | Get connected with a guided installer and repair common setup problems. | [Setup checklist](https://github.com/LMC4910/phonebox-music-deck/issues/1) |
| [v1.2.0](https://github.com/LMC4910/phonebox-music-deck/milestone/2) | Playback reliability | Pick up where playback stopped after sleep, a restart or a lost connection. | [Recovery checklist](https://github.com/LMC4910/phonebox-music-deck/issues/2) |
| [v1.3.0](https://github.com/LMC4910/phonebox-music-deck/milestone/3) | Music discovery | Find songs and browse the library from the phone. | [Player checklist](https://github.com/LMC4910/phonebox-music-deck/issues/3) |
| [v1.4.0](https://github.com/LMC4910/phonebox-music-deck/milestone/4) | Personalization | Choose the layout, appearance and controls for each screen. | [Design checklist](https://github.com/LMC4910/phonebox-music-deck/issues/4) |
| [v2.0.0](https://github.com/LMC4910/phonebox-music-deck/milestone/5) | Multiple music providers | Switch between supported players from the same deck. | [Provider checklist](https://github.com/LMC4910/phonebox-music-deck/issues/5) |

## Priorities

- **P0** — Simplify installation, detect updates, diagnose connection failures and recover playback automatically.
- **P1** — Add catalog search and library browsing, improve security checks and make releases easier to verify.
- **P2** — Evaluate additional music providers once the YouTube Music experience is reliable.

## What each release aims to deliver

### v1.1.0 · Installation and onboarding

- Publish the extension on the Chrome Web Store. Guide users through approval in the right Chrome profile.
- Detect the OS, processor, PhoneBox, Chrome and the optional YouTube Music web app in a graphical installer.
- Check the connection from Chrome to the bridge and PhoneBox. Offer one-click repair without duplicating pages or shortcuts.
- Sign Windows builds, sign and notarize macOS builds, and detect updates automatically.

### v1.2.0 · Playback reliability

- Restore the previous session, queue and track position where YouTube Music allows it. Improve background launch and autoplay recovery.
- Reconnect after sleep, browser restarts and network interruptions. Detect conflicting profiles and keep commands attached to the selected player.
- Show connection diagnostics, retry recoverable failures and explain when a change to YouTube Music prevents safe control of the queue.

### v1.3.0 · Music discovery and playback controls

- Search the catalog, browse playlists, albums and liked songs, and like or unlike tracks.
- Browse beyond the current 30-entry page without losing the current-track marker.
- Replay recent tracks, start radio from the current song, set a sleep timer and show synchronized lyrics where available.

### v1.4.0 · Personalization

- Offer compact, standard and full-screen players, a landscape dashboard and an optional always-on artwork view.
- Let listeners choose visible controls, swipe between tracks and use accessible accent colors drawn from the album cover.

### v2.0.0 · Multiple music providers

Use a shared player interface with a separate adapter for each provider. Keep YouTube Music working as the first adapter and show only controls the selected player supports. Candidates include Spotify, Apple Music Web, YouTube, SoundCloud and local desktop players. Support depends on what each provider makes available.

## Engineering and release quality

The [CI workflow](https://github.com/LMC4910/phonebox-music-deck/actions/workflows/ci.yml) already tests the desktop bundles and generates release notes for tagged builds. The [engineering checklist](https://github.com/LMC4910/phonebox-music-deck/issues/6) tracks improvements across releases.

- Automate dependency updates and security scanning. Require passing CI checks before merges.
- Add visual regression tests and expand clean installation and upgrade testing across desktop platforms.
- Keep a changelog, offer separate stable and beta channels, and provide local crash diagnostics that omit credentials and private listening data.
- Add issue templates and keep this roadmap current as work ships.

## Get involved

Use the checklist links above to follow progress or share a reproducible example. For a new suggestion, [open an issue](https://github.com/LMC4910/phonebox-music-deck/issues/new) describing what you want to do from your phone. See [Contributing](CONTRIBUTING.md) for local setup and test commands.
