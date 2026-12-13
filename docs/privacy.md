# Music Deck privacy notice

Music Deck lets you control YouTube Music on a paired PhoneBox screen. It runs in your selected Chrome profile and uses a desktop bridge registered for that extension.

**Player data.** While PhoneBox controls are enabled, the extension reads the active YouTube Music player and loaded queue. Titles, artists, artwork, playback state, progress, queue entries and control availability go to your local PhoneBox Agent. PhoneBox may retain snapshots and share them with paired screens. Music Deck does not transmit audio, passwords, Google account cookies or browsing history. It has no analytics or advertising service.

**Network requests.** The extension requests covers from YouTube image hosts without credentials. The image URL can identify a video. Opening the popup can request the latest public release of this project from GitHub once per day. This request excludes cookies, playback data and Chrome profile information. These providers receive normal connection information including your IP address. Select the popup version number to disable update checks.

**Local storage.** Chrome stores your preferences, update check time and release version locally. The desktop bridge stores installation paths, the PhoneBox port and optional launch profile. The installer checks Chrome locations and profile folders for the YouTube Music app. It does not read your account details. Setup reads PhoneBox settings to preserve unrelated entries when adding or repairing Music Deck.

**Diagnostics.** Music Deck records local timestamps, versions, desktop platform and process IDs, command types, trace IDs, revisions, retries, timings, HTTP status and error categories. The logs omit song and artist names, account information, URLs, credentials, raw error messages and settings. Activity times can still reveal when you used the player. Chrome retains up to 300 events, the desktop rotates two 256 KiB files and the phone keeps up to 100 command failures. [Download logs](guide.md#troubleshooting-with-logs) saves a local copy. Nothing is uploaded automatically.

**Your controls.** Turn off PhoneBox controls to stop sharing and request removal of the current snapshot. Tap the Music Deck title on your phone to clear its error history. Use the [removal instructions](guide.md#remove-music-deck) to remove the integration and the Chrome extension, including its local history. The desktop files remain available after uninstall. Delete the two log files and any downloaded copies to remove them. Review any copies kept by your own PhoneBox installation separately.

For questions, contact the project through [GitHub Issues](https://github.com/LMC4910/phonebox-music-deck/issues). Do not post player data, private setup URLs, credentials or settings files.
