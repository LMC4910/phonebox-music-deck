# Music Deck roadmap

**Current public download:** [v2.0.0 Windows x64 community preview](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v2.0.0), qualified by the maintainer on Agent 0.13.0 with Chrome and paired Android. [v1.1.0](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v1.1.0) remains available and is the previous catalog listing.

**Shipped:** v2.0.0 is the cumulative release of the 16-PR roadmap stack plus [release preparation](https://github.com/LMC4910/phonebox-music-deck/pull/30) and [mobile UI refresh](https://github.com/LMC4910/phonebox-music-deck/pull/31). Intermediate versions were engineering milestones, not separate releases. See the [changelog](CHANGELOG.md) and [qualification record](docs/recovery-qualification.md).

## Milestone status

| Milestone | Implementation | Pull requests | Release / verification |
| --- | --- | --- | --- |
| [v1.1.0 · Installation and onboarding](https://github.com/LMC4910/phonebox-music-deck/issues/1) | Guided installer, repair, update checks, exact Agent guard | [#7](https://github.com/LMC4910/phonebox-music-deck/pull/7), [#8](https://github.com/LMC4910/phonebox-music-deck/pull/8), [#9](https://github.com/LMC4910/phonebox-music-deck/pull/9), [#13](https://github.com/LMC4910/phonebox-music-deck/pull/13), [#15](https://github.com/LMC4910/phonebox-music-deck/pull/15) | v1.1.0 community preview published; Store and signing pending |
| v1.1.1 · Maintenance | Opt-in newer preview discovery and setup failure recovery | [#13](https://github.com/LMC4910/phonebox-music-deck/pull/13) | Shipped in v2.0.0 |
| [v1.2.0 · Playback reliability](https://github.com/LMC4910/phonebox-music-deck/issues/2) | Retry backoff, safe Resume, worker recovery, exact-position checkpoint and profile isolation | [#14](https://github.com/LMC4910/phonebox-music-deck/pull/14), [#15](https://github.com/LMC4910/phonebox-music-deck/pull/15), [#17](https://github.com/LMC4910/phonebox-music-deck/pull/17), [#18](https://github.com/LMC4910/phonebox-music-deck/pull/18), [#19](https://github.com/LMC4910/phonebox-music-deck/pull/19), [#28](https://github.com/LMC4910/phonebox-music-deck/pull/28) | Shipped; maintainer-reported physical pass |
| [v1.3.0 · Discovery and playback](https://github.com/LMC4910/phonebox-music-deck/issues/3) | Sleep timer, like/radio, catalog search/add, library, synchronized lyrics and optional recent tracks | [#20](https://github.com/LMC4910/phonebox-music-deck/pull/20), [#21](https://github.com/LMC4910/phonebox-music-deck/pull/21), [#22](https://github.com/LMC4910/phonebox-music-deck/pull/22), [#23](https://github.com/LMC4910/phonebox-music-deck/pull/23), [#24](https://github.com/LMC4910/phonebox-music-deck/pull/24), [#25](https://github.com/LMC4910/phonebox-music-deck/pull/25) | Shipped; maintainer-reported paired-device pass |
| [v1.4.0 · Personalization](https://github.com/LMC4910/phonebox-music-deck/issues/4) | Five per-panel layouts, controls, accents, gestures, wake lock | [#26](https://github.com/LMC4910/phonebox-music-deck/pull/26) | Shipped; maintainer-reported paired-device pass |
| [v2.0.0 · Multiple music providers](https://github.com/LMC4910/phonebox-music-deck/issues/5) | Shared adapter, YouTube Music and opt-in YouTube watch-page control | [#27](https://github.com/LMC4910/phonebox-music-deck/pull/27) | Shipped; maintainer-reported paired-device pass |
| [Engineering and release quality](https://github.com/LMC4910/phonebox-music-deck/issues/6) | Exclusive bridge ownership, changelog, upgrade fixture, visual checks, Dependabot, security scanning, issue templates | [#28](https://github.com/LMC4910/phonebox-music-deck/pull/28), [#29](https://github.com/LMC4910/phonebox-music-deck/pull/29) | Shipped; Store/signing remains separate |

## v2.0.0 acceptance

- [x] Merged all sixteen roadmap PRs plus #30 and #31; final source tree matches the physically tested candidate.
- [x] Candidate passed 143 JavaScript and 10 Python tests, Chromium, Windows, Linux and macOS archive checks, Go vulnerability scanning and both CodeQL checks. [CI](https://github.com/LMC4910/phonebox-music-deck/actions/runs/51596385508) · [Security](https://github.com/LMC4910/phonebox-music-deck/actions/runs/51596385745).
- [x] Verified exact tested Windows archive SHA-256 and source tree; [release evidence](docs/recovery-qualification.md).
- [x] Maintainer reported the Windows x64 + Chrome + paired Android checklist passed on Agent 0.13.0 and approved publication on December 24, 2026.
- [x] Published [unsigned community v2.0.0](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v2.0.0); v1.1.0 retained. No historical milestone tags were invented.
- [ ] Native Linux/macOS and ARM64 physical qualification, Chrome Web Store approval, signing and notarization remain separate gates for a stable distribution.
- [ ] Keep required checks in the active branch ruleset; owner approved a release-specific review bypass without changing repository rules.

## Future work

- Evaluate compatibility against new PhoneBox Agent releases before changing the exact allowlist.
- Fix genuine live-player and paired-device failures discovered during qualification.
- Consider additional providers only when their controls and identity can be safely verified. [Provider evaluation](docs/provider-evaluation.md) documents Spotify, Apple Music Web, SoundCloud and local desktop sessions; they are not implemented.
- Keep the [release review checklist](docs/release-review.md) current. Report reproducible problems via [GitHub issues](https://github.com/LMC4910/phonebox-music-deck/issues/new).

The older [v1.0.0 release](https://github.com/LMC4910/phonebox-music-deck/releases/tag/v1.0.0) predates the exact Agent guard and is historical. Do not downgrade PhoneBox to use it.
