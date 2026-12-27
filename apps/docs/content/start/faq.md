---
title: "FAQ"
description: "Short factual answers about getting started, operating a host, security and privacy, licensing, and common failures."
order: 8
---

# FAQ

## Getting started

**What do I need to run Harnesys?** Either the desktop app (macOS 13+, Windows x64/arm64, or
Linux x86_64 AppImage/deb), Docker with Compose, or the `harnesys-host` / `harnesys-web` release
binaries on Linux/macOS x64/arm64. See [Requirements](/install/requirements/).

**Do I need Docker?** No. The desktop app bundles the host as a sidecar, and server binaries run
standalone. Docker Compose adds a bundled PostgreSQL and optional SearXNG.

**Do I need an account or cloud service from Harnesys?** No. Accounts and sessions are stored in
the host's identity database. You configure model providers (hosted APIs or local runtimes such
as Ollama) per organization.

**Can I use a local model without an API key?** Yes. Choose a local driver such as Ollama and
leave the API key empty; the onboarding form says to leave it empty for runtimes that do not need
a key. See [Local models](/models/local/).

**How is the first owner account created?** The browser UI shows **Create the owner account** only
while no users exist, and the owner-init endpoint accepts loopback peers only. For headless
deployments set `OWNER_PASSWORD` before first boot; `OWNER_LOGIN` defaults to `owner` and
`OWNER_NAME` to `Owner`. Once any user exists, `OWNER_PASSWORD` is ignored. You can also run
`harnesys owner init` on the host.

**How do I join an existing organization?** Choose **Join with invite** on the first-run gate and
enter the relay URL, organization ID, and invite code issued on the relay (Settings → Hosts →
Invite worker), or run `harnesys host enroll <relayUrl> <code> --org <orgId> --name <name>`. See
[Pairing workers](/install/server/#pairing-workers).

**I skipped connecting a model in onboarding. Can I continue?** Open Settings → Providers to add
a provider and attach at least one model, then continue setup from the home banner or create an
agent.

## Running and operations

**Which ports does it use?** The host defaults to `47474` (`SERVER_HOST=0.0.0.0`,
`SERVER_PORT=47474`); the web proxy defaults to `8080`; the development stand uses `47473` for
the API and `5173` for Vite. See [Requirements](/install/requirements/).

**Where is data stored?** Under `HARNESYS_HOME`, default `~/.harnesys`; Docker images set it to
`/data`. SQLite org databases, identity/machine databases, workspaces, skills, keys, and logs
live there. See [Data paths](/reference/paths/).

**SQLite or PostgreSQL?** SQLite is the bare-host default. `STORAGE=sqlite` always wins even if
`DATABASE_URL` is set. `STORAGE=postgres` requires `DATABASE_URL`; `DATABASE_URL` alone selects
Postgres; an unknown `STORAGE` value is rejected at boot. The Compose stack bundles
`pgvector/pgvector:pg18`; set `STORAGE=sqlite` on the same stack to ignore the bundled Postgres.
Even in Postgres mode, source workspaces and add-on data files remain on the host data
directory.

**What happens on upgrade?** SQLite migrations run at startup and create per-org `.bak-<stamp>`
copies (three most recent kept); PostgreSQL migrations are tracked in a ledger. The desktop app
updates itself from signed GitHub releases; server installs update with the container image or
`harnesys update`. Always take a backup first. See [Updates](/install/updates/).

**How do I back up an organization?** On the relay, open **Settings → General → Backup & restore**
and use **Download backup** (a `.tar.gz` with manifest, `org.db`, and selected source files) or
**Download database**. Restoring creates a new local copy with the same id; the id must be free.
See [Backup and restore](/install/backup/).

**Why is my run queued or waiting?** Runs queue for capacity/budget limits, placement on
execution-profile nodes, or because they are parked for approvals (`needs_input` / `waiting`).
Check Inbox, Settings → Limits, and the placement queue in [Execution profiles](/fleet/profiles/).

**Can server installs auto-update from the browser?** No. The desk shows a toast and release notes
from GitHub releases, but the operator must run `docker compose pull && docker compose up -d` or
`harnesys update` on the host.

## Security and privacy

**Where are passwords and sessions kept?** Passwords are stored as argon2id hashes in the host
identity store. Login returns a bearer access token and sets an HTTP-only refresh cookie scoped
to `/api/session`, `SameSite=Strict`, marked `Secure` when the host request URL is `https:`.
Sessions can be listed and revoked under Settings → Account. After 5 failed logins within 15
minutes an account is locked for 15 minutes (HTTP 423 `ACCOUNT_LOCKED`); 30 failures from a
source within the window trigger `LOGIN_RATE_LIMITED` (HTTP 429).

**How are vault secrets protected?** The host encrypts vault entries with a 32-byte master key.
By default the key is generated once at `HARNESYS_HOME/master.key` (`0600`); set
`HARNESYS_MASTER_KEY` to supply a base64 32-byte key. An invalid key length fails with
`Invalid master key length` (`SecretLockedException`). Backups keep secrets encrypted, so
restoring them on another machine requires the same key. See [Vault](/security/vault/).

**How do I reset a forgotten password?** A signed-in user changes their password in Settings →
Account (current password required; other sessions are signed out). Users with `member.manage`
can reset another member's password from Settings → Members. If every account is lost, restoring
from a backup with the same master key or recreating the data home is required; owner init only
works while no users exist.

**Do agents have unrestricted access?** No. Their tools are bounded by capability packs, tool
allowlists, mode gates (`allow`/`ask`/`deny`), permission rules, source access levels
(`read`/`edit`), and approvals for risky calls. See [Permissions](/tools/permissions/) and
[Security boundaries](/security/boundaries/).

**What data leaves my hosts?** Requests you send to configured model providers, search engines,
connectors, add-ons, or other third-party services are subject to those services' terms; the API
keys live in your vault. The application license agreement says authors do not sell your data
and that your settings and content are stored locally. See [Security](/security/).

**Is HTTPS required?** For production access behind the web UI, configure TLS at your reverse
proxy. HTTPS (or localhost) is required for service worker caching, PWA installation, and Web
Push. Push also needs a VAPID subject: `HARNESYS_VAPID_SUBJECT`, or `PUBLIC_URL` if it is an
`https://` non-localhost URL or `mailto:` with an address.

## Licensing and commercial use

**What license is the source under?** The repository root `LICENSE` is the Functional Source
License, Version 1.1, ALv2 Future License (`FSL-1.1-ALv2`). It permits use, copy, modify, and
redistribution for permitted purposes other than a Competing Use — making the software available
to others as a commercial product or service that substitutes for it or offers substantially
similar functionality. Permitted purposes include internal use, non-commercial education,
non-commercial research, and professional services for a licensee. Two years after a version is
made available, that version is also licensed under Apache License 2.0. See
[License and commercial use](/reference/license/).

**What about the distributed application?** The app requires acceptance of the License Agreement
(current id `harnesys-eula-1.0.1`) before use. It grants a non-exclusive license to install and
use the software on machines you own or control for lawful purposes, notes that copying/modifying/
redistribution are governed by the source license, and covers third-party service costs, AI
output/agent actions, warranty disclaimer, liability limits, and acceptable use. A new agreement
version is shown for acceptance on the next launch.

**Can I use it in my company?** The FSL permits internal use and use in connection with
professional services you provide to a licensee; reselling it as a competing product or service
is a Competing Use. Read the full [license reference](/reference/license/) and the agreement
shown in the app for your situation.

## Troubleshooting

**"Cannot reach the Harnesys service".** The desk could not read EULA status while the host was
starting. Click **Retry**; verify `harnesys-host` is running and listening on the expected port,
and that the web proxy upstream (`HARNESYS_UPSTREAM`/`UPSTREAM`) points to it. For Docker check
container health at `/health/live` and `/healthz`.

**Owner setup says it is only available from the machine running Harnesys.** The request reached
the host from a non-loopback address. Bootstrap with `OWNER_PASSWORD` on first boot, use
`harnesys owner init` locally, or reach the UI through the bundled web process (in the unified
image the proxy connects to the host on `127.0.0.1`).

**Login says account locked.** Wait for the retry time shown; the lock lasts 15 minutes after 5
failed attempts in a 15-minute window.

**Model discovery returns nothing.** Type the model name under **Model name** and click
**Attach**; the manual field is intended for empty discovery or offline runtimes.

**A tool call is stuck.** Look in **Inbox** for a pending approval (tool, spend, file access,
memory, question, or agent change), or check the thread's run status/error and the placement queue
if the run is waiting for a worker. See [Troubleshooting](/troubleshooting/).

**Docker Compose exits asking for POSTGRES_PASSWORD.** Every invocation of the bundled-Postgres
Compose files requires `POSTGRES_PASSWORD`; generate a URL-safe value with
`openssl rand -hex 24` and export it or put it in `deploy/.env`.

**The app is installed but offline.** The service worker serves the cached shell, but API calls
need a reachable host. The app shows the offline screen only when the cached HTML shell is not
available; otherwise it loads the shell and requests fail until the host is reachable. See
[Install as an app](/install/pwa/#caching-and-offline).
