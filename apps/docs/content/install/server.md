---
title: "Server binaries"
description: "Release artifacts, running harnesys-host and harnesys-web, service units, reverse proxy requirements, and worker pairing."
order: 5
---

# Server binaries

## Artifacts

The release workflow builds compiled Bun binaries for four targets
(`bun-linux-x64`, `bun-linux-arm64`, `bun-darwin-x64`, `bun-darwin-arm64`) and publishes:

| Asset | Contents |
| --- | --- |
| `harnesys-<os>-<arch>` | CLI binary (`harnesys`). |
| `harnesys-host-<os>-<arch>` | Host API binary. |
| `harnesys-web-<os>-<arch>` | Static web + proxy binary. |
| `harnesys-assets-<os>-<arch>.tar.gz` | `assets/` payload with bundled presets, skills, workflows, add-ons, and ripgrep. |
| `harnesys-SHA256SUMS` | Checksums for all server assets above, including `client-dist.tar.gz`. |
| `client-dist.tar.gz` | Built WebUI (`dist/` directory) for `harnesys-web`. |
| Desktop and updater artifacts, `latest.json` | Desktop installers and signed updates. See [Desktop app](/install/desktop/). |

The installer script downloads the three binaries, the assets payload, and the WebUI archive
into `${HARNESYS_PREFIX:-$HOME/.local/bin}`, verifies them against `harnesys-SHA256SUMS`, extracts
`assets/` beside the binaries and the WebUI to `${PREFIX}/web/dist`, and warns if
`ssh`/`ssh-keyscan` are missing:

```bash
curl -fsSL https://raw.githubusercontent.com/harnesys/harnesys/main/scripts/install.sh | sh
```

Supported environment variables: `HARNESYS_REPO` (default `harnesys/harnesys`), `HARNESYS_PREFIX`
(default `$HOME/.local/bin`), `HARNESYS_VERSION` (release tag without `v`; writes
`$HARNESYS_HOME/version`), and `HARNESYS_LOCAL_DIR` (use pre-downloaded plain-named files with no
network). The only flag is `--no-path-hint`. The script covers macOS and Linux x64/arm64 and
prints a PATH hint when the prefix is not on `PATH`. With `HARNESYS_LOCAL_DIR`, provide all
three binaries plus `harnesys-assets-<os>-<arch>.tar.gz` and `client-dist.tar.gz`. Set
`HARNESYS_WEB_STATIC` only if you keep the WebUI somewhere other than `${PREFIX}/web/dist`.

## Running harnesys-host

`harnesys-host` reads configuration from embedded `application.yml` with environment
substitution (`NODE_ENV`, `SERVER_HOST`, `SERVER_PORT`, `HARNESYS_HOME`, `HARNESYS_MASTER_KEY`,
`PUBLIC_URL`, `PREVIEW_SUBDOMAIN_PREFIX`, `STORAGE`, `DATABASE_URL`, VAPID variables,
`HARNESYS_GITHUB_APP_*`, logging in `apps/server/src/config/application.yml`). Defaults:
`SERVER_HOST=0.0.0.0`, `SERVER_PORT=47474`, `HARNESYS_HOME=~/.harnesys`, logging level `info`
with rotating file output at `logs/app.log` (10 MiB, 5 files) relative to the working directory.

```bash
export HARNESYS_HOME="$HOME/.harnesys"
export SERVER_HOST=127.0.0.1
export SERVER_PORT=47474
export PUBLIC_URL="https://harnesys.example.com"
export OWNER_PASSWORD="$(openssl rand -hex 16)"   # first boot only, while no users exist
harnesys-host
```

Bundled assets are resolved from `HARNESYS_BUNDLED_ASSETS` if set, otherwise from `assets/` next
to the executable (as installed by the script), otherwise from the source tree
`apps/server/assets`. Add-ons resolve from `HARNESYS_ADDONS_DIR` if set, otherwise
`<bundledAssets>/add-ons`, otherwise repository `add-ons/`. For the installed layout, keep the
`assets/` directory beside `harnesys-host`.

Startup performs identity/machine setup, seeds system skills and presets, reconciles the org
registry, initializes VAPID keys, runs SQLite/Postgres migrations, and creates the owner from
`OWNER_PASSWORD` if configured and no users exist. Secret environment variables matching
`HARNESYS_*_(KEY|SECRET|TOKEN|PASSWORD)` plus `DATABASE_URL`, `OWNER_PASSWORD`,
`POSTGRES_PASSWORD`, `NPM_TOKEN`, and `TAURI_SIGNING_PRIVATE_KEY*` are removed from the process
environment after startup so child processes do not inherit them.

Endpoints exposed by the host:

- `GET /health/live` — liveness JSON.
- `GET /health/ready` — readiness checks; 503 while shutting down or if a check is down.
- `GET /metrics` — Prometheus text exposition.
- `GET /openapi.json` — OpenAPI 3.1 document.
- `GET /api/health` — JSON `{ status, storage }` with deployment capabilities.
- `/api/*` — REST API; `/api/eula` is public, other routes need a session or local-op credential.

See [Environment variables](/reference/env/) for the full variable list.

## Running harnesys-web

`harnesys-web` serves the built SPA, security headers (`Content-Security-Policy: frame-ancestors
'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy:
strict-origin-when-cross-origin`), compression, and cache headers (`/assets/*` immutable for one
year, other files `no-cache`). It proxies `/api/*` (including WebSocket upgrades) and preview
subdomains to the host. It responds to `GET /healthz` with `{ ok: true }`.

```bash
export HARNESYS_WEB_PORT=8080
export HARNESYS_WEB_STATIC=/opt/harnesys/web/dist
export HARNESYS_UPSTREAM=http://127.0.0.1:47474
export PUBLIC_URL="https://harnesys.example.com"
harnesys-web
```

Environment resolution (`apps/webui/server/config.ts`):

| Setting | Variables (first non-empty wins) | Default |
| --- | --- | --- |
| Listener port | `HARNESYS_WEB_PORT`, `WEB_PORT` | `8080` |
| Static directory | `HARNESYS_WEB_STATIC`, `STATIC_DIR` | Compiled binary: `${execDir}/web/dist` (fallback `${execDir}/dist`); source run: `apps/webui/dist` |
| Host upstream | `HARNESYS_UPSTREAM`, `UPSTREAM` | `http://127.0.0.1:${SERVER_PORT ?? 47474}` |
| Preview domain | derived from `PUBLIC_URL` hostname and `PREVIEW_SUBDOMAIN_PREFIX` | `<prefix>.localhost` or `localhost` |

For installed binaries, the installer places the SPA at `${execDir}/web/dist`; set
`HARNESYS_WEB_STATIC` when you place it elsewhere. If the upstream is unreachable the SPA still
loads, but API requests fail; routes other than `/api` and preview hosts fall back to
`index.html` for client-side routing.

## System service

The repository does not ship fixed unit files, but the Hosts provisioning engine generates and
installs them for fleet workers. The same layout can be used manually. On Linux:

- **systemd system unit** at `/etc/systemd/system/harnesys-host.service` with
  `EnvironmentFile=~/.harnesys/host.env` (mode `0600`, written by the provisioning wizard or
  created manually), `ExecStart=<prefix>/harnesys-host`, `WorkingDirectory=<prefix>`,
  `Restart=on-failure`, `RestartSec=3`, `KillSignal=SIGTERM`, `TimeoutStopSec=20`, journal
  logging, `WantedBy=multi-user.target`. The provisioner installs it with
  `systemctl daemon-reload && systemctl enable harnesys-host.service && systemctl restart
  harnesys-host.service`.
- **systemd user unit** at `~/.config/systemd/user/harnesys-host.service` with
  `WantedBy=default.target`, installed with `systemctl --user daemon-reload`, `enable`, `restart`,
  and `loginctl enable-linger` when sudo is available.
- **launchd** on macOS at `~/Library/LaunchAgents/com.harnesys.host.plist`, `RunAtLoad`, keep
  alive on failure, stdout/stderr to `~/.harnesys/logs/host.log`, bootstrapped into `gui/$(id -u)`.
- **manual** mode appends the environment-prefixed binary and logs to
  `~/.harnesys/logs/host.log`.

A worker environment file typically contains:

```bash
HARNESYS_HOME=/home/user/.harnesys
SERVER_HOST=127.0.0.1
SERVER_PORT=47474
```

The `harnesys update` command replaces `harnesys`, `harnesys-host`, `harnesys-web`, `assets/`, and
`web/` and restarts `harnesys-host.service` and `harnesys-web.service` via `systemctl --user` on
Linux when those user units are active; otherwise restart the service yourself. `harnesys host doctor` checks `HARNESYS_HOME` file permissions (`config.json`,
`machine.json`, `nodes/*.json`, `session.json` must be `0600`), relay org database presence, worker
identity files, and relay reachability/session health (`/api/health`).

## Reverse proxy

Terminate TLS at a reverse proxy and forward to `harnesys-web` on `8080` (or directly to the host
`47474` for API-only deployments). Requirements that the web server relies on:

- **Preserve the original `Host` header** (or send `X-Forwarded-Host`). Preview routing matches
  the host; the proxy also forwards `X-Forwarded-Host` to the host API when missing.
- **Forward `X-Forwarded-Proto`** (`https` for TLS requests). The web proxy forwards it to the
  host and uses it for preview URLs. Note that the session controller sets the refresh cookie's
  `Secure` flag from the request URL scheme it receives (`https:`), not from this header; if TLS
  terminates before the web proxy, the cookie is issued without `Secure`.
- **Allow WebSocket upgrades** on `/api/*` (the web server handles `Sec-WebSocket-Protocol` and
  bridges to the upstream).
- **Do not buffer SSE / event streams.** The dev proxy sets `Cache-Control: no-cache,
  no-transform` and `X-Accel-Buffering: no` for `text/event-stream`; configure your proxy similarly
  if it buffers proxied responses.
- **Set `PUBLIC_URL`** to the public origin for callbacks, relay hints, and preview host suffix.
- For browser previews, add wildcard DNS and TLS for `*.<prefix>.<hostname>` (see
  [Preview gateway wildcard](/install/dokploy/#preview-gateway-wildcard)); static files served
  directly by the web server already include `X-Frame-Options: DENY` for the main app, while
  preview responses are served by the host's preview gateway.

## Pairing workers

Workers are additional machines that run their own `harnesys-host` process and connect to the
organization's relay to execute runs placed on them. A worker does not serve the organization
desk; opening its URL shows **This machine is a worker node** with a link to the relay.

Issue an invite on the relay:

- UI: **Settings → Hosts** (under Infrastructure), click **Invite worker**, enter a **Worker
  name**, click **Issue invite**. The dialog shows a join card with **Relay URL**, **Org ID**, and
  an 8-character **Code** (alphabet excludes ambiguous characters); active codes are listed under
  **Worker invites** and can be revoked. TTL defaults to 15 minutes and is capped at 1440 minutes
  where the API accepts `ttlMin`; a code is single-use.
- CLI: `harnesys host invite --org <orgId> --name <nodeName> [--ttl 15]`. Requires a saved login
  session (`harnesys login <relayUrl>`). Prints the code, expiry, and an enroll command.

Enroll the worker:

- UI on the worker: first-run gate **Join with invite** (or the org switcher's join flow), then
  enter **Relay URL**, **Organization ID**, **Invite code**, and **Name for this machine**, and
  click **Join organization**. The worker writes its identity to
  `$HARNESYS_HOME/nodes/<orgId>.json` with mode `0600`, connects to the relay, and navigates to the
  worker page.
- CLI: `harnesys host enroll <relayUrl> <code> --org <orgId> --name <nodeName>` posts to the local
  host's `/api/discovery/pair` and prints the node id; it requires the local host to be running and
  a saved session.
- **Provision over SSH:** add an **SSH host** under Settings → Hosts, then run the provision
  wizard. It runs a doctor over SSH, installs missing system dependencies, runs `install.sh` with
  `--no-path-hint` on the target (optionally uploading release assets for `upload` download mode),
  writes `~/.harnesys/host.env` with mode `0600`, installs the service unit, optionally opens a
  reverse SSH tunnel (`tunnel` connectivity, default suggested port from doctor), pairs the node
  with the relay, waits for it to come online via WebSocket, and migrates SSH sources to
  host-bound sources on the new worker. Direct connectivity requires the worker to reach the relay
  URL.

Related host commands:

| Command | Behavior |
| --- | --- |
| `harnesys host doctor` | Checks local home/identity/session health; exits 1 on warnings. |
| `harnesys host retarget --org <orgId> <newRelayUrl>` | Updates the worker's `nodes/<orgId>.json` relay URL through the local host. |
| `harnesys host promote --org <orgId> --target-node <nodeId> --relay-url <url>` | Starts relay promotion to a worker; prints a promote token and expiry. |
| `harnesys host promote --org <orgId> --accept --from <url> --token <token>` | Accepts promotion on the target; it becomes the relay. |
| `harnesys host doctor` / `harnesys owner init` / `harnesys login <relayUrl>` | See [CLI](/cli/). |

Execution profiles decide which nodes accept runs; see [Fleet](/fleet/fleet/),
[Profiles](/fleet/profiles/), and [Relay promotion](/fleet/relay/).
