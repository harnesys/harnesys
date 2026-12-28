---
title: "Deploy on Dokploy"
description: "Deploying Harnesys on Dokploy with the unified or split Compose files, domains and TLS, wildcard preview routing, environment variables, updates, and backups."
order: 4
---

# Deploy on Dokploy

## Overview

Dokploy runs Docker Compose services and manages domains/TLS. The repository includes
paste-ready Compose files under `deploy/`:

- `deploy/docker-compose.unified.yml` — one prebuilt `ghcr.io/harnesys/harnesys:latest` app
  container (host API + SPA + `/api` proxy) plus bundled PostgreSQL (`pgvector/pgvector:pg18`).
- `deploy/docker-compose.searxng.yml` — the same stack plus an internal-only SearXNG service for
  the web search pack.
- `deploy/docker-compose.image.yml` — split stack using the published `ghcr.io/harnesys/host:latest` and `ghcr.io/harnesys/web:latest` images.
- `deploy/docker-compose.host.yml` — host API only (no web UI), SQLite by default or external
  Postgres.

`deploy/docker-compose.unified.yml` and `deploy/docker-compose.searxng.yml` run the unified
image. `deploy/start.sh` supervises the host and web processes: both must stay alive or the
container exits for Docker to restart it. With `HARNESYS_WEB_ENABLED=false` it runs the host API
only and requires `OWNER_PASSWORD` at boot.

Harnesys runs as a **single-node control plane**: keep the `app` / `host` replica count at `1`.
Horizontal multi-replica scaling against a shared Postgres database is not supported; attach
remote worker nodes to the single relay host to distribute agent execution across machines.

## Single container

1. In Dokploy choose **Create Service → Compose → Raw** and paste
   `deploy/docker-compose.unified.yml`.
2. Set environment variables in the **Environment** tab. Required: `PUBLIC_URL` (your HTTPS
   origin), `POSTGRES_PASSWORD` (URL-safe; generate with `openssl rand -hex 24`), and optionally
   `OWNER_PASSWORD` to create the first owner at boot. The owner is created only while no users
   exist; afterwards `OWNER_PASSWORD` is ignored. Optional: `PREVIEW_SUBDOMAIN_PREFIX` (default
   `preview`), `OWNER_LOGIN` / `OWNER_NAME`, `STORAGE`, `HARNESYS_DATA_DIR`.
3. In the **Domains** tab, add your hostname pointing to service `app`, port `8080`, with HTTPS
   enabled.
4. Deploy. The first owner can be bootstrapped via `OWNER_PASSWORD`, or created in the UI's
   **Create the owner account** screen while no users exist (the bundled web process forwards to
   the host over `127.0.0.1`, satisfying the loopback-only owner init).

The app service mounts `${HARNESYS_DATA_DIR:-~/.harnesys}` at `/data` so host state persists across
redeploys, and declares `expose` for `8080` and `47474` without publishing host ports. The
bundled Postgres stores data in the `harnesys-postgres` volume. `HARNESYS_WEB_ENABLED=false` makes
the same image an API-only host on port `47474`.

To add SearXNG, use `deploy/docker-compose.searxng.yml` instead: it adds an internal `searxng`
service (no published port) with JSON search enabled and limiter off, and no dependency from the
app to SearXNG so a broken search service does not block boot. In the UI configure **Settings →
Browser** provider `searxng` with URL `http://searxng:8080`.

## Domain and TLS

- Terminate TLS at Dokploy/Traefik and forward HTTP to `app:8080` (unified) or `web:8080`
  (split). The web process proxies `/api/*` and WebSocket upgrades to the host, forwarding
  `x-forwarded-host` and `x-forwarded-proto`. Preview URLs use the forwarded proto, while the
  session controller marks the refresh cookie `Secure` based on the request URL scheme it
  receives (`https:`); when TLS terminates before the web proxy, the backend request is HTTP.
- Set `PUBLIC_URL=https://your-domain` to the exact public origin (no trailing slash needed). It
  is used for callback URLs, relay hints, and to derive the browser preview hostname. Without
  `PUBLIC_URL`, preview host matching derives from `localhost`.
- Keep the host port `47474` private unless you deliberately run API-only mode with a separate
  domain pointing to `host:47474`.

## Preview gateway wildcard

Browser previews in threads open at `<token>.<previewDomain>`. The web server derives
`previewDomain` from `PUBLIC_URL` and `PREVIEW_SUBDOMAIN_PREFIX`:

- default prefix `preview` with `PUBLIC_URL=https://harnesys.example.com` →
  `preview.harnesys.example.com`, so preview URLs are
  `<token>.preview.harnesys.example.com`;
- empty prefix → `harnesys.example.com`, so preview URLs are
  `<token>.harnesys.example.com`.

To serve previews on Dokploy:

1. Add a wildcard DNS record for `*.<prefix>.<your-domain>` (or `*.<your-domain>` when the prefix
   is empty) resolving to the Dokploy host. `sslip.io` names cannot pass DNS-01 challenges.
2. Issue a wildcard certificate with a DNS-01 resolver for the same wildcard name.
3. Add a domain route in Dokploy for the wildcard host to service `app` (or `web`) on port `8080`
   with HTTPS enabled.
4. Keep the regular domain route for the desk on the same service/port.

The web server checks the incoming `Host` (then the first `X-Forwarded-Host`) for a single-label
subdomain under `previewDomain` and forwards matching requests to the host's preview gateway
(which serves static, proxy, and external preview sessions by token; WebSocket is supported for
proxy previews but not static/external previews). Non-matching hosts go to the normal SPA and
`/api` proxy.

## Compose deployment

Paste a Compose file into Dokploy's Compose service in Raw mode, or set the Compose file path to a
file in a repository deployment:

- **Unified (recommended):** `deploy/docker-compose.unified.yml` (or
  `deploy/docker-compose.searxng.yml`). Domain → `app:8080`.
- **Host-only API:** `deploy/docker-compose.host.yml` builds `host` from
  `deploy/host.Dockerfile`, publishes `${PORT:-47474}:47474`, and uses SQLite by default. Set
  `DATABASE_URL` for external Postgres; `STORAGE=sqlite` always wins over `DATABASE_URL` and
  `STORAGE=postgres` without `DATABASE_URL` is a boot error. Domain → `host:47474`.
- **Split prebuilt images:** `deploy/docker-compose.image.yml` references the published
  `ghcr.io/harnesys/host:latest` and `ghcr.io/harnesys/web:latest` images and exposes
  `47474`/`8080` without published ports; domain → `web:8080`. The Docker publish workflow builds
  and pushes the unified, host, and web images for `linux/amd64` and `linux/arm64`. Set
  `OWNER_PASSWORD` (and optionally `OWNER_LOGIN`/`OWNER_NAME`) before first boot; the split web
  container reaches the host over the Compose network, so first-owner setup uses
  `OWNER_PASSWORD` at boot rather than the loopback-only signup screen.

Both single-app stacks require `POSTGRES_PASSWORD` even when `STORAGE=sqlite`, because the bundled
Postgres service still starts (and is ignored by the app). `HARNESYS_WEB_ENABLED=false` is
available on the unified/searxng stacks for worker/relay nodes without the web UI.

## Environment variables

| Variable | Required | Default / notes |
| --- | --- | --- |
| `PUBLIC_URL` | Yes for TLS/previews/webhooks | Public `https://` origin. |
| `POSTGRES_PASSWORD` | Yes on bundled-Postgres stacks | URL-safe secret (hex recommended); embedded in `DATABASE_URL` as `postgres://harnesys:${POSTGRES_PASSWORD}@postgres:5432/harnesys`. |
| `OWNER_PASSWORD` | Recommended / required when web disabled | Creates the first owner at boot while no users exist; ignored after. Required by `start.sh` when `HARNESYS_WEB_ENABLED=false`. |
| `OWNER_LOGIN`, `OWNER_NAME` | No | Defaults `owner` and `Owner`. |
| `PREVIEW_SUBDOMAIN_PREFIX` | No | Default `preview`; empty string gives `<token>.<hostname>`. |
| `HARNESYS_WEB_ENABLED` | No | Unified image only; default `true`; `false` runs API on `47474` only. |
| `STORAGE` | No | Empty (Postgres if `DATABASE_URL` is set), `sqlite`, or `postgres`. |
| `HARNESYS_DATA_DIR` | No | Host directory bound to `/data` in unified/searxng; default `~/.harnesys`. Use an absolute path in production. |
| `SEARXNG_SECRET` | Yes on `docker-compose.searxng.yml` | Required SearXNG secret (`openssl rand -hex 24`); no built-in default. |
| `HARNESYS_METRICS_TOKEN` | No | Bearer token required for `GET /metrics` when `NODE_ENV=production`. |
| `HARNESYS_MASTER_KEY` | No | Base64 32-byte vault key for split/host compose files; unified bind mount stores `master.key` in `/data`. |
| `PORT` | No | Host-only Compose published port, default `47474`. |

Note that `deploy/docker-compose.unified.yml` does not forward VAPID environment variables; if
you need to override the auto-generated VAPID keys, add them to the `app` service environment
yourself.

## Updates and backups

**Updates.** The unified app service uses `pull_policy: always`, so redeploying/recreating the
service pulls the configured tag. Pin the image to a semver tag (for example
`ghcr.io/harnesys/harnesys:0.41.5`) to control when upgrades happen; otherwise `:latest` is
pulled. Back up before updating. Host startup applies SQLite/Postgres migrations; SQLite org
migrations write `.bak-<timestamp>` copies beside `org.db` (three kept). Downgrades are not
supported by migrations — restore the pre-upgrade data instead. The desk shows an update toast
and release notes from GitHub releases, but does not update the container itself.

**Backups.** Data lives in two places:

1. `${HARNESYS_DATA_DIR:-~/.harnesys}` bind-mounted at `/data` — org data directory, workspaces,
   skills, plugins, logs, `master.key`, `push-vapid.json`, and in SQLite mode the databases.
2. The `harnesys-postgres` named volume — PostgreSQL data in the bundled stack (`/var/lib/postgresql`).

Use **Settings → General → Backup & restore** on the relay to download an organization archive
(manifest, `org.db` snapshot, and selected source files) or the database file; see
[Backup and restore](/install/backup/) for archive contents, restore behavior, and external path
remapping. For whole-stack disaster recovery, snapshot both the host bind directory and the
Postgres volume (or `pg_dump` the database), and preserve `master.key` — restored backups keep
vault secrets encrypted with the original key. Restoring on a new machine with a different master
key will leave secrets undecryptable.
