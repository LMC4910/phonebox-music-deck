# Music Deck for PhoneBox

[![CI and release](https://github.com/LMC4910/phonebox-music-deck/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/LMC4910/phonebox-music-deck/actions/workflows/ci.yml)

Control YouTube Music on your computer from a paired [PhoneBox](https://github.com/ersinkoc/phonebox) screen. See what’s playing, seek through the current song, or move a track to the front of the queue without switching windows. Audio stays on your computer.

**[Download v1.1.0 Community Preview (Windows x64)](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v1.1.0)** · [Installation](#installation) · [v1.1.0 user guide](https://github.com/LMC4910/phonebox-music-deck/blob/community-v1.1.0/docs/guide.md) · [Current source guide](docs/guide.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

> **v2.0.0 release candidate:** the full roadmap implementation is merged, but the next unsigned Windows x64 test package is not a published release. The v1.1.0 community preview remains the qualified download. See the [roadmap](ROADMAP.md), [candidate guide](docs/guide.md), [changelog](CHANGELOG.md) and [paired-device qualification](docs/recovery-qualification.md).

<p>
  <img src="docs/images/phone.png" width="300" alt="Music Deck on a phone with album artwork, playback controls and a searchable queue">
  &nbsp;
  <img src="docs/images/extension.png" width="280" align="top" alt="Chrome popup showing the PhoneBox connection, playback options, profile and port">
</p>

**Try it without installing.** Download [the standalone demo](https://github.com/LMC4910/phonebox-music-deck/raw/refs/heads/main/preview/music-deck-demo.html) and open the HTML file in a browser. It uses sample tracks and leaves your player alone. Append `?queue=71` or `?autoplay=1` to the local file URL to try paging or autoplay.

## What you can do

- **Resume from your phone.** Reuse an open YouTube Music tab or installed web app. If the player is closed, Music Deck can launch it on demand. If several players are active, choose one on your phone.
- **Control playback.** Play, pause, skip, seek, change volume, shuffle and repeat. The timer follows the current song and resets at track changes.
- **Manage Up next.** Keep the current track pinned while browsing up to 29 upcoming songs per page. Search the loaded page by song or artist, drag to reorder, choose **Play next**, or confirm a removal with a second tap.
- **See autoplay suggestions.** Music Deck includes suggestions that YouTube Music has loaded. You can select them when the player exposes a matching control. YouTube Music manages their order.

### New in the v2.0.0 candidate (not yet shipped)

- Safer reconnect and Resume, optional exact-position checkpoint, and prevention of conflicting Chrome profile ownership.
- Catalog search and loaded-result queue addition and Play now, library browsing, likes, radio, synchronized lyric line, sleep timer, and opt-in recent-song replay.
- Five per-panel layouts and configurable controls, artwork accents and optional gesture/wake-lock settings.
- A shared player interface for YouTube Music and **optional YouTube watch-page** playback (play/pause, seek and volume; no video queue editing). Other providers have been evaluated, not implemented.

## Installation

You need a running PhoneBox Agent, a paired phone with the Custom HTML widget and numeric shortcut support, and desktop Google Chrome signed in to YouTube Music. The installed YouTube Music web app is optional.

**Start with the desktop bundle.** It contains the Chrome extension, native bridge and PhoneBox integration. Loading the extension alone skips the bridge registration and the Music Deck page.

**Use the v1.1.0 Windows community preview for PhoneBox Agent 0.13.0.** The [guided installer](https://github.com/LMC4910/phonebox-music-deck/blob/community-v1.1.0/docs/guide.md#guided-setup-in-v110) checks your computer and PhoneBox, walks you through Chrome approval and tests the connection. The maintainer confirmed install, Verify, repair, upgrade, uninstall and Play next with Windows x64, Chrome and a paired Android panel on December 23, 2026. This unsigned prerelease refuses all other Agent versions for internal settings operations. ARM64, macOS and a native Linux desktop are not qualified for this preview. Do not downgrade PhoneBox to the historical 0.11.0 test version.

### Download the desktop bundle

For Agent 0.13.0 on Windows x64, download the [Music Deck 1.1.0 community ZIP](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v1.1.0) and verify it against the [published SHA256SUMS.txt](https://github.com/LMC4910/phonebox-music-deck/releases/download/community-v1.1.0/SHA256SUMS.txt). Extract and run `Install.cmd`. No Python or Go is required. Unsigned executables and an unpacked Chrome extension are included; this is not a Chrome Web Store release.

<details>
<summary>Historical v1.0.0 downloads (not the guarded catalog release)</summary>

These earlier archives predate the exact Agent-version guard and do not qualify for the community listing. Do not downgrade Agent to install them. Each includes x64 and ARM64 builds; not every architecture has been tested.

| Desktop | Download v1.0.0 | Run after extraction |
| --- | --- | --- |
| Windows | [Windows ZIP](https://github.com/LMC4910/phonebox-music-deck/releases/download/v1.0.0/Music-Deck-1.0.0-Windows.zip) | `Install.cmd` |
| macOS | [macOS ZIP](https://github.com/LMC4910/phonebox-music-deck/releases/download/v1.0.0/Music-Deck-1.0.0-macOS.zip) | `Install.command` |
| Linux | [Linux tar.gz](https://github.com/LMC4910/phonebox-music-deck/releases/download/v1.0.0/Music-Deck-1.0.0-Linux.tar.gz) | `./Install.sh` |

**Before installing**, compare the archive's SHA-256 hash with [SHA256SUMS.txt](https://github.com/LMC4910/phonebox-music-deck/releases/download/v1.0.0/SHA256SUMS.txt). These builds lack publisher signatures and macOS notarization. Windows x64 has been tested with PhoneBox Agent 0.11.0. The Linux x64 installer has been exercised in Debian under WSL. Native Linux desktops, macOS and ARM64 hardware still need validation.

</details>

<details>
<summary>Build v1.0.0 from source</summary>

Use Python 3.12 and Go 1.26.12 or a newer security patch. On macOS and Linux, use `python3` if that is your Python command.

```sh
git clone --branch v1.0.0 https://github.com/LMC4910/phonebox-music-deck.git
cd phonebox-music-deck
python bundle.py
python tests/release_check.py
```

The build writes the archives and checksums to `dist/1.0.0/`. See [Contributing](CONTRIBUTING.md) for test instructions.

</details>

### Connect your phone

1. Start PhoneBox Agent, save any changes and close its Settings editor. Extract the entire archive, keeping the `bin` folder alongside the installer.
2. Run **Install** as the desktop user who runs Chrome. The installer registers the bridge and adds the **Music Deck** page and command shortcut. It preserves your existing Music page.
3. In the Chrome profile you use for YouTube Music, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the installed `extension` folder shown by setup. Keep that folder in place.
4. Open YouTube Music and play a song once. Open **Music Deck** on your paired phone. Run **Verify** from the extracted bundle to test the connection with a refresh that leaves playback unchanged.

### Common questions

| Symptom | What to check |
| --- | --- |
| The phone stays on **Standby** | Check **PhoneBox controls** in the extension, open a song on the computer and run **Verify**. |
| Resume opens the wrong Chrome profile | Set **Chrome profile folder** using the last folder in **Profile Path** at `chrome://version`. Enable Music Deck in just that profile. |
| The queue is missing or editing is disabled | Open **Up next** on the computer. Music Deck pauses edits when the current row is ambiguous or the player lacks matching controls. |
| Setup cannot reach PhoneBox | The default port is `8765`. For a custom port, pass `--port 9876` to Install using your actual port, then match it in the popup. |

**Upgrade** by running the new bundle’s installer. Use **Reload Music Deck** in the popup if Chrome still shows the old version. **Uninstall** by turning off **PhoneBox controls** and selecting **Save changes**, running the bundle’s uninstaller with PhoneBox Agent open under the same desktop user that installed Music Deck, then removing the extension in Chrome. The installer registers the Chrome native messaging host `com.phoneboxcommunity.musicdeck` for the current desktop user (on Windows, `HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\com.phoneboxcommunity.musicdeck`). A successful uninstall removes that registration and its native host manifest, along with the Music Deck page and shortcut. Older external beta folders and local logs may remain. The [user guide](docs/guide.md) covers launch behavior, queue limits, installation folders and recovery.

## How it works

The Chrome extension reads the player and queue from YouTube Music. Chrome Native Messaging connects the extension to a local Go process. The bridge sends playback snapshots to PhoneBox Agent on the loopback interface. Taps return through a numeric PhoneBox shortcut and a local socket. Each queue command includes the player revision so an old tap can be rejected after the queue changes.

**Privacy.** While sharing is enabled, the phone receives track metadata, playback state and available cover images. PhoneBox can retain snapshots locally and share them with paired panels. The extension requests artwork from `i.ytimg.com` and `lh3.googleusercontent.com` without credentials. Opening the popup can contact `api.github.com` once per day for public release metadata; turn off **Check GitHub daily on open** in the popup version panel. The v2.0.0 candidate checks stable releases by default and offers an opt-in **Include unsigned community previews** setting to discover newer community builds; check the release’s supported Agent version before installing. Turn off **PhoneBox controls** and select **Save changes** to stop artwork requests and sharing. Music Deck does not transmit audio or collect Google credentials. Chrome stores preferences and update-check metadata locally. The bridge stores installation paths, PhoneBox port and optional launch profile; setup reads redacted PhoneBox settings to preserve unrelated entries. Diagnostics remain local (no song or artist names). Successful covers are cached in memory for up to five minutes per URL/size (64 entries; eviction can cause earlier requests); failed requests may retry after one minute. See the [v1.1.0 privacy notice](https://github.com/LMC4910/phonebox-music-deck/blob/community-v1.1.0/docs/privacy.md) for the published build and the [candidate privacy notice](docs/privacy.md) for the additional opt-in features.

**Troubleshooting in the v1.1.0 preview.** Use **Download logs** in the Chrome popup and tap the **Music Deck** title on the phone to [trace a playback failure](docs/guide.md#troubleshooting-with-logs).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the source layout, test commands and development workflow. [Report a bug](https://github.com/LMC4910/phonebox-music-deck/issues/new) with your desktop OS, Chrome and PhoneBox versions, and steps to reproduce. Please remove personal information from screenshots and logs.

Music Deck is an independent community project inspired by [PhoneBox issue #1515](https://github.com/ersinkoc/phonebox/issues/1515). It relies on YouTube Music’s page structure, which can change independently of this project.

## License

[MIT](LICENSE) © 2026 LMC4910.
