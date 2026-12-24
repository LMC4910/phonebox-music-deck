# v2.0.0 paired-device qualification

## Published v2.0.0 qualification evidence

- [x] Exact [archive-producing candidate](https://github.com/LMC4910/phonebox-music-deck/commit/0d8fb801dd6c077f980b940b9da4ceb2d208c6e3); tree `284db1030115ff4380eb1edce2115320904d359d`. The merged release commit is `158da682c19ff9b4919394771e9ec00602865575` with the same tree.
- [x] [Candidate CI](https://github.com/LMC4910/phonebox-music-deck/actions/runs/51596385508) and [security](https://github.com/LMC4910/phonebox-music-deck/actions/runs/51596385745); [restacked CI](https://github.com/LMC4910/phonebox-music-deck/actions/runs/51601936996) and [security](https://github.com/LMC4910/phonebox-music-deck/actions/runs/51601937045). Windows, Linux, Chromium, macOS archive and security checks passed. Native hardware qualification outside Windows x64 remains deferred.
- [x] The maintainer confirmed all items in the paired Windows x64 + Chrome + Android checklist passed on December 24, 2026 and explicitly approved publication. Exact Windows build, Chrome and Android app versions and individual screenshots were not supplied; this is an aggregate maintainer report, not a claim of independent per-case verification.
- [x] Published [Music Deck v2.0.0 Community Preview](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v2.0.0) (unsigned, Windows x64 qualified, PhoneBox Agent 0.13.0). Archive SHA-256: `904189a1efba72da59d4e92ed9489b7c27890a85ab467830c10bec9161e4a206`.
- The previous v1.1.0 remains available; Chrome Store/signing, macOS, native Linux and ARM64 physical qualification are separate.

The detailed plan below remains reusable for future regression qualification; the original per-case evidence cells were not populated. Use a disposable queue and never downgrade PhoneBox to an unpatched Agent.

## Record before testing

| Item | Value |
| --- | --- |
| Music Deck commit, version and archive SHA-256 | |
| Windows edition/build and processor architecture | |
| Chrome version and selected profile | |
| PhoneBox Agent version, port | |
| Android version and PhoneBox app version | |
| Date and tester | |

The candidate must allow only the exact Agent release validated for internal settings operations. Run the guided setup and **Verify** with a playing track. Do not edit settings while setup is running. Keep diagnostic exports local and review before sharing; omit listening data, credentials and private setup URLs.

## Functional recovery cases

| Test | Steps | Expected result | Result / evidence |
| --- | --- | --- | --- |
| Cold Resume | Play a disposable track, pause, close Chrome, tap Resume once | Existing YouTube Music session resumes if available; only one music window launches. No guessed track or account. | Pending |
| Repeated Resume | Close the player; tap Resume several times during launch | A single launch; playback is confirmed only when media time advances. | Pending |
| Sleep and wake | Pause or play, put the Windows PC to sleep for >15 seconds, then wake | No stale Playing indication; worker reconnects and displays the actual player state. No old command replays. | Pending |
| Agent restart | Stop the test Agent while playing; wait through the capped retry sequence; restart it | Failure status appears; retries are spaced, fresh state returns automatically. A new Play/Pause operates on the current revision only. | Pending |
| Manual recovery | During a temporary Agent outage, reopen Agent and select **Check setup** | Check runs immediately and resumes fresh state on success without waiting for background backoff. | Pending |
| Optional exact position | Enable Remember exact position, play a disposable track for at least 10 seconds, pause around 40 seconds, close Chrome and tap Resume. Repeat with the option off, an already-restored nonzero position, a duplicate song in another queue entry, another profile and a desktop seek. | Stored exact queue identity and clock may be restored only when YouTube Music itself restored the matching entry near zero. Otherwise no checkpoint seek. Verify the position actually advances after Play, no new queue, no extra window. Opt-out clears the record. | Pending |
| Browser restart | Restart Chrome with extension approval intact | The extension rediscovers the available player; no duplicate window or native registration. | Pending |
| Phone Wi-Fi interrupted | With desktop player running, briefly disconnect/reconnect the paired phone | Expired playback clears; refreshed state and queue appear on reconnect. No commands queued while disconnected are replayed. | Pending |
| Desktop interaction | Change track or reorder on PC just before a stale phone action | Stale action is rejected; updated queue is shown. | Pending |
| Two players | Open two playing music windows; choose one from phone | The selected player alone responds; ambiguous commands are blocked. | Pending |
| Multiple Chrome profiles | Use the intended profile; open a second profile without the extension | No unintended profile launch or control; settings preserve the selected profile. | Pending |
| Long queue | Load a queue >30 tracks, move to a later page, choose Play next | Current-track marker persists and the intended loaded row moves next; no duplicate-title mismatch. | Pending |
| Opt-out | Turn off PhoneBox controls and select **Save changes**; verify after reconnect | Sharing and artwork requests stop; no reconnect enables sharing or replays commands. Re-enable only deliberately. | Pending |
| Unsupported Agent | With a disposable mock/isolated Agent advertising a different version, attempt setup/check/repair | Clear version refusal before settings reads or writes; no config changes. Do not replace or downgrade the normal Agent. | Pending |

## Release gates for future updates

- [ ] All tests on the exact candidate commit pass in CI, including Chromium and desktop packaging checks.
- [ ] The paired Windows x64 + Chrome + Android cases above pass; document actual platform and app versions.
- [ ] Any untested platform or Agent version stays explicitly unqualified. macOS/ARM64/native Linux claims require separate physical validation.
- [ ] Privacy notice and catalog disclosures still match the released code; release notes link exact supported builds.
- [ ] Store/signing remains a separate distribution track if the community bundle is unsigned. No publication before the owner approves the tested build.

## v1.3 sleep timer 

On Windows + paired Android, with current candidate installed and a disposable playing queue:

- Open **More**, choose 5 minutes, then verify the visible countdown and Cancel. Set it again and let it expire; confirm the same YouTube Music tab pauses once without opening a new window.
- Repeat while the local Agent is stopped but Chrome is running. Reconnect the Agent and check that the timer is cleared. The phone cannot change the timer while disconnected.
- Switch the controlled player, close the tab, turn off Music Deck controls, or change the profile before expiry. Verify no different player pauses. If the PC wakes more than 30 seconds after the deadline, no deferred pause is attempted.
- Verify a Chrome worker suspension preserves the timer in the same browser session, while closing Chrome clears it. No track or artist is saved for this feature.
- Verify an older bridge/widget combination never advertises the timer as available.

## v1.3 current-track like and radio 

- With a disposable song not already liked, tap **Like song**, check the desktop's like state, then tap **Unlike song** and verify the original state is restored. Repeat after changing songs on the computer before sending a stale command. No other track should be changed.
- Use two queue entries with the same displayed title but different video identities; verify that the stale action does not change the replacement song.
- Open **More**, select **Start radio**, then confirm the warning; cancel once and verify the queue is unchanged. Confirm with a disposable queue and verify the desktop shows the same seed's new radio queue. If the destination or layout is not recognized, the app must report unsupported/unconfirmed rather than taking another menu action.
- Check phone controls hide on unsupported/ambiguous captures and that no video identifier or liked-song history is added to the redacted logs. These fixtures are not evidence that every real YouTube Music layout supports the feature.

## v1.3 catalog search 

- Confirm the desktop search bar is available, open **Catalog** on Android, and search a disposable song. Check the actual desktop route, matching loaded results (including a non-ASCII query), and that audio/queue continues unless the site itself changes it. Search again immediately; stale prior results must never be actionable. Verify the fixed tabs, compact controls during browsing, expand/collapse, and return to the regular Queue view; test portrait and landscape.
- Add a result using **Add** (Add to queue). Confirm the intended video is appended exactly once, with the current song unchanged. Repeat with two similarly named songs; stale result revisions and ambiguous menus must refuse safely. Do not hover over the PC result: the menu still needs to work. Tap **Play** (Play now) for a different result and verify the exact song starts; the queue may be replaced.
- Cancel mid-transfer and interrupt the phone connection. Verify no query executes after a partial transfer, expiry, source switch or a desktop interaction. Only a fully acknowledged, explicit search should submit.
- Test a short query and the maximum supported 96-byte query over the actual numeric shortcut transport. Record responsiveness, and inspect local Music Deck logs and PhoneBox snapshot data for no plaintext query or encoded numeric frame tokens. The YouTube Music website itself can record the query normally.

- In the Catalog view, open Library, Liked songs, Playlists, and Albums where the actual desktop links are available. Confirm each opens the intended current-profile page. Open an album or playlist with similar display names, verifying a stale row revision cannot open its replacement. Browse the loaded songs and add an intended track to a disposable queue; no external URL or account identifier is sent to the paired panel.

- Open Lyrics on the paired phone while playing a track known to have synchronized lyrics. Confirm the currently highlighted desktop line is the only line mirrored and follows the actual player clock. Switch to a song without synced lyrics; check the previous line clears, then use Up next. Disconnect the phone and confirm stale lyrics become unavailable. Do not include commercial song lyrics in shared test artifacts.

- Verify Recent songs is unchecked after installation and the paired phone has no recent list. Explicitly enable and save it, play two disposable songs, and confirm the titles and artists appear in the expected order. Replay one after acknowledging the queue replacement warning; only the exact song should open and playback must actually advance. Verify stale list revisions, multiple players and opt-out refuse safely. Close/restart Chrome and confirm session history has cleared. Disable history and verify no additional recent records are created; examine local diagnostic exports for no song identifiers.

## v1.4 appearance qualification 

- On the actual Android panel, test all five layouts in portrait and landscape, including the narrowest panel size. Core Play/Resume and Appearance must remain touch accessible and Reset must restore Standard.
- Hide and restore optional controls, reopen the widget and verify preferences remain local where WebView storage allows. Check artwork accents against the dark background and the fallback with missing/monochrome art.
- Enable swipe on artwork: a deliberate horizontal swipe skips in the chosen direction; vertical scrolling, queue drag and stale track gestures must not trigger another playback command. Turn it off and verify swipes no longer control playback.
- Enable Keep screen awake specifically in Artwork view, observe supported or unavailable status, then leave the view and verify the wake lock releases. The widget should not imply phone-wide always-on display support.

## v2 provider switching 

- On Windows + Chrome + paired Android, install the exact candidate. Verify YouTube video access is off by default, then enable it and accept Chrome's optional permission. Open one ordinary YouTube watch tab with a disposable video and one YouTube Music player. Confirm the phone offers both even if one is paused.
- Select YouTube and try explicit Play, Pause, Seek, Volume, and optional sleep pause. Verify only that video changes and that queue/library/Resume controls are not represented as supported by YouTube. Open **More → Switch player** and return to YouTube Music and verify the original disposable queue can still be browsed and controlled.
- During a watch-page transition or an advertisement, confirm the ordinary YouTube adapter refuses stale/mismatched video identity instead of acting on the replacement. Revoking optional website access or disabling the option must stop capture and return the remaining YouTube Music source.
- Record the exact Chrome, PhoneBox Agent, paired Android and candidate versions. Do not claim Spotify, Apple Music, SoundCloud or local desktop-player support from these checks.

- Conflicting profile lease: enable the candidate in the intended Chrome profile, then enable it in a separate disposable profile. The latter must report the conflict while the original paired player remains unchanged. Disable/close the original profile; reconnect the second and verify it becomes the only owner without stale snapshot overwrites. Repeat after terminating the test native host process and confirm the lock is released. During upgrades, a still-running historical host must not have its live endpoint stolen.
