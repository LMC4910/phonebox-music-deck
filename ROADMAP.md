# Music Deck roadmap

**Next up: community maintenance and reliability.** The unsigned [v1.1.0 Windows x64 community preview](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v1.1.0) is [listed in the PhoneBox community catalog](https://github.com/ersinkoc/phonebox/blob/main/docs/COMMUNITY-ADDONS.md). It was qualified on Agent 0.13.0 with Chrome and paired Android. Keep this support scope exact until another platform or Agent release passes the qualification checks.

[Music Deck v1.0.0](https://github.com/LMC4910/phonebox-music-deck/releases/tag/v1.0.0) shipped with YouTube Music controls, queue management and desktop bundles for Windows, macOS and Linux. See the [user guide](docs/guide.md) for current behavior. The versions below are proposed targets. Scope and order may change as we test with real players and devices.

## Release targets

| Target | Focus | What changes for listeners | Progress |
| --- | --- | --- | --- |
| [v1.1.0](https://github.com/LMC4910/phonebox-music-deck/milestone/1) | Installation and onboarding | Get connected with a guided installer and repair common setup problems. | Community preview shipped; store and signing deferred. [Setup checklist](https://github.com/LMC4910/phonebox-music-deck/issues/1) |
| v1.1.1 | Community maintenance | Discover newer previews safely and recover from interrupted setup checks. | [PR #13](https://github.com/LMC4910/phonebox-music-deck/pull/13); not yet released. |
| [v1.2.0](https://github.com/LMC4910/phonebox-music-deck/milestone/2) | Playback reliability | Pick up where playback stopped after sleep, a restart or a lost connection. | Recovery candidate implemented; [PR #14](https://github.com/LMC4910/phonebox-music-deck/pull/14) and [real-device checklist](docs/recovery-qualification.md). Full device qualification pending. |
| [v1.3.0](https://github.com/LMC4910/phonebox-music-deck/milestone/3) | Music discovery | Find songs and browse the library from the phone. | Feature candidates implemented; [player checklist](https://github.com/LMC4910/phonebox-music-deck/issues/3). Device qualification pending. |
| [v1.4.0](https://github.com/LMC4910/phonebox-music-deck/milestone/4) | Personalization | Choose the layout, appearance and controls for each screen. | Personalization candidate implemented; [design checklist](https://github.com/LMC4910/phonebox-music-deck/issues/4). Device qualification pending. |
| [v2.0.0](https://github.com/LMC4910/phonebox-music-deck/milestone/5) | Multiple music providers | Switch between supported players from the same deck. | Two browser adapter candidates, [provider evaluation](docs/provider-evaluation.md); switching qualification pending. |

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

- [x] Implement background Resume, duplicate-launch prevention, playback-clock confirmation, stale-command rejection and redacted connection diagnostics (automated tests; not full physical recovery qualification).
- [x] Implement source selection and reconnect to existing players after extension reload; no guesses when a player or queue is ambiguous.
- [ ] Merge and qualify the stacked [PR #14](https://github.com/LMC4910/phonebox-music-deck/pull/14) for capped background connection retries and immediate manual setup recovery.
- [ ] Complete exact-session and track-position restoration without guessing or overriding desktop playback.
- [ ] Pass [physical recovery qualification](docs/recovery-qualification.md): Windows sleep/wake, Chrome and Agent restart, link interruption, profile/source changes and stale commands. Record results against the candidate commit.

### v1.3.0 · Music discovery and playback controls

- Search the catalog, browse playlists, albums and liked songs, and like or unlike tracks.
- Already shipped: paging through the loaded queue beyond 30 entries while retaining the current-track marker (71-track automated fixture). Catalog-wide search/add has a bounded candidate through the current desktop player; paired-device qualification is pending.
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
- Separate stable and unsigned community release lanes and redacted local diagnostics exist. Maintain a changelog and strengthen release qualification; do not confuse a simulated CI pass with physical device support.
- Add issue templates and keep this roadmap current as work ships.

See the [release review checklist](docs/release-review.md) for candidate verification, security checks, repository rules, visual artifacts and owner-only publishing gates.

## Get involved

Use the checklist links above to follow progress or share a reproducible example. For a new suggestion, [open an issue](https://github.com/LMC4910/phonebox-music-deck/issues/new) describing what you want to do from your phone. See [Contributing](CONTRIBUTING.md) for local setup and test commands.
