#!/bin/sh
set -eu
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
version=$(tr -d '\r' < extension/manifest.json | sed -n 's/^ *"version": "\([0-9.]*\)",*$/\1/p')
test -n "$version"
tar -xzf "dist/$version/Music-Deck-$version-Linux.tar.gz" -C "$work"
cp build/bundles/linux_test "$work/test"
chmod +x "$work/test"
DECK_ARCHIVE="$work/Music Deck" "$work/test" -test.v -test.timeout=40s
