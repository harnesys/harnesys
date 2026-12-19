#!/usr/bin/env bash
# Regenerates the macOS DMG background (dmg/background.png) from
# apps/desktop/src-tauri/dmg/render-background.swift.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
dmg="$root/apps/desktop/src-tauri/dmg"
swift "$dmg/render-background.swift" "$dmg/background.png"
