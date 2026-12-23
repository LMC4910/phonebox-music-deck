# Contributing to Music Deck

Small, reproducible fixes are welcome. For a change to the PhoneBox protocol, native installation or queue selection, start by describing the current behavior and the failure you can reproduce.

## Source map

| Path | Responsibility |
| --- | --- |
| `extension/provider.js`, `extension/queue-page.js` | Read YouTube Music state, match queue entries and confirm player actions |
| `extension/worker.js`, `extension/content.js` | Discover players, exchange snapshots and dispatch commands |
| `extension/protocol.js` | Encode and validate numeric commands shared by Chrome and the widget |
| `extension/setup.html`, `extension/setup.js` | Chrome popup and settings |
| `widget/template.html`, `widget/app.js` | Phone layout and interaction logic |
| `preview/mock.js` | Simulated player used only by the standalone demo |
| `main.go`, `install.go`, `agent.go` | Installer, PhoneBox configuration and verification |
| `native.go`, `launch.go`, `platform_*.go` | Native messaging, local command delivery and platform launchers |
| `build.py`, `bundle.py` | Generate HTML and build desktop archives |

The bundled installer and Chrome repair check the running Agent's `/api/info` version before accessing its internal settings, and check again before saving. The exact allowlist is Agent **0.13.0**, validated against the real Linux x64 settings API in an isolated test. Paired Windows/Android validation is still required before release. Do not downgrade to 0.11.0: upstream fixed a local permissions issue in 0.11.8. Before expanding it, verify install, upgrade, repair, refresh, queue control and uninstall on a paired test setup. A newer Agent version is not implicitly supported. The guard also protects the Verify shortcut call. Normal playback snapshots use the stable push API.

The Python and C# bridge files in `bridge/`, `deck.py` and `phonebox.py` support legacy tests. The current desktop bundles use the Go bridge. For installation, use the scripts in a freshly built archive.

## Development loop

Use Python 3.12, Go 1.26.12 or a newer security patch and Node.js 22. On systems where Python is called `python3`, substitute that command below. The project has no runtime npm dependencies.

1. Edit the source files in the table.
2. Run `python build.py` to regenerate `widget/music-deck.html` and `preview/music-deck-demo.html`. Include the generated HTML with changes to its inputs. The Go executable embeds these sources at build time, including the live widget.
3. Open `preview/music-deck-demo.html` in a browser to try the widget with sample data. The demo can run without Chrome extension permissions or a live PhoneBox instance.
4. Run the relevant checks before opening a pull request.

```sh
python build.py
go test -count=1 .
node --test tests/*.test.cjs
python -m unittest discover -s tests
```

## Browser checks

The browser scripts use Playwright Core with Chromium. Install the optional tools in a development checkout. You can also set `PLAYWRIGHT_CORE` to an existing module path and `PLAYWRIGHT_BROWSERS_PATH` to its browser cache.

```sh
npm install --no-save --package-lock=false playwright-core
npx playwright-core install chromium
node tests/setup_browser.cjs
node tests/installer_browser.cjs
node tests/widget_browser.cjs
node tests/queue_browser.cjs
node tests/artwork_browser.cjs
node tests/recovery_browser.cjs
```

These checks use simulated settings, player data or network endpoints. The recovery test uses a disposable browser profile. For a visual change, attach portrait and landscape screenshots with demo data and describe any behavior you could only verify on a physical device.

## Packaging checks

```sh
python bundle.py
python tests/release_check.py
```

The release check compares the archives with the local build, including embedded assets, architectures, launcher arguments, Unix permissions and SHA-256 hashes. It does not authenticate the publisher.

- On Windows, run `node tests/stream_worker.cjs --bundle` to exercise the packaged sender and bridge with a test endpoint.
- On Linux, run `python3 tests/linux_bundle.py` to install, verify and remove the extracted bundle in a temporary profile.
- For a live check, follow the [installation guide](README.md#installation). Installing changes the local PhoneBox configuration. Verify sends only a refresh. Resume can start audible playback.

## Continuous integration

The [CI and release workflow](https://github.com/LMC4910/phonebox-music-deck/actions/workflows/ci.yml) runs on pull requests, pushes to `main` and version tags. Use **Run workflow** to check a branch without publishing. Download `desktop-bundles` from a run for up to seven days. Check that all jobs passed before using those packages.

The workflow checks generated HTML, runs the Python, Node.js and Chromium tests, and builds all three archives once. It checks both architectures and exercises the packaged Linux and macOS installers and Windows command stream with temporary profiles and simulated services. Live PhoneBox pairing, Chrome approval and playback still require manual testing.

## Publishing a release

For v1.1.0 and later, follow the [publisher checklist](release/README.md) before tagging. Pull requests produce unsigned test builds and a separate Chrome Web Store upload. Release tags require the published store ID and signing credentials.

1. Choose the next three-part version. Update `extension/manifest.json` and the version, download links and build instructions in `README.md`. Merge the changes into `main` and check the workflow results.
2. From the tested commit on `main`, push a new annotated tag. For example, for version `1.0.1` run `git tag -a v1.0.1 -m "Music Deck for PhoneBox 1.0.1"` and `git push origin v1.0.1`. **Pushing that tag authorizes publication.**
3. Check the release run and the public downloads. Only a tag push can publish. The tag must match the manifest and point to a commit on `main`. All checks must pass before the release job uploads the tested archives and checksums to a draft. It compares GitHub’s SHA-256 digests with all four local files before making the release public.

If verification fails after uploading, inspect the draft and workflow logs. Resolve the cause and remove the unpublished draft before retrying the job. Leave published versions and their tags intact.

## Pull requests

Explain the user-visible change and list the checks you ran. Add a regression test for bug fixes when possible. In particular, check that stale commands cannot select a different song, repeated Resume requests reuse one player, and the current marker stays on the correct queue entry.

Keep desktop registration files, local settings, private player snapshots, browser profiles and compiled binaries out of commits. Use mock track names in reports and remove any account details from logs.
