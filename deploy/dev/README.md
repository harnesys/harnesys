# Containerized dev stand

`bun run dev` inside Docker: the working tree is bind-mounted at `/app`, the
service runs the same dev stand script as the host (`bun --watch` API + Vite),
and hot reload works without rebuilding the image.

Use it when the local toolchain is not the point:

- reproduce a bug that only shows up on the production runtime (Debian/glibc,
  the browser pack's chromium binaries, `npm i -g` LSP installs, `git`, shells);
- develop on a machine without Bun/Node, or keep the host clean;
- hand a running stack to a reviewer with one command and no setup steps.

Local `bun run dev` is still faster on macOS. Both use the same ports, so stop
the host stand before starting the container one.

## Requirements

- Docker Engine or Docker Desktop with Compose v2.
- The repository checked out. Docker Desktop must be allowed to share that path
  (Settings → Resources → File sharing).
- No database, cache or object storage to install: host state is SQLite in
  `/data`. A bundled Postgres (pgvector) runs alongside, opt-in through
  `DEV_DATABASE_URL`.

## Quick start

```bash
docker compose -f deploy/dev/docker-compose.yml up -d --build
docker compose -f deploy/dev/docker-compose.yml logs -f dev
```

Wait for the API boot line and Vite's `ready in` message in the logs, then open:

| URL | What |
|---|---|
| http://localhost:5173 | Web UI (Vite, proxies `/api` to the container's API) |
| http://localhost:47473 | Host API |

First run builds the image and installs dependencies inside the container
(a few minutes; the image carries the chromium runtime libraries). Later starts
reuse the image and only run `bun install`.

All published ports (API, Vite, Postgres) bind to `127.0.0.1` only.

## How it is wired

| Piece | Where |
|---|---|
| Image | `deploy/dev/dev.Dockerfile` — `oven/bun:1.5.0-slim` plus the runtime toolchain of `deploy/unified.Dockerfile` |
| Compose | `deploy/dev/docker-compose.yml` — one `dev` service, bundled `postgres`, optional `searxng` profile |
| Repo mount | `${HARNESYS_REPO:-../..}:/app` |
| Dependencies | named volume `dev-node-modules` at `/app/node_modules`, so Linux binaries never overwrite your host's macOS/Windows `node_modules` |
| Host state | named volume `dev-data` at `/data` (`HARNESYS_HOME`), separate from `~/.harnesys` and `~/.harnesys-dev` |
| Postgres | `pgvector/pgvector:pg18`, named volume `dev-postgres-data` at `/var/lib/postgresql` (pg18 layout), published on `127.0.0.1:${DEV_POSTGRES_PORT:-55432}`; unused until `DEV_DATABASE_URL` is set |
| Built-in add-ons | rebuilt by `scripts/dev.ts` on every start, like the local stand |

`bun install` runs on every start without `--frozen-lockfile`, so editing a
`package.json` works immediately; the lockfile is written back into your working
tree. Rebuild the image only when `deploy/dev/dev.Dockerfile` changes.

## Environment

Copy `deploy/dev/.env.example` to `deploy/dev/.env` to override anything; every
value already has a working default.

| Variable | Default | Meaning |
|---|---|---|
| `COMPOSE_PROJECT_NAME` | `harnesys-dev` | Stack and volume namespace; keeps the dev stack apart from a production `harnesys` stack |
| `DEV_SERVER_PORT` | `47473` | API port: container listen port and published port |
| `DEV_UI_PORT` | `5173` | Vite port: container listen port and published port |
| `PUBLIC_URL` | `http://localhost:47473` | Origin the API hands out for callbacks |
| `HARNESYS_REPO` | `../..` | Repository directory to mount, relative to `deploy/dev/` |
| `OWNER_PASSWORD` / `OWNER_LOGIN` / `OWNER_NAME` | unset | First owner bootstrapped only while `/data` has no users; otherwise sign in through the UI onboarding |
| `SEARXNG_PORT` / `SEARXNG_SECRET` | `8888` / `harnesys-local` | `search` profile only |
| `DEV_DATABASE_URL` | empty | Postgres DSN for the API inside the container; empty keeps SQLite |
| `STORAGE` | empty | Storage override (`sqlite` or `postgres`); empty keeps the dev stand default |
| `DEV_POSTGRES_PORT` | `55432` | Host port for the bundled Postgres (`5432` inside the network) |
| `DEV_POSTGRES_PASSWORD` | `harnesys-dev` | Postgres password; local-only default, keep in sync with `DEV_DATABASE_URL` |

Fixed inside the container by compose: `NODE_ENV=local`, `SERVER_HOST=0.0.0.0`,
`DEV_UI_HOST=0.0.0.0`, `HARNESYS_HOME=/data`, `DEV_HARNEYSYS_HOME=/data`, and the
empty-defaulted `DATABASE_URL` / `STORAGE` pass-throughs. The variable names
follow the dev stand contract in the root `.env.example`.

## Postgres

The stack always runs a bundled Postgres with pgvector, ready for the Postgres
persistence provider that lands in P3c. SQLite under `/data` stays the default;
set `DEV_DATABASE_URL` to activate Postgres once the provider ships, with no
compose edits.

```bash
# deploy/dev/.env
DEV_DATABASE_URL=postgres://harnesys:harnesys-dev@postgres:5432/harnesys
```

Restart the stand after setting it:

```bash
docker compose -f deploy/dev/docker-compose.yml up -d
```

`postgres` is the service name on the compose network. From the host the same
database is reachable at `127.0.0.1:55432` (`DEV_POSTGRES_PORT`), for example
`psql postgres://harnesys:harnesys-dev@127.0.0.1:55432/harnesys`.

Reset the Postgres data together with the rest of the stand:

```bash
docker compose -f deploy/dev/docker-compose.yml down -v
```

`DEV_POSTGRES_PASSWORD` is applied only when the volume is initialized: after
changing it, remove the `dev-postgres-data` volume and update
`DEV_DATABASE_URL` to match.

## SearXNG for `web_search`

```bash
docker compose -f deploy/dev/docker-compose.yml --profile search up -d
```

Then in Settings → Browser set the search provider to `searxng` and the URL to
`http://searxng:8080` (the compose service name; `http://localhost:8888` works
from the host for a quick curl check); every agent's web pack follows that
default, and an agent can pin its own provider in the pack settings. The
settings file is the shared `deploy/searxng/settings.yml`.

## Debugging

```bash
# follow both processes (API watch log and Vite)
docker compose -f deploy/dev/docker-compose.yml logs -f dev

# shell inside the running container
docker compose -f deploy/dev/docker-compose.yml exec dev sh

# unit tests, types, lint — same commands as the host
docker compose -f deploy/dev/docker-compose.yml exec dev bun test
docker compose -f deploy/dev/docker-compose.yml exec dev bun run typecheck
docker compose -f deploy/dev/docker-compose.yml exec dev bun run lint
```

The web UI is a normal browser page: use the browser devtools for React, network
and SSE debugging. To debug the API process with the Bun inspector, replace the
stand with a direct API run:

```bash
docker compose -f deploy/dev/docker-compose.yml run --rm --service-ports \
  -p 127.0.0.1:9229:9229 dev \
  sh -c 'bun install && cd apps/server && bun --watch --inspect=0.0.0.0:9229 src/main.ts'
```

Attach with `chrome://inspect` (localhost:9229).

Reset everything — dev databases (SQLite and Postgres), logs, caches, installed
globals:

```bash
docker compose -f deploy/dev/docker-compose.yml down -v
```

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `bind: address already in use` | The host stand or another stack holds 47473/5173. Stop `bun run dev` on the host or set `DEV_SERVER_PORT` / `DEV_UI_PORT` in `deploy/dev/.env`. |
| `bind: address already in use` on 55432 | A host Postgres already uses the port: set `DEV_POSTGRES_PORT` in `deploy/dev/.env`. |
| Container exits right away | `docker compose -f deploy/dev/docker-compose.yml logs dev`. Usually a wrong `HARNESYS_REPO`, or the repo path is not shared with Docker Desktop. |
| Edit does not reload on macOS | VirtioFS on a bind mount can miss file events, and paths under iCloud/Dropbox are worse. Restart the service: `docker compose -f deploy/dev/docker-compose.yml restart dev`. Docker Desktop → Settings → Resources: give the VM more memory if the watcher is being OOM-killed. |
| `bun install` fails after changing dependencies | The named `dev-node-modules` volume holds an older tree: `docker compose -f deploy/dev/docker-compose.yml exec dev bun install`, or `down -v` for a clean install. |
| Vite answers `Blocked request. This host is not allowed.` | Vite accepts `localhost` and loopback addresses only. Open http://localhost:5173, or use an SSH tunnel instead of a LAN name. |
| `AddonHandlersMismatchError` at boot | A built-in add-on bundle is stale. `scripts/dev.ts` rebuilds them on start — restart the service and wait for boot to finish. |
| Files created in the container are owned by `root` (Linux hosts) | The dev service runs as root by default: `docker compose -f deploy/dev/docker-compose.yml exec -u 0 dev chown -R "$(id -u):$(id -g)" /app` |
| Old image after editing the Dockerfile | `docker compose -f deploy/dev/docker-compose.yml up -d --build`. |

## Difference from the production compose

`deploy/docker-compose.yml` runs prebuilt `host` and `web` images: no source
mount, no Vite, the SPA is served by the proxy on `:8080`. The dev stack runs
source through `bun run dev` and exposes the API and Vite ports directly — it is
for development, not for deployment. The production stack bundles the same
Postgres image but requires `POSTGRES_PASSWORD` and always points the API at it;
the dev stand keeps the empty default, so it runs on SQLite until
`DEV_DATABASE_URL` is set. Deployment recipes live in
`deploy/docker-compose.*.yml` and `deploy/DOKPLOY.md`.
