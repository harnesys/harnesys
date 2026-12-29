---
title: "Environment variables"
order: 1
description: "Environment contract for the host, web proxy, Docker Compose files, desktop shell, dev stand, CLI, and release scripts, with defaults and precedence."
---

# Environment variables

The host reads configuration from `apps/server/src/config/application.yml` when that file exists (source checkouts and the Bun/Docker dev images) and from the same YAML embedded in the compiled binary otherwise. Placeholders use `${NAME:-default}`; a placeholder with no default throws `Environment variable <NAME> is not defined` when unset. After loading the base file, Brix deep-merges an optional `application.<NODE_ENV>.yml` from the config directory; the compiled binary has no config directory and uses only the embedded base YAML. Vite loads `apps/server/.env` as its env directory with prefixes `VITE_` and `CLIENT_`; the host itself does not automatically load `.env` files.

## Server

### Core and application

| Variable | Config key / consumer | Default | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | `environment`, logging, Vite mode | `local` | `production` disables pretty console logs and sets JSON lines; `test` defaults log level to `silent` |
| `APP_NAME` | `app.name` | `Harnesys` | Display metadata |
| `APP_DESCRIPTION` | `app.description` | `Harness fleet control plane` | Display metadata |
| `APP_VERSION` | `app.version` | `0.1.0` | Config value; runtime `APP_VERSION` used in logs/skill seeding comes from `apps/server/package.json` (`0.42.0`) |
| `SERVER_HOST` | `server.host` | `0.0.0.0` | Listen address |
| `SERVER_PORT` | `server.port` | `47474` | Single source for host port; also read by web proxy/upstream and desktop adapter fallback |
| `HARNESYS_HOME` | `harnesys.home` | `~/.harnesys` | Data home; see [Data paths](/reference/paths/) |
| `HARNESYS_MASTER_KEY` | `harnesys.masterKey` | empty (use/generate `master.key`) | Base64 32-byte vault key override |
| `PUBLIC_URL` | `harnesys.publicUrl` | empty | Public origin for webhooks, relay hints, preview suffix, VAPID subject fallback; trailing slashes stripped |
| `PREVIEW_SUBDOMAIN_PREFIX` | `harnesys.previewSubdomainPrefix` | `preview` | Normalized lowercase; empty means `<token>.<hostname>` |
| `HARNESYS_VAPID_SUBJECT` | push subject | empty | Must be `mailto:` with address or non-localhost `https://`; falls back to `PUBLIC_URL`, then warns and uses `mailto:admin@localhost` |
| `HARNESYS_VAPID_PUBLIC_KEY` | push public key | empty | Public and private must be set together; partial or mismatched pair fails boot |
| `HARNESYS_VAPID_PRIVATE_KEY` | push private key | empty | See also `push-vapid.json` |

Logging is configured in `application.yml` rather than environment variables: `logging.level` (`fatal|error|warn|info|debug|trace|silent`, default `info`), `logging.pretty` (default `true`; `false` in production), and `logging.file` (`path: logs/app.log`, `maxSizeBytes: 10485760`, `maxFiles: 5`).

| Variable | Config key / consumer | Default | Notes |
| --- | --- | --- | --- |
| `SERVER_TRACE` | `trace()` in `apps/server/src/app/libs/trace.ts` | empty (off) | `1`/`true`/`yes`/`on` makes server trace points log at `info` with context `trace` and `{ trace: true, scope, ... }`; unset makes `trace()` a no-op |

### Storage

| Variable | Default | Effect |
| --- | --- | --- |
| `STORAGE` | empty | `sqlite` forces SQLite and ignores `DATABASE_URL`; `postgres` requires `DATABASE_URL` or boot fails with `STORAGE_CONFIGURATION_INVALID`; any other value is a boot error; empty selects Postgres if `DATABASE_URL` is set, otherwise SQLite |
| `DATABASE_URL` | empty | PostgreSQL connection string; selects Postgres when `STORAGE` is empty |

### Integrations and boot bootstrap

| Variable | Default | Effect |
| --- | --- | --- |
| `HARNESYS_GITHUB_APP_APP_ID` | empty | GitHub App configuration |
| `HARNESYS_GITHUB_APP_PRIVATE_KEY` | empty | PEM; literal `\n` sequences are converted to newlines |
| `HARNESYS_GITHUB_APP_CLIENT_ID` | empty | OAuth client id for the GitHub App |
| `HARNESYS_GITHUB_APP_CLIENT_SECRET` | empty | OAuth client secret |
| `HARNESYS_GITHUB_APP_WEBHOOK_SECRET` | empty | Webhook verification secret |
| `HARNESYS_GITHUB_APP_SLUG` | empty | GitHub App slug |
| `OWNER_PASSWORD` | unset | When set at host boot, creates the first owner (`login`/`name` from below) if the users table is empty; if users exist it logs `users already exist, OWNER_PASSWORD ignored`. Required by the unified image when `HARNESYS_WEB_ENABLED=false` |
| `OWNER_LOGIN` | `owner` | Login for the env-created owner |
| `OWNER_NAME` | `Owner` | Display name for the env-created owner |

After boot the host scrubs secret-keyed environment variables from its own process: exact keys `DATABASE_URL`, `NPM_TOKEN`, `OWNER_PASSWORD`, `POSTGRES_PASSWORD`, `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `TELEGRAM_API_HASH`, and any variable matching `^HARNESYS_[A-Z0-9_]*(?:_KEY|_SECRET|_TOKEN|_PASSWORD)$`. Removed keys are logged by name.

### Bundled assets and runtime paths

| Variable | Default | Effect |
| --- | --- | --- |
| `HARNESYS_BUNDLED_ASSETS` | `<execDir>/assets`, else source `apps/server/assets` | Bundled presets/skills/add-ons root; also marks the process as the desktop app (`host-facts` desktop flag) |
| `HARNESYS_ADDONS_DIR` | `<bundled assets>/add-ons`, else source `add-ons/` | Bundled add-on package root; override wins over the packaged assets directory |
| `HARNESYS_RIPGREP_BIN` | unset | Explicit ripgrep binary path used by grep tools |
| `HARNESYS_RIPGREP_CACHE` | `<repo>/.cache/ripgrep/<version>` | Cache directory for `scripts/ripgrep.ts` staging |
| `DOCKER_HOST` | unset | Detected host fact for containers: socket available when `/var/run/docker.sock` exists or `DOCKER_HOST` is set |

## Web

### Production proxy (`harnesys-web`, `apps/webui/server/config.ts`)

Each setting accepts the first non-empty alias:

| Variable | Alias | Default | Effect |
| --- | --- | --- | --- |
| `HARNESYS_WEB_PORT` | `WEB_PORT` | `8080` | Proxy listen port |
| `HARNESYS_WEB_STATIC` | `STATIC_DIR` | Compiled binary: `${execDir}/web/dist` (fallback `${execDir}/dist`); source run: `apps/webui/dist` | Built SPA directory served with `index.html` fallback |
| `HARNESYS_UPSTREAM` | `UPSTREAM` | `http://127.0.0.1:${SERVER_PORT:-47474}` | Host for `/api/*` HTTP and WebSocket proxying |
| `SERVER_PORT` | — | `47474` | Only used to derive the default upstream |
| `PUBLIC_URL` | — | empty | Hostname used to derive the preview domain suffix |
| `PREVIEW_SUBDOMAIN_PREFIX` | — | `preview` | Preview domain is `<prefix>.<hostname>` or `<hostname>` when empty; defaults hostname to `localhost` |

The proxy serves `/healthz`, proxies `/api/*`, and routes preview-subdomain `Host` headers to the host. `deploy/web.Dockerfile` bakes `HARNESYS_WEB_STATIC=/srv/dist`, `HARNESYS_UPSTREAM=http://host:47474`, `HARNESYS_WEB_PORT=8080`.

### WebUI build/dev (`apps/webui`)

| Variable | Default | Effect |
| --- | --- | --- |
| `PORT` / `SERVER_PORT` | `47474` | Vite dev proxy target (read from `apps/server/.env`); `PORT` wins |
| `VITE_DEV_SERVER_PORT` | `5173` | Vite dev server port |
| `CLIENT_HOST_ORIGIN` | window origin in browser, `http://127.0.0.1:47474` in Tauri | Host API origin for the WebUI in the desktop shell/dev |
| `CLIENT_TRACE` | `false` | Client tracing flag (`true`/`1` enable) |
| `VITE_*`, `CLIENT_*` | — | Only these prefixes are exposed to the client build by Vite |

## Docker and deploy

### `deploy/docker-compose.yml` (host + web + bundled Postgres)

Compose interpolation variables: `POSTGRES_PASSWORD` (required, URL-safe; embedded in `DATABASE_URL`), `WEB_PORT` (published web host port, default `8080`), `UPSTREAM` (default `http://host:47474`), `PUBLIC_URL`, `PREVIEW_SUBDOMAIN_PREFIX` (default `preview`), `STORAGE`, `HARNESYS_MASTER_KEY`, `HARNESYS_METRICS_TOKEN`, `OWNER_PASSWORD`, `OWNER_LOGIN`, `OWNER_NAME`, `SEARXNG_PORT` (default `8888`), `SEARXNG_SECRET` (required when the `search` profile is enabled). The `searxng` service is behind the `search` profile. Containers receive `NODE_ENV=production`, `SERVER_HOST=0.0.0.0`, `SERVER_PORT=47474`, `PORT=47474`, `HARNESYS_HOME=/data`, `OWNER_*`, and their respective web variables.

### `deploy/docker-compose.host.yml` (host only)

Uses `PORT`, `PUBLIC_URL`, `PREVIEW_SUBDOMAIN_PREFIX`, `HARNESYS_MASTER_KEY`, `STORAGE`, `DATABASE_URL`, `OWNER_PASSWORD`, `OWNER_LOGIN`, and `OWNER_NAME`; SQLite by default, external Postgres optional.

### `deploy/docker-compose.unified.yml` and `docker-compose.searxng.yml`

Single `app` image runs `deploy/start.sh`. Variables: `POSTGRES_PASSWORD` (required), `PUBLIC_URL`, `PREVIEW_SUBDOMAIN_PREFIX`, `HARNESYS_WEB_ENABLED` (default `true`; `false` runs host API only on 47474 and requires `OWNER_PASSWORD`), `OWNER_PASSWORD`, `OWNER_LOGIN`, `OWNER_NAME`, `STORAGE` (set `sqlite` to ignore bundled Postgres), `HARNESYS_DATA_DIR` (host bind source for `/data`, default `~/.harnesys`), and `SEARXNG_SECRET`.

### Images

`deploy/host.Dockerfile` sets `HARNESYS_HOME=/data`, `HARNESYS_ADDONS_DIR=/app/build/assets/add-ons`, `HOME=/data`, `SHELL=/bin/zsh`, `BUN_INSTALL=/data/.bun`, `NPM_CONFIG_PREFIX=/data/.npm-global`, and a `PATH` under `/data`. `deploy/unified.Dockerfile` adds `SERVER_HOST=0.0.0.0`, `SERVER_PORT=47474`, `HARNESYS_WEB_PORT=8080`, `HARNESYS_UPSTREAM=http://127.0.0.1:47474`, `HARNESYS_WEB_STATIC=/srv/dist`, and a build arg `HARNESYS_OPS_TOOLS` (default `1`, `0` for the lean image). `docker-publish.yml` publishes the unified image `ghcr.io/harnesys/harnesys` and the split images `ghcr.io/harnesys/host` and `ghcr.io/harnesys/web` (all `latest` plus semver tag, linux/amd64 and linux/arm64). `deploy/docker-compose.image.yml` references `ghcr.io/harnesys/host:latest` and `ghcr.io/harnesys/web:latest` with the split host/web variables (no master-key passthrough; host environment is `NODE_ENV`, `SERVER_HOST`, `SERVER_PORT`, `PUBLIC_URL`, `PREVIEW_SUBDOMAIN_PREFIX`, `HARNESYS_HOME`, `STORAGE`, `DATABASE_URL`, `OWNER_PASSWORD`, `OWNER_LOGIN`, `OWNER_NAME`; web adds `HARNESYS_WEB_PORT`, `HARNESYS_UPSTREAM`, `HARNESYS_WEB_STATIC`).

## Desktop

The Tauri shell (`apps/desktop/src-tauri/src/lib.rs`) spawns the bundled `harnesys-host` sidecar only when nothing answers on the host port. It passes `SERVER_HOST=127.0.0.1`, `SERVER_PORT` (from its own environment or `47474`), and `HARNESYS_BUNDLED_ASSETS` pointing at `<resource_dir>/assets`. The sidecar inherits the desktop process environment, including `HARNESYS_HOME`, `SERVER_TRACE`, and `OWNER_PASSWORD` when set. Its stdout, stderr, exit status, and spawn errors are written to `host-sidecar.log` in the OS app log directory for `com.mikestotik.harnesys` (macOS: `~/Library/Logs/com.mikestotik.harnesys/host-sidecar.log`) and shown in the unreachable screen and **Settings → Updates → Host log** via the `desktop_diagnostics` command. `HARNESYS_DEVTOOLS` (truthy) opens webview devtools on startup in debug builds. `DEV_SERVER_PORT` / `SERVER_PORT` redirects dev runs via `scripts/dev-desktop.ts` (`CLIENT_HOST_ORIGIN` points the WebUI at the dev host). Desktop auto-update uses the updater public key from `tauri.conf.json` and `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` at build time.

## Dev stand

`bun run dev` (`scripts/dev.ts`):

| Variable | Default | Effect |
| --- | --- | --- |
| `DEV_SERVER_PORT` | `SERVER_PORT`, else `47473` | API port for the dev host |
| `SERVER_PORT` | — | Fallback for `DEV_SERVER_PORT`; passed to Vite and the server |
| `DEV_UI_PORT` | `5173` | Vite dev server port (passed as `VITE_DEV_SERVER_PORT`) |
| `DEV_UI_HOST` | unset | Adds `--host <value>` to Vite |
| `DEV_HARNEYSYS_HOME` | `~/.harnesys-dev` | Dev host `HARNESYS_HOME` (environment variable spelling is `HARNEYSYS`) |
| `HARNESYS_RIPGREP_BIN` | staged cache | Passed to the dev host |

The dev server also runs `scripts/addon-build.ts` before starting and fails if built-in add-on build fails. `bun run dev:desktop` uses the same `DEV_SERVER_PORT` / `DEV_HARNEYSYS_HOME` / `DEV_UI_PORT` variables, prepares the host binary, waits for `/health/live`, and spawns Tauri with `CLIENT_HOST_ORIGIN`.

`deploy/dev/docker-compose.yml` reads: `COMPOSE_PROJECT_NAME` (default `harnesys-dev`), `DEV_SERVER_PORT` (default `47473`), `DEV_UI_PORT` (default `5173`), `DEV_POSTGRES_PORT` (default `55432`), `DEV_POSTGRES_PASSWORD` (default `harnesys-dev`), `DEV_DATABASE_URL`, `STORAGE`, `PUBLIC_URL` (default `http://localhost:47473`), `OWNER_PASSWORD`, `OWNER_LOGIN`, `OWNER_NAME`, `HARNESYS_REPO` (bind-mount source, default `../..`), `SEARXNG_PORT`, `SEARXNG_SECRET`. Inside the container it sets `NODE_ENV=local`, `SERVER_HOST=0.0.0.0`, `DEV_UI_HOST=0.0.0.0`, `DEV_HARNEYSYS_HOME=/data`, and `HARNESYS_HOME=/data`.

The root `.env.example` documents the same local variables (`NODE_ENV=local`, `SERVER_HOST`, `SERVER_PORT`, `STORAGE`, `DATABASE_URL`, `POSTGRES_PASSWORD`, web proxy variables, VAPID variables, install helpers, and `DEV_*`). Copy only what you need; `apps/server/src/config/application.yml` remains the authoritative default list.

## Precedence

1. **Process environment** wins over YAML defaults: `${VAR:-default}` substitutes the environment value whenever the variable is defined (even an empty string), and the default only applies when it is unset. A `NODE_ENV`-specific `application.<env>.yml` in the config directory is deep-merged over `application.yml`; arrays replace, objects merge.
2. **`apps/server/.env`** is read only by Vite/dev tooling (via `loadEnv`) and Docker Compose `.env` interpolation; the host process receives values only if they are exported into its environment or passed by the container definition.
3. **Web proxy aliases:** `HARNESYS_WEB_PORT` beats `WEB_PORT`, `HARNESYS_WEB_STATIC` beats `STATIC_DIR`, `HARNESYS_UPSTREAM` beats `UPSTREAM`; only non-empty values count.
4. **Desktop sidecar:** desktop process environment is inherited; the shell overrides `SERVER_HOST`, `SERVER_PORT`, and `HARNESYS_BUNDLED_ASSETS`.
5. **CLI:** `--repo` beats `HARNESYS_REPO`, which beats `harnesys/harnesys`; `HARNESYS_BIN_DIR` beats the compiled binary directory.
