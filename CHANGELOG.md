# Changelog

Only dated/versioned entries describe releases. The Unreleased section contains candidate changes that still require review, exact-head CI and supported-device qualification.

## [Unreleased]

### Maintenance and recovery

- Separate opt-in community preview discovery, guided setup recovery and capped reconnect retries.
- Session-scoped player selection, safer Resume confirmation, and optional exact-position restoration when YouTube Music itself restores the same paused entry.
- Native bridge single-owner lease prevents competing Chrome profiles from replacing the active endpoint (candidate).

### Discovery and playback

- Session-only sleep timer with capability and source checks.
- Explicit current-song like/unlike and radio confirmation.
- Bounded catalog search over the numeric shortcut, loaded result add-to-queue, and visible library collection navigation.
- Active synchronized lyric line, and separately opted-in session-only recent song replay.

### Personalization and providers

- Per-panel Standard, Compact, Full player, Landscape and Artwork layouts; configurable controls, artwork gesture, contrast-checked accents and optional screen wake lock.
- Shared provider interface with an optional YouTube video adapter and an explicit provider chooser. Other providers evaluated, not supported.

### Engineering

- Security review and dependency update configurations, visual comparison artifacts, maintained release notes and issue templates.
- Physical device qualification and Store/signing remain release gates, not claims of completed publication.

## [1.1.0] - 2026-12-23 (unsigned community preview)

- Guided desktop installer, connection check/repair, update discovery, guarded PhoneBox Agent 0.13.0 settings operations.
- Native background Resume with player/queue controls, redacted diagnostics and a tested Windows x64 + Chrome + paired Android community preview.
- Chrome Web Store publishing and signed/notarized stable archives are not part of this unsigned preview.

## [1.0.0] - 2026-12-12

- First Music Deck source release with YouTube Music now-playing metadata, playback controls and loaded queue management via the Chrome extension, native bridge and paired PhoneBox widget.
- Desktop bundles and sample demo. Historical compatibility is separate from later guarded releases.
