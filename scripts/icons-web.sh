#!/usr/bin/env bash
# Regenerates the PWA icons in apps/webui/public from the SVG sources:
#   icon.svg           -> web-app-manifest-{192,512}.png (tile on a transparent margin)
#   icon-maskable.svg  -> web-app-manifest-{192,512}-maskable.png, apple-touch-icon.png
#                        (full-bleed background, glyph inside the maskable safe zone)
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
public="$root/apps/webui/public"
desktop="$root/apps/desktop"
tauri_cli="./node_modules/.bin/tauri"

tmp="$(mktemp -d "${TMPDIR:-/tmp}/Harnesys.pwa.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

(cd "$desktop" && $tauri_cli icon "$public/icon.svg" --output "$tmp/any") >/dev/null 2>&1
(cd "$desktop" && $tauri_cli icon "$public/icon-maskable.svg" --output "$tmp/maskable") >/dev/null 2>&1

sips -z 512 512 "$tmp/any/icon.png" --out "$public/web-app-manifest-512x512.png" >/dev/null
sips -z 192 192 "$tmp/any/icon.png" --out "$public/web-app-manifest-192x192.png" >/dev/null
sips -z 512 512 "$tmp/maskable/icon.png" --out "$public/web-app-manifest-512x512-maskable.png" >/dev/null
sips -z 192 192 "$tmp/maskable/icon.png" --out "$public/web-app-manifest-192x192-maskable.png" >/dev/null
sips -z 180 180 "$tmp/maskable/icon.png" --out "$public/apple-touch-icon.png" >/dev/null

echo "wrote $public/web-app-manifest-*.png, $public/apple-touch-icon.png"
