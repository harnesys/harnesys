---
title: "Desktop app"
description: "Download platforms, first launch behavior, the bundled host sidecar, auto-updates, data locations, and resetting the desktop app."
order: 2
---

# Desktop app

## Downloads and platforms

The desktop app is a Tauri 2 shell around the WebUI build. Release workflow assets are named:

| Platform | Installers / updates | Release assets |
| --- | --- | --- |
| macOS (Apple Silicon) | DMG, app updater archive | `Harnesys_aarch64.dmg`, `Harnesys_aarch64.app.tar.gz` + `.sig` |
| macOS (Intel) | DMG, app updater archive | `Harnesys_x64.dmg`, `Harnesys_x64.app.tar.gz` + `.sig` |
| Windows x64 / arm64 | NSIS installer + updater signature | `Harnesys_x64-setup.exe` + `.sig`, `Harnesys_arm64-setup.exe` + `.sig` |
| Linux x86_64 | AppImage (updater), deb package | `Harnesys_amd64.AppImage` + `.sig`, `Harnesys_amd64.deb` |

Minimum macOS version is 13.0. Builds are produced for `aarch64-apple-darwin`,
`x86_64-apple-darwin`, `x86_64-pc-windows-msvc`, `aarch64-pc-windows-msvc`, and
`x86_64-unknown-linux-gnu`. The app bundles `harnesys-host` and `harnesys-rg` as sidecars and
ships `apps/server/assets` plus built add-ons as resources.

## First launch on macOS

Open the DMG and drag **Harnesys** to Applications. The DMG window is 660×400 with the app at
(180, 170) and the Applications folder at (480, 170). The window uses an overlay title bar with
hidden title and traffic lights at (14, 20).

On launch:

1. The main window starts hidden and the app creates the menu-bar tray icon.
2. The app checks whether something already listens on the host port with a 300 ms TCP connect.
   If the port is already occupied (a dev host, a CLI-managed host, or another sidecar), it
   reuses it and does not spawn its own.
3. Otherwise it starts the bundled `harnesys-host` sidecar with `SERVER_HOST=127.0.0.1`,
   `SERVER_PORT` defaulting to `47474`, and the bundled resource assets path
   (`HARNESYS_BUNDLED_ASSETS`).
4. The app probes `GET /health/live` every 200 ms until it returns HTTP 200 or 10 seconds pass,
   then shows the main window and requests user attention. If the host never answers, the window
   still appears after the wait and the UI shows **Cannot reach the Harnesys service** with a
   **Retry** button and the captured sidecar log tail.
5. If launched with `--minimized` (the autostart plugin passes this argument), the window stays
   hidden and the app lives in the tray.

Closing the main window hides it instead of quitting; the host sidecar keeps running. Quit from
the tray menu **Quit Harnesys** to stop the app (which kills the sidecar). Clicking the dock icon
on macOS reopens the main window. Window size is saved to `window-state.json` under the Tauri app
config directory (`com.mikestotik.harnesys`) and clamped to the current monitor's work area and a
320×240 minimum.

The tray menu contains **Open Harnesys**, an **Agents** submenu grouped by organization (with
each agent's name and role), **Toggle Developer Tools**, and **Quit Harnesys**. Selecting an
agent opens (or focuses) a separate agent window (420×680, minimum 320×380) whose session comes
from the main window; the window's **Open Harnesys** button focuses the main window. Autostart is
handled by the Tauri autostart plugin (`LaunchAgent` on macOS).

## Windows window chrome

On Windows the main window and agent windows are frameless (`decorations: false` at startup, and
again when an agent window is built). The WebUI draws minimize, maximize/restore, and close on the
right of the page header; those buttons call the Tauri window APIs. macOS keeps the overlay title
bar and traffic lights described above.

The first time the UI connects, it shows the License Agreement, owner account creation (loopback
only), and then the organization onboarding described in [Quick start](/start/quickstart/).

## How the sidecar runs

- The sidecar is the same `harnesys-host` process used by server installs, compiled from
  `apps/server/src/main.ts`. It serves the API on loopback and stores all state under the host
  data home; the desktop shell itself does not proxy API calls.
- It inherits the desktop process environment; `SERVER_PORT` changes the sidecar port and the
  window target (`host_port()` reads `SERVER_PORT`, falling back to `47474`). `HARNESYS_HOME`
  overrides the data directory.
- The WebUI is compiled into the app (`frontendDist: ../../webui/dist`); service worker
  registration is skipped inside the Tauri shell.
- In debug builds, Developer Tools can be auto-opened with `HARNESYS_DEVTOOLS=1` (default is
  opt-in to avoid WebKit inspector stalls). `bun run dev:desktop` starts the API on the dev port,
  prepares the sidecar binary, and runs `tauri dev` with `CLIENT_HOST_ORIGIN` pointed at it.
- The host sidecar is killed on app exit and by the updater's `stop_host` command before
  installing an update.
- Sidecar stdout/stderr and exit/start errors are appended to `host-sidecar.log` in the OS app
  log directory for `com.mikestotik.harnesys` (macOS: `~/Library/Logs/com.mikestotik.harnesys/host-sidecar.log`;
  Linux under `$XDG_DATA_HOME/com.mikestotik.harnesys/logs/`; Windows under
  `%LOCALAPPDATA%\com.mikestotik.harnesys\logs\`). The file starts fresh on each sidecar start.
  The unreachable screen and **Settings → Updates → Host log** show the log path and the last
  16 KiB of output.

## Auto-updates

The desktop app uses the Tauri updater plugin:

- **Endpoint:** `https://github.com/harnesys/harnesys/releases/latest/download/latest.json`.
- **Signature:** updates are verified with the updater public key embedded in
  `tauri.conf.json`; release artifacts are signed with `TAURI_SIGNING_PRIVATE_KEY` (or
  `keys/updater.key` during local builds). Builds without a signing key disable updater artifacts.
- **Platforms in `latest.json`:** `darwin-aarch64`, `darwin-x86_64`, `windows-x86_64`,
  `windows-aarch64`, and `linux-x86_64` (AppImage). The `.deb` is published without an updater
  entry in `latest.json`.
- **Startup check:** on app start, the app loads its version and — when **Auto update** is on
  (default; stored in `localStorage` under `harnesys.app-update.auto`) — checks for a newer
  release. When available, a persistent toast shows the update preview; installing always asks.
- **Install:** **Settings → Updates** shows the current version, release notes, update card,
  **Update** button, progress while downloading, then **Restart to update**. The store calls
  `stop_host` first so the sidecar binary can be replaced, downloads and installs through the
  updater plugin, and keeps the status `ready` until **Restart to update** relaunches the app
  with `@tauri-apps/plugin-process`.
- **Offline/errors:** a failed check shows the error next to **Check for updates**; no update
  shows **You are on the latest version**.

Server and Docker installs do not use this updater; they show release information and update
outside the app. See [Updates](/install/updates/).

## Data directory

- **Host data:** `HARNESYS_HOME` if set, otherwise `~/.harnesys` (on all platforms, from the
  user home directory). This contains `config.json`, `machine.json`, `identity.db`,
  `machine.db`, `orgs/<orgId>/org.db`, `data/orgs/<orgId>/sources/Workspace`, `skills/`,
  `nodes/`, `marketplaces/`, `master.key`, `push-vapid.json`, `logs/`, and runtime sockets.
- **App config:** `window-state.json` lives in the Tauri app config directory
  (`com.mikestotik.harnesys`).
- **Bundled resources:** `Contents/Resources/assets` (macOS) or the platform resource directory
  contains the server assets and add-ons; the host only uses them as a bundled-assets source, not
  as the data directory.

Vault entries encrypted on one machine need the same `master.key` (or `HARNESYS_MASTER_KEY`) to
decrypt elsewhere. Back up data with [Backup and restore](/install/backup/).

## Uninstall and reset

Uninstalling the desktop application removes the app bundle/binaries but does not remove your
data home or window state. To fully reset:

1. Quit Harnesys from the tray so the sidecar stops.
2. Back up anything you need: export organization archives from **Settings → General → Backup &
   restore** before deleting files, or copy the whole `~/.harnesys` directory while the host is
   stopped.
3. Delete the data home (`~/.harnesys` or your `HARNESYS_HOME`) and the Tauri app config
   directory containing `window-state.json`.
4. Remove the app (drag out of Applications on macOS, uninstall from Settings/Start on Windows,
   remove the AppImage/deb package on Linux) and, if desired, the autostart entry created by the
   autostart plugin.

Deleting the data home deletes all organizations, users, sessions, workspaces, vault secrets,
and the master key. Without the master key, old backups still open the database but encrypted
secrets cannot be decrypted.
