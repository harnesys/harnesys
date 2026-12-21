# @harnesys/desktop

Tauri v2 desktop shell for Harnesys (macOS, Windows, Linux). No frontend of its own: dev and production both load the SPA from `apps/webui`. The host API ships inside the app as a `harnesys-host` sidecar — on start it binds `127.0.0.1:47474`; if the port is already served (dev server or CLI-managed host), it reuses the running instance. The sidecar is stopped on exit.

## Quick start

```bash
bun run dev:desktop      # from the root: host from sources + vite + Tauri window
bun run build:desktop    # production bundles
bun run icon:desktop     # regenerate icons (scripts/icons-desktop.sh)
bun run dmg:background   # regenerate the macOS DMG background (dmg/background.png)
```

`dev:desktop` mirrors the dev stand: the host listens on `DEV_SERVER_PORT`
(`47473` in the root `.env`) with `HARNESYS_HOME` isolated under
`~/.harnesys-dev`, and the Tauri shell and Vite proxy are pointed at that dev
host instead of the production port `47474`.

Direct commands from `apps/desktop`: `bunx tauri dev`, `bunx tauri build`, `bunx tauri build --bundles dmg`.

## How it works

- **WebUI** — `tauri.conf.json` wires dev (`beforeDevCommand` + `devUrl :5173`) and build (`beforeBuildCommand` + `frontendDist` pointing at the webui build).
- **Host sidecar** (`src-tauri/src/lib.rs`) — probes `127.0.0.1:47474` with a TCP connect (300 ms) to decide reuse-vs-spawn: a live host (dev server, CLI-managed) is reused, otherwise the bundled binary is spawned. Readiness is `GET /health/live` over the same TcpStream (500 ms timeouts), retried for up to 10 s; only a real `200` reveals the window. Vendor Google credentials (`HARNESYS_GOOGLE_CLIENT_ID`, `HARNESYS_GOOGLE_API_KEY`, `HARNESYS_GOOGLE_APP_ID`) are compiled in via `option_env!` and passed to the sidecar as env.
- **Window & tray** — `main` window (1280×800 default, hidden until the host answers), close-to-tray, macOS reopen shows the window; theme-aware tray icon. The main window remembers its last non-maximized/minimized logical inner size in `window-state.json` under the app config directory, restores it before the window is shown (clamped to the current monitor work area), and flushes it on close-to-tray and quit. The tray `Agents` menu is populated by the main window with every organization and its agents; picking an agent opens (or focuses) a detached `assistant-<hash>` chat window bound to that `(orgId, agentId)` pair, so agents from different organizations can stay open in parallel. Assistant windows use the standard native title bar, restore geometry per agent and keep always-on-top toggles local to the window. The main window owns notifications, badges and session refresh; assistant windows request access tokens over the `harnesys://session-*` event bridge and keep their own org-scoped sync.
- **Updater** — Tauri updater plugin with `latest.json` from GitHub releases (`releases/latest/download/latest.json`), minisign signatures, `stop_host` command so the NSIS installer can replace the running binary.

## Build pipeline

`bun run build:desktop` (`scripts/build-desktop.ts`):

1. Loads the updater signing key from `TAURI_SIGNING_PRIVATE_KEY` or `keys/updater.key`.
2. Builds the host binary for the active Rust target (`bun build --compile`) and stages it into `src-tauri/binaries/`.
3. Stages the pinned ripgrep binary for the same target as the `harnesys-rg` sidecar (`scripts/ripgrep.ts`), so `grep` never falls back to the slow JS scanner in packaged builds.
4. Runs `tauri build` per platform: `dmg` + `app` (macOS), `nsis` (Windows), `appimage` + `deb` (Linux).
   On macOS it sets `TAURI_BUNDLER_DMG_IGNORE_CI=1`, because Tauri otherwise passes
   `--skip-jenkins` to create-dmg under CI and silently drops the DMG background/icon layout.

Versions across `package.json`, `tauri.conf.json`, `Cargo.toml`/`Cargo.lock`, and the other apps are bumped by `scripts/release.ts`.

Release builds read the vendor Google variables from the environment at compile time — export them before building (never commit them):

```bash
export HARNESYS_GOOGLE_CLIENT_ID=... HARNESYS_GOOGLE_API_KEY=... HARNESYS_GOOGLE_APP_ID=...
bun run build:desktop
```

Without them the app starts fine; Drive flows report a clear missing-configuration error.

## Limitations

- The host port is hard-coded to `127.0.0.1:47474` — no env override.
- Dev health-wait hits `/health/live` (Brix core), while CLI probes use `/api/health` — both exist, do not mix them up.

## Layout

```
apps/desktop/
  src-tauri/
    src/main.rs        # entry -> desktop_lib::run()
    src/lib.rs         # window, tray, sidecar, updater, stop_host
    tauri.conf.json
    Cargo.toml / build.rs
    capabilities/default.json
    icons/             # app + tray icons
    dmg/               # DMG background + renderer script
    binaries/.gitignore
```

No JS dependencies of its own (`@tauri-apps/cli` only).
