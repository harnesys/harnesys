---
title: "Docker and Compose"
description: "Compose files, images and tags, the unified and split stacks, ports, volumes, environment variables, health checks, and upgrades."
order: 3
---

# Docker and Compose

## Images and tags

The release workflow (`docker-publish.yml`) builds three images for `linux/amd64` and
`linux/arm64` and publishes each with `latest` and the semver version tag without the leading `v`
(for example `0.41.3`):

- `ghcr.io/harnesys/harnesys` — unified image (`deploy/unified.Dockerfile`)
- `ghcr.io/harnesys/host` — host API only (`deploy/host.Dockerfile`)
- `ghcr.io/harnesys/web` — web proxy and SPA (`deploy/web.Dockerfile`)

All three Dockerfiles build from the repository root as context. The split Compose files use
`ghcr.io/harnesys/host` and `ghcr.io/harnesys/web`; `deploy/docker-compose.image.yml` references
the published `ghcr.io/harnesys/host:latest` and `ghcr.io/harnesys/web:latest` images.

Runtime contents:

- **Unified image** — Debian/glibc base, Bun, git, Node/npm, curl, zsh/bash, unzip, OpenSSH
  client, headless Chromium libraries, `uv`/`uvx`, rustup proxies, pinned ripgrep, built-in
  add-ons, and the ops/debug toolchain (unless built with `--build-arg HARNESYS_OPS_TOOLS=0`).
  `HOME=/data` so user-level state survives container replacement. Entrypoint is
  `deploy/start.sh`.
- **Host image** — same Debian/glibc runtime packages and toolchains, built-in add-ons and
  ripgrep, `HARNESYS_HOME=/data`, `HOME=/data`, volume `/data`, `EXPOSE 47474`, runs
  `bun apps/server/src/main.ts`.
- **Web image** — Alpine builder compiles the WebUI, runtime image is `oven/bun:1.5.0-alpine` with
  the static build at `/srv/dist` and `apps/webui/server/index.ts` serving the SPA, `/api` proxy,
  WebSocket proxy, and preview hosts on port `8080`.

## Docker Compose

The repository ships several Compose files under `deploy/`:

| File | Services | Use |
| --- | --- | --- |
| `deploy/docker-compose.yml` | `host` (built), `web` (built), `postgres` (`pgvector/pgvector:pg18`), optional `searxng` profile | Local/single-server stack built from source. |
| `deploy/docker-compose.unified.yml` | `app` (`ghcr.io/harnesys/harnesys:latest`), `postgres` | Paste-ready Dokploy/VPS stack with one app container. |
| `deploy/docker-compose.image.yml` | `host` (`ghcr.io/harnesys/host:latest`) + `web` (`ghcr.io/harnesys/web:latest`) | Split stack from published images. |
| `deploy/docker-compose.host.yml` | `host` (built) | Host API only, SQLite by default or external Postgres. |
| `deploy/docker-compose.searxng.yml` | `app`, `postgres`, `searxng` (internal only) | Unified image plus self-hosted SearXNG for web search; config is inline (JSON API enabled, limiter off). |
| `deploy/searxng/settings.yml` | — | SearXNG config mounted by the `search` profile in `deploy/docker-compose.yml` and the dev stack. |
| `deploy/dev/docker-compose.yml` | `dev`, `postgres`, optional `searxng` | Containerized development stand. |

```mermaid
flowchart LR
  subgraph split["Split stack"]
    Browser1["Browser or reverse proxy"] -->|"WEB_PORT 8080"| Web1["web container: SPA, /api, WebSocket and preview proxy"]
    Web1 -->|"UPSTREAM http://host:47474"| Host1["host container: harnesys-host on internal port 47474"]
    Host1 -->|"DATABASE_URL postgres:5432"| Postgres1["postgres container: pgvector/pgvector:pg18"]
    Host1 --> Data1["volume harnesys-data at /data"]
    Postgres1 --> PgData1["volume harnesys-postgres"]
  end
  subgraph unified["Unified stack"]
    Browser2["Browser or reverse proxy"] -->|"port 8080"| App2["app container: web and host together"]
    App2 -->|"postgres:5432"| Postgres2["postgres container"]
    App2 --> Data2["HARNESYS_DATA_DIR bind mount at /data"]
    Postgres2 --> PgData2["volume harnesys-postgres"]
  end
```

Basic split stack:

```bash
POSTGRES_PASSWORD=$(openssl rand -hex 24) \
  docker compose -f deploy/docker-compose.yml up -d --build
```

`POSTGRES_PASSWORD` is required on every invocation of the bundled-Postgres files (Compose
fails interpolation if unset). It is embedded in the `DATABASE_URL`, so use a URL-safe value such
as hex from `openssl rand -hex 24`, not base64. Put it in `deploy/.env` or export it.

To run the split stack on SQLite while keeping the Postgres container:

```bash
STORAGE=sqlite POSTGRES_PASSWORD=$(openssl rand -hex 24) \
  docker compose -f deploy/docker-compose.yml up -d --build
```

The host-only file needs no Postgres by default:

```bash
docker compose -f deploy/docker-compose.host.yml up -d --build
# or with an external Postgres:
DATABASE_URL=postgres://harnesys:password@db.example.com:5432/harnesys \
  docker compose -f deploy/docker-compose.host.yml up -d --build
```

The `search` profile in `deploy/docker-compose.yml` starts SearXNG bound to `127.0.0.1` port
`${SEARXNG_PORT:-8888}` and mounts `./searxng` read-only at `/etc/searxng`:

```bash
docker compose -f deploy/docker-compose.yml --profile search up -d
```

In `deploy/docker-compose.searxng.yml`, SearXNG has no published port and is reachable only on the
Compose network at `http://searxng:8080`; the file also uses an inline config with JSON formats
enabled. After startup, configure search in the UI (Settings → Browser → `searxng` provider with
URL `http://searxng:8080`).

### Development stack

The containerized dev stand bind-mounts the repository at `/app` and runs `bun install && bun run
dev` (host API with `bun --watch` + Vite) with its own home and volumes
(`dev-node-modules`, `dev-data`, `dev-postgres-data`):

```bash
docker compose -f deploy/dev/docker-compose.yml up -d --build
# Web UI: http://localhost:5173
# API: http://localhost:47473
```

It publishes `DEV_SERVER_PORT` (default `47473`) and `DEV_UI_PORT` (default `5173`) on
`127.0.0.1`, and Postgres on `127.0.0.1:${DEV_POSTGRES_PORT:-55432}`. SQLite under `/data` stays
the default; set `DEV_DATABASE_URL` to activate the bundled Postgres. Without Docker, `bun run dev`
does the same on the host and uses `~/.harnesys-dev` (override with `DEV_HARNEYSYS_HOME`).

## Unified image

`deploy/unified.Dockerfile` builds the single-container deployment used by
`deploy/docker-compose.unified.yml` and `deploy/docker-compose.searxng.yml`. At runtime,
`deploy/start.sh`:

- with `HARNESYS_WEB_ENABLED=false`: runs only `bun apps/server/src/main.ts` on port `47474` and
  exits with an error if `OWNER_PASSWORD` is not set;
- otherwise: starts the host and web processes together, traps `TERM`/`INT`, and exits non-zero
  if either child exits, which lets Docker restart the container.

The container exposes `8080` (web) and `47474` (host) and runs as the non-root `harnesys` user
(UID `1000`, GID `1000`). Its built-in health check probes both `http://127.0.0.1:8080/healthz` and
`http://127.0.0.1:47474/health/ready` when web is enabled, or
`http://127.0.0.1:47474/health/ready` when `HARNESYS_WEB_ENABLED=false`. The host connects to
Postgres through the bundled service name `postgres:5432` when using the Compose files.

## Host and web split

In `deploy/docker-compose.yml`:

- `postgres` stores data in the named volume `harnesys-postgres` and must pass
  `pg_isready -U harnesys -d harnesys` before `host` starts.
- `host` exposes `47474` only on the internal network, mounts `harnesys-data:/data`, runs the
  host image, and waits for Postgres health. It has no published port in this stack.
- `web` publishes `${WEB_PORT:-8080}:8080`, depends on `host` health, sets
  `HARNESYS_UPSTREAM=${UPSTREAM:-http://host:47474}`, serves the SPA from `/srv/dist`, and proxies
  `/api/*` and WebSocket upgrades.

`deploy/docker-compose.image.yml` keeps the same `host`/`web` split using the published images
and `expose` only; attach your reverse proxy to `web:8080`.

In both split stacks the web container reaches the host over the Compose network rather than
loopback, so the loopback-only UI owner-init cannot be used through the split stack. The host
service forwards `OWNER_PASSWORD`, `OWNER_LOGIN`, and `OWNER_NAME` instead: set
`OWNER_PASSWORD` (and optionally the login/name) before first boot and the host creates the owner
at startup only while no users exist. You can also call
`POST http://127.0.0.1:47474/api/session/owner/init` from inside the host container (loopback)
while no users exist.

## Volumes and data

| Compose stack | Volume / mount | Container path | Contents |
| --- | --- | --- | --- |
| `docker-compose.yml` | `harnesys-data` | `/data` | `HARNESYS_HOME`: org DBs, workspace files, skills, keys, logs. |
| `docker-compose.yml` | `harnesys-postgres` | `/var/lib/postgresql` | PostgreSQL data for the bundled DB. |
| `docker-compose.host.yml` | `harnesys-data` | `/data` | Host data home. |
| `docker-compose.unified.yml` | `${HARNESYS_DATA_DIR:-~/.harnesys}` (bind mount) | `/data` | Host data home; defaults to the same directory the desktop app uses. |
| `docker-compose.searxng.yml` | `${HARNESYS_DATA_DIR:-~/.harnesys}` + `harnesys-postgres` | `/data`, `/var/lib/postgresql` | Same as unified plus DB volume. |
| `docker-compose.image.yml` | `harnesys-data` | `/data` | Host data home. |
| Dev stack | `dev-data`, `dev-node-modules`, `dev-postgres-data` | `/data`, `/app/node_modules` | Dev state and modules. |

Set `HARNESYS_DATA_DIR` to an absolute path in production so the bind mount is unambiguous.
Postgres mode keeps files, add-on `data.db` files, toolchain installs, logs, `master.key`, and
`push-vapid.json` under `/data`; only identity/machine/org tables move to Postgres.

### Single-node control plane

Harnesys runs as a **single-node control plane**. Do not run multiple `harnesys-host` (or
unified `app`) replicas against the same Postgres database or `/data` volume — horizontal
multi-replica scaling of the control plane is not supported because in-memory run orchestration,
SSE event buses, fleet WebSocket hub state, and local workspace/add-on files belong to one host
instance. To scale execution across machines, pair remote worker nodes to the single relay host
instead.

## Environment variables

Compose interpolation and container variables used by the shipped files:

| Variable | Where | Meaning |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | Compose | Required URL-safe password for the bundled Postgres user `harnesys`, database `harnesys`. |
| `STORAGE` | host/app | `sqlite` forces SQLite; `postgres` requires `DATABASE_URL`; empty with `DATABASE_URL` selects Postgres; unknown values fail boot. |
| `DATABASE_URL` | host/app | Postgres connection string; in bundled stacks it is `postgres://harnesys:${POSTGRES_PASSWORD}@postgres:5432/harnesys`. |
| `HARNESYS_HOME` | host/app | Data home inside the container (`/data`). |
| `HARNESYS_MASTER_KEY` | host/app in split/host files | Base64 32-byte vault master key; if unset, a key is generated at `/data/master.key`. |
| `HARNESYS_WEB_ENABLED` | unified/searxng | `true` (default) serves host + web; `false` runs API only on `47474` and requires `OWNER_PASSWORD`. |
| `OWNER_PASSWORD`, `OWNER_LOGIN`, `OWNER_NAME` | all app/host services (split, host-only, unified, searxng, dev) | First owner bootstrap at boot; ignored once any user exists. Defaults `owner` / `Owner`. |
| `PUBLIC_URL` | host/web | Public origin for callbacks, relay hints, and the preview host suffix. |
| `PREVIEW_SUBDOMAIN_PREFIX` | host/web | Default `preview`; empty string uses `<token>.<hostname>`. |
| `PORT`, `WEB_PORT`, `UPSTREAM` | Compose interpolation | Published host port (`47474`), published web port (`8080`), web upstream URL (`http://host:47474`). |
| `HARNESYS_WEB_PORT` / `WEB_PORT` | web | Web listener port (`8080`). |
| `HARNESYS_WEB_STATIC` / `STATIC_DIR` | web | Static SPA directory (`/srv/dist`). |
| `HARNESYS_UPSTREAM` / `UPSTREAM` | web | Host API origin (`http://host:47474` or `http://127.0.0.1:47474`). |
| `HARNESYS_DATA_DIR` | unified/searxng | Host directory bind-mounted at `/data`. |
| `HARNESYS_VAPID_SUBJECT`, `HARNESYS_VAPID_PUBLIC_KEY`, `HARNESYS_VAPID_PRIVATE_KEY` | host env contract | Web Push override; auto-generated in `/data/push-vapid.json` when unset. Add them to your service environment if needed. |
| `SEARXNG_PORT`, `SEARXNG_SECRET` | searxng optional | Published local SearXNG port (default `8888`) and secret. |

The unified image's ops toolchain is controlled at build time with
`--build-arg HARNESYS_OPS_TOOLS=0`.

## Health checks

| Service | Check | Interval / timeout / retries / start period |
| --- | --- | --- |
| `postgres` | `pg_isready -U harnesys -d harnesys` | 10s / 5s / 10 / 10s |
| `host` (split/host files) | `fetch('http://127.0.0.1:47474/health/ready')` ok | 10s / 5s / 6 / 20s |
| `web` (split/image files) | `fetch('http://127.0.0.1:8080/healthz')` ok | 10s / 5s / 6 / 10s |
| `app` (unified image) | `fetch` of both `8080/healthz` and `47474/health/ready` (or `47474/health/ready` when web is disabled) | 10s / 5s / 6 / 30s |
| `searxng` | `wget -qO- http://localhost:8080/healthz` | 30s / 10s / 3 / 15s |

Host routes: `/health/live` (dependency-free liveness) and `/health/ready` (readiness with a
`SELECT 1` storage check), `/metrics` (Prometheus text), `/openapi.json`, and `/api/health`
(JSON status with storage capabilities). Web: `/healthz`.
If host readiness fails, the web container does not start (`depends_on: condition:
service_healthy`).

## Upgrades

1. Back up first: download an organization archive from the UI or snapshot the data volume /
   run `pg_dump` for Postgres. See [Backup and restore](/install/backup/).
2. **One-time `/data` ownership migration (upgrading from root containers):** The `host` and
   unified (`app`) images run as non-root user `harnesys` (UID `1000`, GID `1000`), and the `web`
   image runs as non-root `bun` with `read_only: true`. All shipped Compose services drop Linux
   capabilities (`cap_drop: [ALL]`), enable `no-new-privileges:true`, and set
   `stop_grace_period: 20s`. If your existing `/data` bind mount or volume was created by an
   older root container, fix ownership once before starting the upgraded container:

   ```bash
   # Bind mount (replace with your HARNESYS_DATA_DIR):
   chown -R 1000:1000 /path/to/harnesys-data

   # Docker named volume:
   docker run --rm -v harnesys-data:/data alpine chown -R 1000:1000 /data
   ```
3. Pull the new image and recreate:

   ```bash
   docker compose -f deploy/docker-compose.unified.yml pull
   docker compose -f deploy/docker-compose.unified.yml up -d
   ```

   For source-built split stack: `docker compose -f deploy/docker-compose.yml build --pull && docker compose -f deploy/docker-compose.yml up -d`.
   For the host-only file (built locally): `docker compose -f deploy/docker-compose.host.yml build --pull && docker compose -f deploy/docker-compose.host.yml up -d`.
4. Pin a semver tag (for example `ghcr.io/harnesys/harnesys:0.43.3`) instead of `:latest` when
   you want upgrades to be explicit; the unified compose file sets `pull_policy: always`, so a
   redeploy pulls the tag you specify.
5. Migrations run at host startup. SQLite org migrations create `.bak-<timestamp>` backups in the
   org directory and keep the three newest; Postgres migrations are recorded in a ledger. Downgrade
   migrations are not implemented — restore a pre-upgrade backup if you must return to an older
   version.
6. The `SERVER_PORT`/ports and volume paths stay stable across upgrades; keep the same `/data`
   mount and Postgres volume, and preserve `master.key` (or `HARNESYS_MASTER_KEY`) or vault
   secrets will not decrypt.
