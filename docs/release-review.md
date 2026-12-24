# Release review checklist for v2.0.0

The 16-PR roadmap stack, #30 and #31 are merged. The maintainer confirmed paired-device qualification and approved the [v2.0.0 unsigned community preview](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v2.0.0). v1.1.0 remains available. For future releases, prepare a private GitHub draft and publish only after qualification and owner approval; keep the signed/Store lane separate.

## Automated quality checks

- The existing CI runs JS/Python fixtures, generated HTML checks, Chromium interaction/layout checks, native Go tests and archive validation on Linux, Windows and macOS. The previous community-v1.1.0 extension manifest fixture is pinned to commit `719232b8e062985e03fb62bf55191446b31adb72` and exercises upgrade while preserving the folder, origin, installed records and unrelated settings. It is not an execution of the historical unsigned archive.
- The candidate security workflow scans Go source for known vulnerabilities (Linux, Windows and macOS build contexts) and CodeQL Go/JavaScript source; the scanner/action versions are pinned. See [Go vulnerability tooling](https://go.dev/security/vuln/) and [GitHub CodeQL](https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/configure-code-scanning/configuring-advanced-setup-for-code-scanning). If GitHub already has default CodeQL setup, the owner should choose one setup rather than enabling conflicting duplicate workflows.
- Dependabot proposes vetted dependency/action updates weekly; it must not automatically merge them. New runtime dependencies still need a measured need and review.
- Chromium records popup/installer/phone layout screenshots as the `ui-review` artifact and compares deterministic restored views. Inspect visual differences across PR artifacts; establish any permanent golden image from the reviewed real CI output, not an unverified mock.
- `CHANGELOG.md` tracks prior releases and Unreleased features. Add an exact version entry before a future stable release tag. The release workflow includes that entry alongside GitHub's generated notes and stops if an exact version entry is missing.
- Issue forms request reproducible evidence and warn against posting private data.

## Owner-only gate

A main-branch ruleset is active. Confirm it requires passing relevant CI, native-platform, and security checks before merging. Do not enable unrestricted auto-merge; handle stacked branches and check names deliberately. Repository settings remain separate from release preparation. See [GitHub required status checks](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-status-checks-to-pass).

Perform the [paired-device qualification](recovery-qualification.md) against the reviewed exact candidate, including an upgrade from the current community preview on a disposable Windows configuration. Archive CI is not proof of native macOS/ARM64/Linux physical support. Verify the final guide and privacy wording match observed behavior. Chrome Web Store submission/approval, certification credentials for Windows signing and Apple notarization, and any stable release remain separate owner-authorized steps in the [publishing checklist](../release/README.md). Never put signing material or store credentials into source control. Optional YouTube host permission, sleep timer and recent-history behavior must be covered in the updated Store disclosure.
