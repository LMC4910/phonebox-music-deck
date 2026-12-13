#!/bin/bash
# Use a private keychain on the ephemeral release runner.
set -euo pipefail
: "${MACOS_P12_BASE64:?}" "${MACOS_P12_PASSWORD:?}" "${APPLE_ID:?}" "${APPLE_TEAM_ID:?}" "${APPLE_APP_PASSWORD:?}"
work=$(mktemp -d "$RUNNER_TEMP/music-deck.XXXXXXXX")
keychain="$work/signing.keychain-db"
password=$(openssl rand -hex 24)
cleanup() {
  security delete-keychain "$keychain" || true
  rm -f "$work/publisher.p12"
}
trap cleanup EXIT
printf '%s' "$MACOS_P12_BASE64" | base64 -D > "$work/publisher.p12"
security create-keychain -p "$password" "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$work/publisher.p12" -k "$keychain" -P "$MACOS_P12_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
identity=$(security find-identity -v -p codesigning "$keychain" | awk -v team="($APPLE_TEAM_ID)" '/Developer ID Application:/ && index($0,team){print $2}')
[[ "$identity" =~ ^[0-9A-Fa-f]{40}$ ]] || { echo 'Expected one Developer ID Application identity for this team'; exit 1; }
archive=(dist/*-macOS.zip)
unzip -q "${archive[0]}" -d "$work"
for arch in amd64 arm64; do
  exe="$work/Music Deck/bin/MusicDeck-$arch"
  codesign --force --timestamp --options runtime --keychain "$keychain" --sign "$identity" "$exe"
  codesign --verify --strict --verbose=2 "$exe"
done
mkdir signed
output="$PWD/signed/$(basename "${archive[0]}")"
(cd "$work" && zip -qr "$output" 'Music Deck')
xcrun notarytool submit "$output" --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" \
  --password "$APPLE_APP_PASSWORD" --wait --timeout 30m --output-format json > "$work/notary.json"
jq -e '.status == "Accepted"' "$work/notary.json"
