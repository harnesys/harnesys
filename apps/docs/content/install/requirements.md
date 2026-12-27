---
title: "Requirements"
description: "Supported operating systems and architectures, ports, network dependencies, bundled toolchains, and browser requirements."
order: 1
---

# Requirements

## Operating systems

| Artifact | Platforms | Notes |
| --- | --- | --- |
| Desktop app | macOS 13.0+ (aarch64, x86_64); Windows x64/arm64 (NSIS); Linux x86_64 (AppImage, deb) | Tauri bundles `harnesys-host` and `harnesys-rg` sidecars plus assets. |
| Server binaries (`harnesys`, `harnesys-host`, `harnesys-web`) | Linux x64/arm64, macOS x64/arm64 | Release matrix `bun-linux-x64`, `bun-linux-arm64`, `bun-darwin-x64`, `bun-darwin-arm64`. No Windows server binary. |
| Unified Docker image | linux/amd64, linux/arm64 | Debian/glibc base (`oven/bun:1.5.0-slim`), multi-arch manifest. |
| Split Docker images | Published as `ghcr.io/harnesys/host` (Debian slim) and `ghcr.io/harnesys/web` (Alpine), or built from `deploy/host.Dockerfile` and `deploy/web.Dockerfile` | Build context is the repository root. |
| Dev stand | Linux/macOS with Bun, Docker optional | `bun run dev` or `deploy/dev/docker-compose.yml`. |

The host image deliberately uses Debian/glibc instead of Alpine: browser engines used by the
browser pack are linked against glibc. The web image runtime is Alpine because it only serves
static files and proxies.

## Hardware

The repository defines no numeric CPU/RAM/disk minimums. Size the machine for what agents
actually use:

- source checkouts, node_modules, build outputs, and git objects under the organization data
  directory;
- model context and long-running tool processes on the same host if you use the local execution
  profile;
- toolchain installs: the container images put `HOME=/data`, `BUN_INSTALL=/data/.bun`,
  `NPM_CONFIG_PREFIX=/data/.npm-global`, and add `/data/.bun/bin`, `/data/.npm-global/bin`,
  `/data/.local/bin`, `/data/go/bin`, and `/data/.cargo/bin` to `PATH`; Rust toolchains go under
  `/data/.rustup`, and downloaded browser engines stay in the `/data` volume;
- logs and migration backups under `HARNESYS_HOME`.

The desktop window restores its saved logical size clamped to a minimum of 320×240 and the current
monitor's work area.

## Network and ports

| Service | Default port | Listener / notes |
| --- | --- | --- |
| Host API (`harnesys-host`) | `47474` | `SERVER_HOST` default `0.0.0.0`; desktop sidecar sets `127.0.0.1:47474`. |
| Web (`harnesys-web`) | `8080` | `HARNESYS_WEB_PORT` / `WEB_PORT`; proxies `/api/*` and preview subdomains to `HARNESYS_UPSTREAM` (default `http://127.0.0.1:<SERVER_PORT>`). |
| Compose host publish | `${PORT:-47474}:47474` | `deploy/docker-compose.host.yml`. |
| Compose web publish | `${WEB_PORT:-8080}:8080` | `deploy/docker-compose.yml`. |
| Unified image | Exposes `8080` and `47474` | `deploy/start.sh`; health checks web `8080/healthz` or host `47474/health/live` when web disabled. |
| Dev stand | API `47473`, UI `5173` | `DEV_SERVER_PORT`, `DEV_UI_PORT`; Postgres `127.0.0.1:55432`, SearXNG `127.0.0.1:8888` optional. |

Network requirements:

- **Inbound:** `8080` (web) behind your TLS terminator. `47474` can stay private in Compose;
  publish it only for API-only or direct access. For browser previews, route wildcard hosts
  `*.<prefix>.<PUBLIC_URL hostname>` to the web service port `8080` (default prefix `preview`;
  empty prefix uses `*.<hostname>`).
- **Outbound:** HTTPS to configured model/search providers, git hosts, connector APIs, and
  GitHub releases for update checks; SSH TCP (default 22) from the relay for SSH hosts; WebSocket
  + HTTP from workers to the relay URL (typically port `47474` or the public URL through the web
  proxy); optional reverse SSH tunnels for `tunnel`-connected workers.
- **Callbacks/webhooks:** connectors and webhooks need a reachable `PUBLIC_URL` origin.
- **TLS:** terminate HTTPS in front of the web proxy. The session controller marks the refresh
  cookie `Secure` when the request URL it receives is `https:`. The web proxy forwards
  `X-Forwarded-Proto` for preview URL construction and API forwarding, but TLS termination in
  front of it means the backend request itself is HTTP. HTTPS is required for PWA
  service worker/install/Web Push.

## Required and optional toolchains

**End-user installs do not require Bun, Node, or Rust.** The binaries are compiled, and the
Docker images bundle everything the host expects.

Included in the host and unified images:

- Debian runtime packages: `ca-certificates`, `git`, `nodejs`, `npm`, `curl`, `zsh`, `bash`,
  `unzip`, `openssh-client`, plus Chromium runtime libraries (`libnss3`, `libatk*`, `libcups2`,
  `libdrm2`, `libgbm1`, `libasound2`, `libpango*`, `libxkbcommon0`, `libxcomposite1`,
  `libxdamage1`, `libxfixes3`, `libxrandr2`, `libxshmfence1`, `libxcursor1`, `libxi6`,
  `libxtst6`, `libx11-xcb1`, `libdbus-1-3`, `fonts-liberation`).
- `uv`/`uvx` from `ghcr.io/astral-sh/uv:0.13.13` for Python runtimes.
- Rustup proxies in `/usr/local/bin` with no default toolchain; language pages install
  toolchains on demand.
- Pinned `ripgrep` (`/usr/local/bin/rg` in images, or `assets` beside release binaries) and
  built-in add-on payloads.
- Unified image only, unless built with `--build-arg HARNESYS_OPS_TOOLS=0`: `postgresql-client-18`
  (PGDG), `redis-tools`, `jq`, `pv`, `rsync`, `tmux`, `less`, `psmisc`, `wget`, `zip`,
  `netcat-openbsd`, `imagemagick`.

For building from source: Bun (`oven/bun:1.5.0` images), Node/Bun dependencies via
`bun install --frozen-lockfile`, Rust + Tauri dependencies for the desktop app (Linux:
`libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev
libayatana-appindicator3-dev librsvg2-dev`). Docker is needed for image builds and `dev:pg`.
The OpenSSH client (`ssh`, `ssh-keyscan`) is optional for local use; the installer warns when it
is missing and SSH hosts stay disabled until it is installed.

## Browser support

The WebUI is a React single-page app built by Vite. It expects a modern browser with ES modules
and `localStorage`; the desktop shell uses the platform webview.

Feature-specific requirements:

- **PWA install / service worker:** production build, secure context (HTTPS or localhost), and
  `serviceWorker` support. Service workers are not registered in development builds or inside the
  Tauri shell. The install pane distinguishes iOS/iPadOS, Android, and desktop and shows either
  the browser install prompt or manual steps.
- **Web Push:** secure context, Push API, and Notification permission; on iOS/iPadOS it requires
  adding the app to the Home Screen and opening it from there. Push requires VAPID keys (generated
  once at `HARNESYS_HOME/push-vapid.json` or supplied via environment).
- **Offline shell:** cached `index.html`, manifest, icons, and built `/assets/*` files via the
  service worker; API calls still need the host.
