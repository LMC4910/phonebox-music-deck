# Publishing Music Deck

## Chrome Web Store

1. Build with `python bundle.py` and check with `python tests/release_check.py`. The upload is `build/webstore/Music-Deck-2.0.0-Chrome.zip`. In Actions, extract the **chrome-web-store** artifact first. Only the inner ZIP goes to Google.
2. Use the project's registered developer account and [Google's submission process](https://developer.chrome.com/docs/webstore/publish). Use [music-deck.png](music-deck.png) and [tile.png](tile.png) for the screenshot and small promotional tile. Regenerate both in `build/store-art` with `node release/store-art.cjs` after installing the [browser test tools](../CONTRIBUTING.md#browser-checks).
3. Link the [privacy notice](../docs/privacy.md) from the published repository. Review the listing text, permissions, data disclosures and distribution settings against the actual build before submitting. Use deferred publication if you need to coordinate review with the desktop release.
4. Set the GitHub Actions repository variable `MUSIC_DECK_STORE_ID` to the assigned 32-letter item ID. Test the new desktop build with that ID and a clean Chrome profile. Existing unpacked installations retain their path-based origin. New installations authorize only the store ID when configured. Do not ask an existing user to install both copies.

### Listing copy

Control YouTube Music on your computer from a paired PhoneBox screen. Browse the queue, play next, adjust volume, seek through a song and resume playback without switching desktop windows. Audio stays on your computer.

Requires Google Chrome, PhoneBox Agent and the Music Deck desktop bundle for Windows, macOS or Linux. Install the desktop companion from https://github.com/LMC4910/phonebox-music-deck/releases and approve the extension in your YouTube Music profile. A YouTube Music web app is optional.

### Single purpose and permissions

The extension connects the explicitly selected YouTube Music or optional YouTube watch-page player to your paired PhoneBox controller.

| Permission | Reason |
| --- | --- |
| Storage | Keep local preferences, cached update information and transient connection state |
| Native messaging | Connect to the local desktop bridge for PhoneBox controls and setup checks |
| Scripting and music.youtube.com | Read the player and queue, dispatch user actions and reconnect to an already open player |
| Alarms | Implement the explicit session-bound sleep timer without a persistent service |
| Optional www.youtube.com host access | Only with user approval, control the identifiable watch-page video; no queue/library access |
| i.ytimg.com and lh3.googleusercontent.com | Retrieve public artwork for the phone display |

The extension contains its own scripts. GitHub returns release metadata. No executable code is loaded from the release API. For reviewer testing, provide the matching desktop build and [setup instructions](../docs/guide.md#guided-setup-in-v110).

## Unsigned community previews

The [v2.0.0 community preview](https://github.com/LMC4910/phonebox-music-deck/releases/tag/community-v2.0.0) was published on December 24, 2026 after maintainer-reported qualification. For the next community release, use the exact CI-tested Windows archive and a checksum containing only the attached Windows ZIP. Reserve the matching `community-vX.Y.Z` tag name in a GitHub draft (not a public tag/release). Keep the signed `v2.0.0` tag lane untouched. The draft must identify the exact archive-producing commit; after the [paired-device checks](../docs/recovery-qualification.md) pass and the maintainer explicitly approves publication, ensure that commit is on main before publishing. If code changes during qualification, rebuild and retest rather than reusing old assets. Do not mark an unsigned release as latest stable.

## Desktop signing

Use GitHub Actions secrets. Never commit certificate files or paste passwords into an issue or pull request.

| Secret | Contents |
| --- | --- |
| `WINDOWS_PFX_BASE64`, `WINDOWS_PFX_PASSWORD` | Base64-encoded Windows publisher PFX with its private key and the import password |
| `MACOS_P12_BASE64`, `MACOS_P12_PASSWORD` | Base64-encoded Developer ID Application identity and its import password |
| `APPLE_ID`, `APPLE_TEAM_ID`, `APPLE_APP_PASSWORD` | Apple ID, team identifier and app-specific password for notarization |

This workflow expects exportable identities. If the Windows issuer requires a hardware token or cloud signing, use its supported signing integration in place of the PFX step. Restrict version tag creation to trusted maintainers. Review changes to workflows and signing scripts before tagging.

The tag workflow signs and timestamps both Windows binaries with [SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool), verifies them, signs both Mac binaries with the hardened runtime and submits the Mac archive to [Apple notarization](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow). It requires an Accepted response. The ZIP does not have a stapled ticket. Test a quarantined download on a Mac with network access.

## Release checks

Before pushing a release tag, confirm store approval, update the versioned download links and signing status in the README, and follow [the release steps](../CONTRIBUTING.md#publishing-a-release). Verify a fresh installation and an upgrade with a paired phone. Check that the page, shortcut, saved port and Chrome profile are preserved. Use the installer's connection test with a real player.

Pull request artifacts are unsigned. Only a matching tag push runs the signing steps. The final release job takes the signed archives from the native tests, preserves the tested Linux archive and regenerates SHA-256 checksums before uploading. Missing release credentials or a failed signature check stop publication.

Before proposing a PhoneBox catalog listing, verify install, repair, upgrade and uninstall on the exact Agent release and platform you plan to list. Start paired testing with Verify, then try Play next on a disposable queue and compare the resulting order in desktop YouTube Music and the phone panel. Only add verified versions to the installer allowlist and catalog row.
