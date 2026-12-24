# Changelog

Dated entries describe published releases. Unsigned community previews are separate from signed/Store releases.

## [Unreleased]

- No additional changes recorded.

## [2.0.0] - 2026-12-24 (unsigned community preview)

### Maintenance and recovery

- Separate opt-in community preview discovery, guided setup recovery and capped reconnect retries.
- Session-scoped player selection, safer Resume confirmation, and optional exact-position restoration when YouTube Music itself restores the same paused entry.
- Native bridge single-owner lease prevents competing Chrome profiles from replacing the active endpoint.

### Discovery and playback

- Session-only sleep timer with capability and source checks.
- Explicit current-song like/unlike and radio confirmation.
- Bounded catalog search over the numeric shortcut, loaded result Add to queue (including hover-only menus), Play now, and visible library collection navigation.
- Active synchronized lyric line, and separately opted-in session-only recent song replay.

### Personalization and providers

- Compact player while browsing Catalog/Recent, fixed Queue/Catalog/Recent navigation, single-row catalog actions, and a More sheet for radio, provider switch and timer.
- Per-panel Standard, Compact, Full player, Landscape and Artwork layouts; configurable controls, artwork gesture, contrast-checked accents and optional screen wake lock.
- Shared provider interface with an optional YouTube video adapter and an explicit provider chooser. Other providers evaluated, not supported.

### Engineering

- Security review and dependency update configurations, visual comparison artifacts, maintained release notes and issue templates.
- Go 1.26.12 in build and security workflows addresses the identified standard-library vulnerabilities.
- The exact v2.0.0 candidate passed 143 JavaScript and 10 Python tests, Chromium, Windows, Linux and macOS archive CI, Go vulnerability scanning and both CodeQL checks. The maintainer confirmed the Windows x64 + Chrome + paired Android checklist on Agent 0.13.0. Store/signing and native hardware qualification outside Windows x64 remain separate.

## [1.1.0] - 2026-12-23 (unsigned community preview)

- Guided desktop installer, connection check/repair, update discovery, guarded PhoneBox Agent 0.13.0 settings operations.
- Native background Resume with player/queue controls, redacted diagnostics and a tested Windows x64 + Chrome + paired Android community preview.
- Chrome Web Store publishing and signed/notarized stable archives are not part of this unsigned preview.

## [1.0.0] - 2026-12-12

- First Music Deck source release with YouTube Music now-playing metadata, playback controls and loaded queue management via the Chrome extension, native bridge and paired PhoneBox widget.
- Desktop bundles and sample demo. Historical compatibility is separate from later guarded releases.
