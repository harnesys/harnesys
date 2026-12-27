---
title: "Installation options"
description: "The four supported ways to run Harnesys — desktop app, Docker, server binaries with CLI, and the installable PWA — and what each includes."
order: 0
---

# Installation options

Harnesys is distributed in four forms. All of them use the same host API, storage rules, and web
UI; they differ in what is bundled and how updates are applied.

## Desktop app

A Tauri application for macOS (13+), Windows (x64/arm64), and Linux (x86_64 AppImage/deb). It
bundles the WebUI and an external `harnesys-host` sidecar plus bundled assets and ripgrep, starts
the sidecar on `127.0.0.1:47474` when no host is already listening, keeps a tray menu of agents,
supports auto-start and signed auto-update, and stores data in `~/.harnesys` by default. See
[Desktop app](/install/desktop/).

## Docker

- **Unified image** (`ghcr.io/harnesys/harnesys:latest` and semver tags, linux/amd64 and
  linux/arm64): host API + SPA + `/api` proxy in one container, started by `deploy/start.sh`,
  listening on `8080` (web) and internally on `47474` (host). `HARNESYS_WEB_ENABLED=false` turns
  it into a host-only container.
- **Split images** (`ghcr.io/harnesys/host` and `ghcr.io/harnesys/web`, also published for
  linux/amd64 and linux/arm64) built from `deploy/host.Dockerfile` and `deploy/web.Dockerfile` in
  `deploy/docker-compose.yml`, or pulled from the registry in `deploy/docker-compose.image.yml`.
- Compose files bundle `pgvector/pgvector:pg18`, add optional SearXNG profiles, and wire
  PostgreSQL through `DATABASE_URL` with a required `POSTGRES_PASSWORD`.
- Dokploy users can paste ready Compose files (`deploy/docker-compose.unified.yml`,
  `deploy/docker-compose.image.yml`, `deploy/docker-compose.searxng.yml`) or deploy
  `deploy/docker-compose.host.yml`.

See [Docker and Compose](/install/docker/) and [Deploy on Dokploy](/install/dokploy/).

## Server binaries and CLI

`scripts/install.sh` downloads release binaries for Linux/macOS (`x64`/`arm64`):
`harnesys-host`, `harnesys-web`, `harnesys`, a `harnesys-assets-<os>-<arch>.tar.gz` payload
(bundled add-ons, presets, skills, workflows, ripgrep), and `client-dist.tar.gz` (the built SPA)
into `${HARNESYS_PREFIX:-$HOME/.local/bin}` with SHA-256 verification from
`harnesys-SHA256SUMS`. The SPA is unpacked to `${PREFIX}/web/dist`, which `harnesys-web` uses by
default when `HARNESYS_WEB_STATIC` is unset.

`harnesys-host` serves the API; `harnesys-web` serves the SPA and proxies `/api`; `harnesys`
provides login, owner init, host invite/enroll/retarget/promote/doctor, and update commands.
Workers can be installed manually or provisioned over SSH from the Hosts page. See
[Server binaries](/install/server/).

## Install as an app (PWA)

Any HTTPS-served web desk can be installed as a standalone app in the browser. It uses
`site.webmanifest`, a production-only service worker, a cached app shell, offline fallback, and
Web Push. This does not install a backend: the host still runs on your desktop, server, or
container. See [Install as an app](/install/pwa/).

## Which option to choose

| Situation | Use |
| --- | --- |
| One person on one computer, auto-updates and tray | [Desktop app](/install/desktop/) |
| Team server or VPS with UI and PostgreSQL | [Docker and Compose](/install/docker/) or [Dokploy](/install/dokploy/) |
| Headless API host, custom systemd/launchd, core-only server | [Server binaries](/install/server/) |
| Quickest localhost check without installing the app | `bun run dev` from a checkout: UI on `5173`, API on `47473`, data under `~/.harnesys-dev` |
| Phone/tablet access or app-like browser window | [PWA](/install/pwa/) on top of any HTTPS server install |
| Deploying to a VPS through Dokploy | [Deploy on Dokploy](/install/dokploy/) |

Before installing, check [Requirements](/install/requirements/) and plan
[Backup and restore](/install/backup/) and [Updates](/install/updates/).
