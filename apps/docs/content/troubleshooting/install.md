---
title: "Installation and desktop"
order: 1
description: "Diagnose installer, server boot, desktop sidecar, port conflict, update, and reset failures."
---

# Installation and desktop

Install-time failures fall into three groups: the installer could not fetch or verify the binaries, the host exited during configuration, or the desktop shell cannot reach its local sidecar. Server and Docker layout details are in [Server install](/install/server/), [Docker and Compose](/install/docker/), and [Desktop app](/install/desktop/).

## Installer script failures

`scripts/install.sh` installs `harnesys`, `harnesys-host`, `harnesys-web`, the assets archive, and the WebUI into `${HARNESYS_PREFIX:-$HOME/.local/bin}`. Its errors print as `harnesys: <message>` and exit 1:

| Message | Cause | Fix |
| --- | --- | --- |
| `unsupported OS "<name>" — this installer covers macOS and Linux` | `uname -s` is not `Darwin` or `Linux` | Build from source or use a Linux/macOS host. |
| `unsupported architecture "<arch>" — assets exist for x64 and arm64` | Not `x86_64`/`amd64`/`aarch64`/`arm64` | Build from source on the target. |
| `need curl or wget to download binaries` | Neither downloader is installed | Install `curl` or `wget`. |
| `download failed for <asset>` | The release or asset does not exist (a 404 is normal when no release is published for that version) | Check `HARNESYS_VERSION`, `HARNESYS_REPO`, or use `HARNESYS_LOCAL_DIR`. |
| `checksum mismatch for <asset>` | Downloaded bytes do not match `harnesys-SHA256SUMS` | Retry the download; do not install the mismatched file. |
| `harnesys-SHA256SUMS has no entry for <asset>` / `malformed checksum` | Partial or broken release checksum file | Use a complete release. |
| `missing <file> in HARNESYS_LOCAL_DIR` / `cannot extract ...` / `A ... is malformed: no assets/add-ons/` / `no dist/index.html inside` | Local directory or archive is incomplete | Provide all plain-named binaries plus `harnesys-assets-<os>-<arch>.tar.gz` and `client-dist.tar.gz`. |

After install, if `ssh` or `ssh-keyscan` is missing the installer warns that SSH hosts stay disabled until OpenSSH client is installed. If the install prefix is not on `PATH`, it prints the `export PATH=...` line to add. The script does not replace a currently running host; restart the service after updating binaries. The CLI updater is described in [Updates fail](#updates-fail).

## App does not start

### Host exits during boot

The server validates configuration before serving. Check the process output first; common fatal errors:

- `STORAGE=postgres requires DATABASE_URL; set DATABASE_URL or STORAGE=sqlite` — set both or switch to SQLite.
- `Unknown STORAGE value "<value>"; use postgres, sqlite, or leave it empty` — fix `STORAGE` (case-insensitive, empty selects SQLite unless `DATABASE_URL` is set).
- `Environment variable <NAME> is not defined` — a `${NAME}` placeholder without a default in `application.yml` is unset; set it in the environment.
- `HARNESYS_VAPID_PUBLIC_KEY and HARNESYS_VAPID_PRIVATE_KEY must be set together`, `invalid VAPID key pair from environment`, or an invalid VAPID subject — set both keys as a valid pair, or leave both empty to auto-generate `$HARNESYS_HOME/push-vapid.json`; the subject must be `mailto:` with an address or a non-localhost `https://` URL.
- `Invalid master key length` — `HARNESYS_MASTER_KEY` must decode from base64 to exactly 32 bytes (or leave it empty to use/create `master.key`).
- In the unified image with `HARNESYS_WEB_ENABLED=false`, `deploy/start.sh` exits with `OWNER_PASSWORD is required when HARNESYS_WEB_ENABLED=false: the first owner is created from it at boot (no exec needed)`. Set `OWNER_PASSWORD` on first boot; after a user exists it is ignored.

Storage and runtime state live under `HARNESYS_HOME` (default `~/.harnesys`, `/data` in Docker). If `/data` is not writable by the process, migrations and org writes fail; see [Data paths](/reference/paths/). Bind errors on the listen port appear when `Bun.serve` fails in `app.serve`; the process exits before logging `[server listening]`.

### Desktop window cannot reach the service

On launch the Tauri shell checks whether anything is listening on the host port (default `47474`, or `SERVER_PORT` if set in the desktop process environment). If the port is free it spawns the bundled `harnesys-host` sidecar with `SERVER_HOST=127.0.0.1` and the same `SERVER_PORT`, plus bundled assets (`HARNESYS_BUNDLED_ASSETS`). If something already listens, it does not spawn a sidecar and points the window at that port.

The window waits for `GET /health/live` to return HTTP 200, polling every 200 ms for up to 10 seconds, then shows the main window. The WebUI retries the EULA/status request up to 40 times with a short backoff; if the host still does not answer it shows **Cannot reach the Harnesys service** with a **Retry** button.

Check, in order:

1. Is a Harnesys host already running and healthy on the port (`curl http://127.0.0.1:47474/health/live`)? If something else occupies the port, the shell still reuses it without an identity check, and the window never reaches a Harnesys host. Quit that process or change the port.
2. Is the sidecar failing to start? The **Cannot reach the Harnesys service** screen and **Settings → Updates → Host log** show the last 16 KiB of `host-sidecar.log` and its path (macOS: `~/Library/Logs/com.mikestotik.harnesys/host-sidecar.log`). You can also launch the bundled `harnesys-host` from a terminal with the same `HARNESYS_HOME`. On macOS the data home is `~/.harnesys` unless `HARNESYS_HOME` is set.
3. Is the data home unusable (permissions, read-only disk, wrong ownership)? Fix the directory or point `HARNESYS_HOME` at a writable location.
4. Is the port unavailable? See [Ports in use](#ports-in-use).

Assistant windows are separate Tauri windows opened from the tray; if the main window signs out or its session expires they show the signed-out state and poll for the main window's session every 2 seconds. Sign in again in the main window.

## macOS warnings

- The desktop bundle declares macOS 13.0 as its minimum system version. On older macOS the app cannot launch.
- Release workflows sign the macOS app and updater artifacts when the Apple signing secrets are configured. A locally built or unsigned copy is subject to Gatekeeper; the app has no in-app bypass. Remove quarantine only if you trust the build source, or use an official signed release.
- The app's `Info.plist` enables local networking (`NSAllowsLocalNetworking`), which the WebView needs to reach the loopback sidecar.
- If the host runs but the WebUI reports an unreachable service, this is a port or sidecar problem, not a macOS permission prompt. Allow incoming connections only if you intentionally run a non-loopback host; the desktop sidecar binds `127.0.0.1`.

## Windows window has no native title bar

On Windows the desktop shell starts the main window and agent windows without native decorations. Minimize, maximize/restore, and close are the controls in the page header. If those controls are missing, the WebUI bundle is older than the shell that turned decorations off. macOS still uses the overlay title bar and traffic lights. See [Desktop app](/install/desktop/#windows-window-chrome).

## Ports in use

| Component | Default port | Override |
| --- | --- | --- |
| Host API and WebSocket server | `47474` | `SERVER_PORT` (read by `apps/server/src/config/application.yml`, web upstream, dev scripts, and the desktop shell) |
| Web proxy (SPA + `/api` proxy) | `8080` | `HARNESYS_WEB_PORT` (or legacy `WEB_PORT`) |
| Dev server | `47473` | `DEV_SERVER_PORT` (or `SERVER_PORT`) |
| Dev UI (Vite) | `5173` | `DEV_UI_PORT` |
| Docker Compose web mapping | host `${WEB_PORT:-8080}` → container `8080` | `WEB_PORT` |

Symptoms of an occupied host port:

- **CLI/server install:** the process fails at `Bun.serve` before logging `[server listening]`. Stop the other process or set a free `SERVER_PORT` everywhere the host and proxy read it.
- **Desktop:** the sidecar spawn is skipped because the port answers TCP. If the occupant is a Harnesys host (a CLI-managed host or another dev stand), the window uses that host and its data home. If it is another service, the window times out waiting for `/health/live` and shows the unreachable screen. Find the listener with `lsof -nP -iTCP:47474 -sTCP:LISTEN` (or `:8080` for the web proxy) and stop it.
- **Docker compose:** `WEB_PORT` changes only the published host port; the container still listens on `8080`. A mapping conflict fails container start until the host port is freed.
- **Preview loopback ports:** the desktop/local mode allocates per-session loopback ports for previews and refuses a preview port reserved for the Harnesys server (`Port <port> is reserved for the Harnesys server`). If previews fail with **Dev server unavailable**, check [Deployment and networking](/troubleshooting/deploy/#preview-subdomains).

## Updates fail

### Desktop updates

The updater reads `https://github.com/harnesys/harnesys/releases/latest/download/latest.json`. The **Check for updates** result appears in **Settings → Updates**:

- `No update` state shows **You are on the latest version.**
- A failure sets status `error` and renders the updater error text next to the button. Common causes are no network access to GitHub, a proxy blocking the request, a missing/corrupt `latest.json`, or a build without updater artifacts (locally built without the signing key). A signature mismatch is rejected by the updater; install from an official release asset.
- Download flow stops the host sidecar first (`stop_host`), downloads and installs, then shows **Harnesys <version> is ready** with **Restart to update**. If installation fails, the error is shown in the Updates pane; restart and retry.
- Auto update only checks on startup when **Auto update** is on (stored per webview in `localStorage` under `harnesys.app-update.auto`). Installing always requires clicking **Update**, and restarting requires **Restart**.
- Linux `.deb` installs are not covered by the Tauri updater. Linux AppImage is listed in `latest.json`; Windows uses NSIS, macOS uses the `.app.tar.gz` updater archive.
- Server installs (browser WebUI) cannot self-update: the update card and toast tell you to run `docker compose pull && docker compose up -d` or `harnesys update` on the host. See [Updates](/install/updates/).

### CLI updates (`harnesys update`)

The command compares its own version with the latest GitHub release and updates `harnesys`, `harnesys-host`, `harnesys-web`, `assets/`, and `web/` in the binary directory, verifying all assets against `harnesys-SHA256SUMS`. Exact failures:

| Message | Cause | Fix |
| --- | --- | --- |
| `not a compiled install — run harnesys update from the release binary or set HARNESYS_BIN_DIR` | Running from a script/source checkout without a binary directory | Use the release binary or set `HARNESYS_BIN_DIR` to the directory containing the release binaries. |
| `no harnesys / harnesys-host / harnesys-web found in <dir> — nothing to update` | Binary directory has no updater targets | Point `HARNESYS_BIN_DIR` at the install directory from `install.sh`. |
| `no releases published in <repo> yet` | GitHub returns 404 | Check `--repo` / `HARNESYS_REPO`. |
| `GitHub API error <status> for <repo>` | API rate limit or network/proxy failure | Retry later or use a release download. |
| `cannot reach https://api.github.com: ...` | No network path | Fix DNS/proxy and retry. |
| `no asset "<name>" in the latest release — available: ...` | Release is missing a platform binary, `harnesys-SHA256SUMS`, `harnesys-assets-<os>-<arch>.tar.gz`, or `client-dist.tar.gz` | Use a complete release. |
| `update aborted, binaries untouched: harnesys-SHA256SUMS has no entry for <asset> ...` | Partial checksums file | Use a complete release. |
| `update aborted, binaries untouched: sha256 mismatch for <asset> — download corrupted or tampered` | Checksum mismatch | Retry; the running binaries are left untouched. |
| `systemctl --user restart <unit> failed — restart it manually` | Linux user service restart failed after files were replaced | Restart the unit manually; check `systemctl --user status`. |
| `already on the latest version (<version>)` | No newer tag | Nothing to do. |

If the host was installed by Docker, `harnesys update` is not the update path: pull the new image. If systemd user units are not active, the command prints the manual restart command instead of restarting. See [CLI update](/cli/update/) and [host commands](/cli/host-cli/).

## Reset

Reset only after stopping the process that owns the data home (quit the desktop app from the tray **Quit Harnesys**, stop the host service, or stop the container).

- **Local / desktop:** the data home is `~/.harnesys` unless `HARNESYS_HOME` is set. Moving or deleting it resets the host: `config.json` (host id, listen address, public origin), `machine.json` (registered orgs and active org), `identity.db` (users/sessions), `machine.db`, each `orgs/<orgId>/org.db`, org data under `data/orgs/<orgId>/`, `nodes/`, and `master.key`. Back up the directory first if any org data matters.
- **Keep secrets decryptable:** Vault entries, provider keys, and other encrypted secrets are AES-GCM encrypted with `master.key` (or `HARNESYS_MASTER_KEY`, base64 32 bytes). Deleting or replacing a different `master.key` while keeping database files makes secret reads fail with `Secret store is locked`; either keep the original key alongside the restored databases or delete/reset the secrets too.
- **Docker:** the host uses `HARNESYS_HOME=/data` on a volume. The split/unified Compose volumes (`harnesys-data` or the host bind `${HARNESYS_DATA_DIR:-~/.harnesys}`) hold that directory; remove/replace the volume or directory. The Postgres volume (`harnesys-postgres`) is separate and must be reset with the org databases if you switch to a clean database.
- **Browser session:** the WebUI keeps the refresh token in `localStorage` under `harnesys.refresh` and also uses the `harnesys.refresh` HttpOnly cookie at `/api/session`; clearing site data signs the browser out. Desktop assistant windows receive the main window's session through the desktop bridge.
- After a reset, start the host again; it recreates `config.json` and `identity.db` and shows the first-owner signup (or creates the owner from `OWNER_PASSWORD` where configured). See [Desktop app](/install/desktop/) and [Backup](/install/backup/) before destructive resets.
