# Music Deck roadmap

**Current public download:** [v1.1.0 Windows x64 community preview](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v1.1.0), [listed in the PhoneBox community catalog](https://github.com/ersinkoc/phonebox/blob/main/docs/COMMUNITY-ADDONS.md) and qualified on Agent 0.13.0 with Chrome and paired Android.

**Next:** v2.0.0 is a cumulative release candidate covering the merged 16-PR roadmap stack, not a released or device-qualified build. Intermediate versions were engineering milestones, not separately published releases. The [changelog](CHANGELOG.md) and [candidate qualification checklist](docs/recovery-qualification.md) record what is ready and what remains.

## Milestone status

| Milestone | Implementation | Pull requests | Release / verification |
| --- | --- | --- | --- |
| [v1.1.0 · Installation and onboarding](https://github.com/LMC4910/phonebox-music-deck/issues/1) | Guided installer, repair, update checks, exact Agent guard | [#7](https://github.com/LMC4910/phonebox-music-deck/pull/7), [#8](https://github.com/LMC4910/phonebox-music-deck/pull/8), [#9](https://github.com/LMC4910/phonebox-music-deck/pull/9), [#13](https://github.com/LMC4910/phonebox-music-deck/pull/13), [#15](https://github.com/LMC4910/phonebox-music-deck/pull/15) | v1.1.0 community preview published; Store and signing pending |
| v1.1.1 · Maintenance | Opt-in newer preview discovery and setup failure recovery | [#13](https://github.com/LMC4910/phonebox-music-deck/pull/13) | Merged into cumulative v2 candidate |
| [v1.2.0 · Playback reliability](https://github.com/LMC4910/phonebox-music-deck/issues/2) | Retry backoff, safe Resume, worker recovery, exact-position checkpoint and profile isolation | [#14](https://github.com/LMC4910/phonebox-music-deck/pull/14), [#15](https://github.com/LMC4910/phonebox-music-deck/pull/15), [#17](https://github.com/LMC4910/phonebox-music-deck/pull/17), [#18](https://github.com/LMC4910/phonebox-music-deck/pull/18), [#19](https://github.com/LMC4910/phonebox-music-deck/pull/19), [#28](https://github.com/LMC4910/phonebox-music-deck/pull/28) | Merged; physical recovery pending |
| [v1.3.0 · Discovery and playback](https://github.com/LMC4910/phonebox-music-deck/issues/3) | Sleep timer, like/radio, catalog search/add, library, synchronized lyrics and optional recent tracks | [#20](https://github.com/LMC4910/phonebox-music-deck/pull/20), [#21](https://github.com/LMC4910/phonebox-music-deck/pull/21), [#22](https://github.com/LMC4910/phonebox-music-deck/pull/22), [#23](https://github.com/LMC4910/phonebox-music-deck/pull/23), [#24](https://github.com/LMC4910/phonebox-music-deck/pull/24), [#25](https://github.com/LMC4910/phonebox-music-deck/pull/25) | Merged; live account and paired-panel tests pending |
| [v1.4.0 · Personalization](https://github.com/LMC4910/phonebox-music-deck/issues/4) | Five per-panel layouts, controls, accents, gestures, wake lock | [#26](https://github.com/LMC4910/phonebox-music-deck/pull/26) | Merged; physical sizes/orientations pending |
| [v2.0.0 · Multiple music providers](https://github.com/LMC4910/phonebox-music-deck/issues/5) | Shared adapter, YouTube Music and opt-in YouTube watch-page control | [#27](https://github.com/LMC4910/phonebox-music-deck/pull/27) | Merged; two-provider switching pending |
| [Engineering and release quality](https://github.com/LMC4910/phonebox-music-deck/issues/6) | Exclusive bridge ownership, changelog, upgrade fixture, visual checks, Dependabot, security scanning, issue templates | [#28](https://github.com/LMC4910/phonebox-music-deck/pull/28), [#29](https://github.com/LMC4910/phonebox-music-deck/pull/29) | Merged; release and repository checks remain |

## Candidate acceptance

- [x] Merged all sixteen roadmap PRs. The final merged product tree matches the tested final stack.
- [x] Final stack passed 142 JavaScript, 10 Python, Chromium, Windows, Linux, Go vulnerability scanning, and both CodeQL checks; macOS archive job was cancelled. [CI](https://github.com/LMC4910/phonebox-music-deck/actions/runs/51455967233) · [Security](https://github.com/LMC4910/phonebox-music-deck/actions/runs/51455967258).
- [ ] Verify the exact versioned candidate build and its Windows archive checksum.
- [ ] Qualify install, Verify, repair, upgrade and uninstall, then run [all functional paired-device cases](docs/recovery-qualification.md) on Windows x64, Chrome, paired Android and Agent 0.13.0. Record exact candidate commit, archive hash and versions.
- [ ] Publish an unsigned community prerelease only after qualification and maintainer approval; retain the existing qualified release until then. Do not invent historical tags for versions that were not released.
- [ ] Confirm relevant required checks in the active main ruleset before future merges. Native Linux/macOS and ARM64 hardware qualification, Chrome Web Store approval, signing and notarization remain separate gates for a stable release.

## Future work

- Evaluate compatibility against new PhoneBox Agent releases before changing the exact allowlist.
- Fix genuine live-player and paired-device failures discovered during qualification.
- Consider additional providers only when their controls and identity can be safely verified. [Provider evaluation](docs/provider-evaluation.md) documents Spotify, Apple Music Web, SoundCloud and local desktop sessions; they are not implemented.
- Keep the [release review checklist](docs/release-review.md) current. Report reproducible problems via [GitHub issues](https://github.com/LMC4910/phonebox-music-deck/issues/new).

The older [v1.0.0 release](https://github.com/LMC4910/phonebox-music-deck/releases/tag/v1.0.0) predates the exact Agent guard and is historical. Do not downgrade PhoneBox to use it.
