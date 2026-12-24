# Music Deck user guide

Start with the [installation steps](../README.md#installation). This guide describes the merged v2.0.0 candidate (not yet published). For the qualified v1.1.0 preview use its [versioned guide](https://github.com/LMC4910/phonebox-music-deck/blob/community-v1.1.0/docs/guide.md). The HTML demo uses simulated tracks.

## Guided setup in v1.1.0

1. Start PhoneBox Agent and close PhoneBox Settings. Extract the complete archive. Run **Install.cmd** on Windows, **Install.command** on macOS or **Install.sh** on Linux. A setup page opens in your default browser.
2. Check the detected computer, Chrome and optional YouTube Music app. If PhoneBox isn't connected, enter the port from PhoneBox and choose **Check again**. In the v2.0.0 candidate, a failed or interrupted setup check disables Install until a fresh check succeeds. Select **Install Music Deck** or **Update Music Deck**. This adds or updates the desktop bridge, page and shortcut.
3. Use the Chrome profile where you listen to music. Follow the approval method shown in setup. For a store-enabled build, open the store link in Google Chrome and approve the extension. For the bundled copy, open `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose the folder shown. An upgrade keeps your existing approval method. Avoid installing a second copy.
4. Open one YouTube Music player and choose a song. In the Music Deck popup, enable **PhoneBox controls**, confirm the port and select **Save changes**. Select **Test connection** to send a refresh through PhoneBox. Finish setup and open Music Deck on your phone.

Setup, repair and uninstall check the exact Agent release before reading internal settings, before writing them, and on readback. The catalog-readiness candidate targets Agent 0.13.0. See the [qualification checklist](community-addon.md). If your Agent is not supported, use a Music Deck build validated for it or manage the Music Deck page and shortcut in PhoneBox Settings. Never downgrade PhoneBox to an older, vulnerable release for Music Deck. **Verify** does not edit settings, but also checks the Agent release before invoking the shortcut.

![Music Deck desktop installer with an example custom port](images/installer.png)

**Finish later** closes setup without undoing an installation. The local setup page expires after 15 minutes. You can run Install again. For unattended setup, pass `--quiet` and optionally `--port 9876` to the installer. This skips the graphical steps. Chrome approval is still required.

### Updates

Open the Music Deck extension. It checks GitHub for public release metadata at most once a day when opened, showing newer stable releases by default. Select the version number to turn off checks or visit the download page. In the v2.0.0 candidate, the download page lists all releases and **Include unsigned community previews** enables preview notifications using the same cached metadata. Before installing a preview, check its supported platforms and exact PhoneBox Agent version. If an update is available, run the new desktop installer in the same desktop account. Existing settings and the chosen Chrome profile are preserved. No software is installed automatically.

## Check and repair setup

Open the Music Deck extension in the Chrome profile you use for YouTube Music. Enable **PhoneBox controls**, save any changes and select **Check setup**. The extension asks the installed bridge to read the Music Deck page and command shortcut from PhoneBox on the saved port. The check leaves your settings and playback alone. You can run it while the player is closed.

If either item is missing, close PhoneBox Settings and select the **Restore** button. Its label lists what will be added. Music Deck checks the settings version again before saving and reads back the result. If someone edited PhoneBox in the meantime, check setup again. If the page is disabled, edited or has a conflicting ID, review it in PhoneBox instead.

<img src="images/setup-restore.png" width="320" alt="Music Deck offering to restore the missing PhoneBox page and shortcut">

If Chrome cannot reach the bridge, run **Install** from the desktop bundle and select **Reload Music Deck**. If PhoneBox is unreachable, start the Agent and check the port. In the v2.0.0 candidate, repeated background connection failures space retries at 2, 4 and at most 8 seconds before resuming normal polling. **Check setup** can test immediately, and a successful reconnect refreshes player state without replaying old commands. To test a command all the way back to an open player, run **Verify** from the bundle. It sends a refresh without changing playback.

## Resume from your phone

Tap **Resume music** once. Music Deck checks for a player that is already open or loading. The desktop launcher and extension share one pending launch, so a second tap can wait for the same window. If Chrome never supplies a player, the launch reservation expires after 45 seconds. The original playback request still expires after 15 seconds.

When YouTube Music restores a paused song, Music Deck waits for the track to settle and uses the app’s Play control. If startup interrupts the request or the control has no effect, Music Deck can retry once on the same paused track. It stops retrying when playback starts.

Resume waits for the same track’s position to advance before confirming playback. In the v2.0.0 candidate, a detected video or queue-entry change resets confirmation even if the display metadata matches; the retry also stays bound to that identity. Pending and unidentified tracks cannot confirm playback. If Chrome delays playback while the YouTube Music app is minimized, Music Deck briefly restores the player without requesting focus. It minimizes the player again after playback starts or the attempt ends, unless you take focus or change the window. When there is no installed app, a newly created background tab may move into its own window. Existing regular browser windows stay untouched. If playback stalls at 0:00, tap **Retry playback** on the phone.

After the extension has connected once, tap **Resume music** on the standby screen. Music Deck looks for the currently playing instance, the last controlled instance, a paused queue and recent YouTube Music tabs, in that order. If more than one player is playing, choose one by its title. The other players keep playing. Closing Chrome ends the live bridge. The existing PhoneBox shortcut can start Chrome again on demand without a login task or a separate service.

If no player exists, Music Deck asks the operating system to launch the installed YouTube Music PWA minimized. With no installed PWA it can open an inactive tab in running Chrome, or a Chrome app window on cold start. Chrome and the window manager may still show the window. Only a Resume request can start Chrome. The request expires after 15 seconds. It never selects a random track, guesses an account, or replays old queue commands. YouTube Music has to provide a resumable track. If autoplay is blocked, sign in or start a song on the computer as prompted.

Background launch is enabled with Music Deck. To turn it off, turn off **Launch on resume** in the extension popup and select **Save changes** before closing Chrome. The desktop helper remembers that preference and the optional profile folder. It checks only for the YouTube Music app marker in standard Chrome profile folders. If several profiles have the PWA, choose the folder from the end of **Profile Path** at `chrome://version` (for example `Default` or `Profile 1`). Keep the extension enabled in just that profile. In the v2.0.0 candidate, a suspended extension worker can recover the previously controlled tab, including an explicit player choice when the same active group still exists. This is session-only affinity: after Chrome restarts, a changed tab group or profile still requires fresh discovery.

Optional: enable **Remember exact position** in the extension popup and select **Save changes**. It is off by default and saves just one eligible position and exact video/queue-entry ID locally for up to 24 hours after the last eligible capture. On a cold **Resume music** request, Music Deck seeks to the saved position only if YouTube Music has already restored that exact paused entry near the start, its duration matches, one player is present, and there was no later desktop input. It never navigates to the saved ID, rebuilds a queue, seeks an already playing track, or overrides a position YouTube Music already restored. If no exact match is available, normal Resume works as before; if a requested seek cannot be confirmed, it stops and asks you to check playback. Disable the option or PhoneBox controls and save to clear the checkpoint. See [the privacy notice](privacy.md).

### Closing the player

Closing YouTube Music prompts Music Deck to check for another open player. With no player left, the phone clears the queue and returns to standby. If Chrome exits too, the desktop bridge sends a final standby update when it can. If the connection ends abruptly, the phone clears playing and buffering states after seven seconds without a fresh update, on the next screen refresh. A suspended phone checks again when the widget becomes visible. Tap **Resume music** to start playback again.

## Verify, upgrade or uninstall

- With a track open, run **Verify** from the extracted archive. It sends a refresh through the real shortcut and waits for a matching response. It never changes playback.
- To upgrade, run the new **Install**. A connected copy of 0.8.0 or later can [reload itself](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-reload) after the installer saves and verifies the PhoneBox configuration and pending commands finish. This only applies to upgrades you install locally. Music Deck never downloads updates. If the extension is older or disconnected, open its popup and select **Reload Music Deck**, or click **Reload** at `chrome://extensions`. The popup shows the running extension version. Music Deck uses the Chrome scripting permission to reconnect its packaged controls to already open YouTube Music pages. If the player remains offline, reload that page once. Existing Windows 0.4 and 0.5 installations reuse their registered extension folder, which may still be in Downloads. A previous bridge can remain running until Chrome reloads. Do not delete the folder shown by setup.
- If setup cannot find PhoneBox, confirm it is running on port 8765. For another port pass `--port 9876` to Install (replace 9876 with your port). Existing extension users should match the port in extension options.
- To uninstall, turn off **PhoneBox controls** in the popup and select **Save changes**, leave PhoneBox Agent running, run **Uninstall** under the same desktop user that installed Music Deck, then remove the extension from Chrome. The installer registers the Chrome native messaging host `com.phoneboxcommunity.musicdeck` for the current desktop user (on Windows, `HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\com.phoneboxcommunity.musicdeck`). A successful uninstall removes that registration and its native host manifest, along with the Music Deck page and shortcut. Existing external beta source folders, older program versions and local logs may remain.
- If the file manager doesn't open, the fresh install's extension folder is under `%LOCALAPPDATA%\Programs\PhoneBoxMusicDeck` on Windows, `~/Library/Application Support/PhoneBoxMusicDeck` on macOS or `$XDG_CONFIG_HOME/PhoneBoxMusicDeck` (normally `~/.config/PhoneBoxMusicDeck`) on Linux.

## Working with the queue

The timer and seek bar follow the current song, even during gapless playback. Music Deck uses YouTube Music’s player clock first and the time shown in the player bar as a fallback. If the timer briefly disappears, the phone holds the last confirmed time for that song or shows **0:00** for a new song. Seeking resumes when the song timer is available. A new track cancels any unfinished seek from the previous song. The counter follows playback speed and stops while paused or buffering.

If you use YouTube Music on your computer while a phone tap is in transit, Music Deck discards the older command. The extension observes when you interact with the player without recording what you type. A track is selectable when Music Deck can identify the current row and match a control to the target. If the player and queue disagree during a transition, wait for the current marker to return before tapping again.

The phone keeps the last valid snapshot through brief gaps in the feed. Empty updates do not extend playback. A closed player or an expired playback update still returns Music Deck to standby.

Music Deck fills each page with the current track and up to 29 upcoming songs. After your queued songs, it includes the autoplay list supplied by the player in playback order. **Autoplay** appears beside the artist. Tap a suggestion to play it when YouTube Music provides a matching control. YouTube Music manages the order of suggestions, so only regular queue entries offer edit controls.

If autoplay is off or the player has fewer songs available, the last page can be shorter. New tracks appear as YouTube Music loads them. Music Deck leaves the autoplay switch alone. The [autoplay demo](../preview/music-deck-demo.html?autoplay=1) shows a 30-row page with six regular tracks and 24 suggestions.

**Current** stays pinned at the top of **Up next**. Its number shows the song’s position in the loaded queue, including earlier songs. Use the **Earlier** and **Later** arrows to browse upcoming tracks in groups of 29. A new current song brings you back to the first page. Try the [71-track demo](../preview/music-deck-demo.html?queue=71) without changing playback.

Music Deck follows YouTube Music’s loaded queue order when the player supplies complete track data and the playing video is present. Otherwise it uses the rows available on the page. The extension checks the player’s selection, video and queue entry IDs, and matching playlist positions to distinguish repeated songs. If it cannot identify one current row, **Loaded queue** appears with move and remove disabled. The extension checks the queue again before applying a command. If it changed, review the updated list and retry.

Search by song or artist in **Up next**. Search runs on the phone and covers the current page of tracks. Tap a title to play it now. The **Play next** icon (three lines and a play triangle) moves a later track just below the current song without interrupting playback. The button appears only when the player supports reordering both rows. Clear search to drag tracks by the handle on the right or move them one step at a time. Tap **•••** for row options and confirm **Remove** with a second tap.

The header shows the provider and connection. **Live** indicates a recent snapshot from the desktop command stream. **Standby** means the player can be started from your phone. Queue covers load separately, so a track with no artwork remains usable. Search and reorder are available in the [standalone demo](../preview/music-deck-demo.html) without changing your player.

## Troubleshooting with logs

In v1.1.0, capture the logs soon after the problem occurs. Music Deck keeps recent activity locally and never uploads your logs.

1. On the phone, tap the **Music Deck** title to see recent command failures. Note the time, command and trace ID. A shortcut that never reached the bridge may have only a revision number. These records stay on the phone.
2. In the Music Deck Chrome popup, select **Download logs**. Open the downloaded `music-deck-…jsonl` file in a text editor. It combines Chrome and desktop events in UTC order when the bridge is connected. If the popup reports a partial export, retrieve the desktop files separately.
3. Search for the trace ID to follow that command. Otherwise search for the command and revision near the failure time. Each line is one JSON event. Look for `reason` on a failed step, then check the final result. For example, `play_interrupted` on attempt 1 followed by a successful attempt 2 means Resume recovered. A `chrome.discard` entry gives the reason a command was dropped. Media errors during automatic playback can have their own `media-` ID.

To open the desktop logs even when Chrome is unavailable, run **Logs.cmd**, **Logs.command** or **Logs.sh** from your extracted bundle. The same folder is available directly.

| System | Logs folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Programs\PhoneBoxMusicDeck\Logs` |
| macOS | `~/Library/Application Support/PhoneBoxMusicDeck/Logs` |
| Linux | `$XDG_CONFIG_HOME/PhoneBoxMusicDeck/Logs` or `~/.config/PhoneBoxMusicDeck/Logs` |

The desktop keeps `music-deck.jsonl` and `music-deck.previous.jsonl` (256 KiB each). Chrome keeps the latest 300 events across reloads. The phone keeps up to 100 failures, only for the current page session if local storage is unavailable. Successful periodic updates are omitted. An abrupt crash or unavailable storage can leave a trace incomplete.

Review the records before reporting a bug. Share just the relevant trace and reproduction steps. Keep settings, setup links and personal information private.

## Features and privacy

The widget shows playback progress, metadata and available artwork. It supports transport controls, volume, seek, shuffle, repeat and a pinned current track plus up to 29 upcoming entries per page. Queue editing requires an unambiguous current row and available YouTube Music controls. Music Deck looks for an exact queue removal label in the visible YouTube Music menu. Supported labels include English, German, Spanish, French, Hindi and Japanese. If a label is unfamiliar, disabled or ambiguous, Music Deck leaves the queue unchanged. Close the menu on the computer before trying again. Unconfirmed commands can still have taken effect. Check the PC before retrying.

Use one Chrome profile. Music Deck can select among multiple YouTube Music tabs and PWA windows. Commands run through PhoneBox's numeric shortcut, a windowless sender and a local OS socket to the persistent Chrome Native Messaging host. Music Deck uses a local socket for desktop commands. It adds no TCP listener, administrator service or cloud account. The bridge sends sanitized snapshots with a seven-second lifetime for playing or buffering states and 35 seconds for other states to the local PhoneBox push API. PhoneBox can persist these locally and share them with paired panels. Turning off **PhoneBox controls** and selecting **Save changes** requests deletion. Artwork is fetched without credentials from i.ytimg.com or lh3.googleusercontent.com. No Google credentials, cookies, audio or browsing history are collected.

For missing covers, the extension reads the thumbnail or video ID of the matching YouTube Music queue item or the currently playing video ID from the player. It can use that ID to request the public cover from i.ytimg.com. It checks the song title and artist against the row before using the result. The popup shows how many queue items have an image source and how many covers are ready. The worker caches up to 64 resized covers in memory for up to five minutes per URL and size; eviction can cause an earlier request. Failed requests may retry after one minute. It sends compressed WebP images to PhoneBox and omits image URLs. Queue images are limited to 24,000 encoded characters per update and dropped if the snapshot would exceed the [agent push limit](https://github.com/ersinkoc/phonebox/blob/main/agent/PhoneBox.Agent/PushStore.cs). Turning off sharing and selecting **Save changes** clears the cache.

The installer reads redacted local settings into memory, checks managed IDs, and uses the agent's version header to avoid overwriting concurrent edits. It preserves existing Music pages. During interactive setup only, it opens a temporary web page on 127.0.0.1. Keep the private setup link on this computer. Software running under the same desktop user is trusted. The phone requires PhoneBox's Custom HTML widget with a modern WebView and numeric shortcut support.

See the [privacy notice](privacy.md) for desktop update requests, artwork and local storage.

### Sleep timer (v2.0.0 candidate)

When supported by the installed bridge and the selected YouTube Music player, open **More** in the playback controls to find the Sleep timer with 5, 15, 30, 45, 60, 90 or 120 minute presets and Cancel. The timer is kept in Chrome session storage, with the selected tab/profile and deadline only. It does not persist listening history or send identifiers to PhoneBox. The paired panel receives the deadline to show the countdown. The timer can pause the same fresh player even if the Agent is briefly disconnected; it never opens a player or retries a potentially completed pause. Closing Chrome, losing or switching the source, changing profile/port, disabling controls, or waking too late cancels it. A desktop action after expiry takes precedence. This capability is not available through the legacy Python/C# bridge. The standalone demo uses sample tracks and a simulated timer.

### Like and radio (v2.0.0 candidate)

The paired widget shows **Like song** or **Unlike song** only when the current video and its visible like state can be identified in the desktop player. The action requests the displayed desired state once and checks the updated player's response. It never targets a track by title alone. Open **More** and select **Start radio**; it asks for confirmation because it replaces the queue. It uses only the visible current track's radio destination when that destination is explicitly tied to the same video; unsupported layouts or languages fail safely. These actions use YouTube Music's existing interface within the selected Chrome profile, not an external account API. Validate with a disposable queue and explicitly undo any changed like state after testing.

### Catalog search, Add to queue and Play now (v2.0.0 candidate)

Select **Catalog** on a connected panel when the desktop search field is available. Queue, Catalog and Recent (when available) are fixed navigation tabs. Catalog and Recent compact the player to keep search results in view; tap **Controls** to expand volume, shuffle, repeat, like, lyrics and More, then **Less** to collapse again. Return to **Queue** to restore the regular player. Enter a song, artist or album search (up to 96 UTF-8 bytes; non-ASCII text may use more than one byte per character). Search is submitted to the existing YouTube Music interface, not a remote Music Deck server. Because PhoneBox 0.13.0 only supports numeric shortcut inputs, Music Deck transfers the query in a short series of acknowledged numeric commands; keep the panel connected while it sends. Cancel abandons the transfer, and a timeout or change of desktop player never retries the search automatically. The panel shows up to 12 actual loaded song results from the current desktop catalog page. **Add** (Add to queue) is enabled only when the result has a recognizable queue action and Music Deck can verify the song identity appeared in the player's queue. **Play** (Play now) starts the exact selected result and may replace the current queue. If Add to queue is disabled because the current queue is unavailable, start a track and open Up next on the PC. Unsupported layouts, languages or menus may refuse the action instead of guessing. The demo uses only local sample songs.

The search depends on the current desktop site's interface. It does not use a YouTube Data API key, inject arbitrary scripts from the phone, reconstruct a queue, or expose a new network port.

### Library browsing (v2.0.0 candidate)

The Catalog view also shows **Library**, **Liked songs**, **Playlists** and **Albums** when those exact navigation links are available on the current desktop YouTube Music page. These controls navigate the existing player to the corresponding visible library destination. Use **Open** on a loaded playlist or album to browse it; song rows can be added to the queue if the same identity and supported menu action can be verified. Up to 12 visible items are shown at a time; this is not an offline copy of the entire library. Unsupported navigation or unrecognized links are disabled rather than guessed.

### Synchronized lyrics (v2.0.0 candidate)

Tap **Lyrics** when YouTube Music exposes its recognizable player tab. Music Deck mirrors the one active timed lyric line from that player, updating it as the site changes the active line. It does not fetch lyrics from another website, invent timestamps, or show old lyrics when the track identity changes. If the current layout only shows unsynchronized text or has no unambiguous active line, the panel says no synchronized line is available. Choose **Up next** to restore that actual player tab when available.

### Recent songs (v2.0.0 candidate, opt-in)

In the desktop Chrome popup, expand **Optional session history**, enable **Recent songs**, and save only if you want this feature. It remembers up to 12 distinct songs that were confirmed playing in the current Chrome session. It is off by default, clears when Chrome closes, and is cleared when you disable sharing/history or change profile/port. Your paired panel shows titles and artists; the actual video identifiers stay inside Chrome. Open **Recent** on the paired panel, choose a song and confirm replay. Music Deck opens the exact recorded song in the single selected desktop tab; this may replace your queue. It checks actual playback before confirming success and does not guess another track or retry automatically. If multiple music tabs are open, replay is unavailable. The app never enables this preference automatically.

### Appearance (v2.0.0 candidate)

Open the appearance button in the panel header. Choose Standard, Compact, Full player, Landscape dashboard, or Artwork view. The Full player and Artwork view fill the widget rather than requesting operating-system full screen. Select which secondary controls and queue/discovery region to show; core playback and the Appearance button remain available. Enable swipe-to-skip only if you want horizontal artwork gestures to change tracks. Artwork accents are calculated locally from the current cover and adjusted to meet at least 4.5:1 contrast against the dark raised controls; a fixed accent is used if no suitable image is available. Artwork view can optionally request the browser's screen wake lock while visible. If the PhoneBox WebView does not permit it, the widget reports that limitation; it never changes your phone's system display settings. These UI preferences are per panel and stored only where the widget's local storage is available.

### Choose a provider (v2.0.0 candidate)

YouTube Music remains enabled as before. To add ordinary YouTube videos, open the Chrome popup, expand **Optional providers and history**, check **YouTube videos**, approve Chrome's optional website access, and save. Open a YouTube watch page and YouTube Music. When both provide an identifiable player, choose the desired source on the paired phone, then use **More → Switch player** to change back. YouTube web has explicit play/pause, seek, volume and supported sleep pause; queue editing, account, library and background-video launch controls are unavailable there. It never tries to skip ads or control an unrecognized video. Turning off the YouTube option and saving removes the optional website access; revoke it from Chrome at any time. No extra account sign-in is required by Music Deck. See [provider evaluation](provider-evaluation.md) for other candidates and the verification scope.

### Conflicting Chrome profiles (v2.0.0 candidate)

Only one Chrome profile may own the desktop Music Deck bridge at a time. If another profile is already connected, the second gets a clear conflict status instead of replacing the first profile's live endpoint. Turn off PhoneBox controls and save in the other profile, or close that Chrome profile, then reconnect the intended one. The operating system releases the native owner lock when the process exits, including after a crash. This does not attempt to select or launch a different account on your behalf.
