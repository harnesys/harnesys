# Dokploy

Harnesys ships as **one image** (`ghcr.io/harnesys/harnesys`) — host API + SPA + `/api` proxy in a single container, port `8080`. A `HARNESYS_WEB_ENABLED=false` env switch turns it into an API-only node (port `47474`).

Role is per organization on one machine: Create org → this host is relay for that org; Join/enroll → this host is worker and dials out to another relay.

## Quick path: one `docker run`

```bash
docker run -d --name harnesys \
  -p 8080:8080 \
  -v ~/.harnesys:/data \
  -e PUBLIC_URL=https://harnesys.example.com \
  -e OWNER_PASSWORD=change-me \
  --restart unless-stopped \
  ghcr.io/harnesys/harnesys:latest
```

Data lives in `~/.harnesys` on the host — the same home directory the desktop app uses (`HARNESYS_HOME` inside the container is `/data`, mounted from there). Override the host path with `HARNESYS_DATA_DIR` (compose) or your own `-v` target. On Dokploy, set `HARNESYS_DATA_DIR` to an absolute host path: a bare `~` can expand to an unexpected directory, and a wrong bind mount loses the volume (orgs and user toolchains alike) on redeploy. Do not run the desktop app and a container against the same `~/.harnesys` at the same time — the SQLite homes conflict; stop one before starting the other.

The first owner is created at boot from `OWNER_PASSWORD` (login defaults to `owner`, override with `OWNER_LOGIN`/`OWNER_NAME`). The hook fires only while no users exist — after that the variable is ignored, so it is safe to leave it set or remove it later. Then open `PUBLIC_URL` and sign in with that login/password.

Checks:

```bash
curl -sf https://harnesys.example.com/healthz
curl -sf https://harnesys.example.com/api/health
```

From another machine, enroll with `relayUrl=https://harnesys.example.com` (same origin as UI).

## Preview gateway (wildcard subdomain)

Browser previews use per-session origins `<token>.<prefix>.<your-domain>` derived from `PUBLIC_URL`, where `<prefix>` is `PREVIEW_SUBDOMAIN_PREFIX` (default `preview`, so `*.preview.<PUBLIC_URL hostname>`; set `PREVIEW_SUBDOMAIN_PREFIX` empty to get `<token>.<your-domain>` and wildcard `*.<your-domain>`). Local/desktop uses per-session loopback ports. The web wrapper proxies every preview request (any path/method, including `/api/*` and WebSocket upgrades) to the host server with `x-forwarded-host`/`x-forwarded-proto` and forwards filtered request headers on preview WebSocket upgrades; preview HTTP redirects reach the browser instead of being followed server-side. Preview URLs are bearer capabilities for short-lived in-memory sessions; unknown or expired tokens return the 404 preview page. Details: [`docs/PREVIEW_GATEWAY.md`](../docs/PREVIEW_GATEWAY.md).

### Make browser previews work on Dokploy

Dokploy's free `*.sslip.io` domains are HTTP-only and you do not control their DNS, so they cannot pass the DNS-01 challenge a wildcard Let's Encrypt certificate requires. Preview subdomains need your own domain.

1. **Domain and DNS.** Point `A` records for `harnesys.example.com` and `*.preview.example.com` at the VPS IP (use `*.example.com` instead if `PREVIEW_SUBDOMAIN_PREFIX` is empty). On Cloudflare use DNS only (grey cloud) for both.
2. **Environment.** Set `PUBLIC_URL=https://harnesys.example.com` on the Compose service (unified image passes it to host and web), optionally `PREVIEW_SUBDOMAIN_PREFIX` (default `preview`; empty removes the `preview` label so previews use `<token>.example.com`), then redeploy.
3. **Traefik DNS-01 resolver.** Wildcard certificates require DNS-01. In **Settings → Web Server → Traefik → Environment Variables**, add the DNS provider token (Cloudflare: `CF_DNS_API_TOKEN`, permissions `Zone → DNS → Edit` on the zone). In **Traefik File System → `/etc/dokploy/traefik/traefik.yml`**, keep the existing `letsencrypt` resolver and add one with `dnsChallenge`:

   ```yaml
   certificatesResolvers:
     letsencrypt:
       acme:
         email: you@example.com
         storage: /etc/dokploy/traefik/dynamic/acme.json
         httpChallenge:
           entryPoint: web
     letsencrypt-dns:
       acme:
         email: you@example.com
         storage: /etc/dokploy/traefik/dynamic/acme-dns.json
         dnsChallenge:
           provider: cloudflare
           resolvers:
             - "1.1.1.1:53"
             - "8.8.8.8:53"
   ```

   Replace `provider` and the token env var for other DNS providers (see Traefik DNS challenge docs). Restart Traefik in **Settings → Web Server → Restart** (or `docker restart dokploy-traefik`); `traefik.yml` is static config and is not hot-reloaded.
4. **Domains tab** (Compose service; redeploy after changes because Compose uses Traefik Docker labels):
   - `harnesys.example.com` → service `app`, port `8080`, HTTPS on, certificate provider Let's Encrypt.
   - `*.preview.example.com` → service `app`, port `8080`, HTTPS on, certificate provider **Custom Resolver** → `letsencrypt-dns` (with an empty `PREVIEW_SUBDOMAIN_PREFIX`, use `*.example.com`; the wildcard route and certificate must match the preview hosts).
5. **Verify.**
   ```bash
   dig +short test.preview.example.com        # VPS IP
   curl -sf https://harnesys.example.com/healthz
   curl -vk https://test.preview.example.com/ 2>&1 | grep -E "subject|issuer"  # cert covers *.preview.example.com
   ```
   The invalid test token returns the 404 preview page; that proves TLS and routing work. After a restart, old in-memory preview tokens are invalid — open a fresh preview from the app. If issuance fails, check `docker logs dokploy-traefik | grep -iE "acme|challenge"`.

## Install as an app (PWA)

The UI is installable on phones, tablets, and desktop Chromium from `PUBLIC_URL` — no store and no extra container. It needs the HTTPS domain from the Domains tab: browsers register a service worker and offer installation only in a secure context. Serve the app at the domain root and keep `/sw.js` reachable without redirects or rewrites.

- Android / desktop Chrome: in-app install toast, or Settings → Install app.
- iOS / iPadOS: Safari → Share → Add to Home Screen (iOS has no install prompt).
- Updates: redeploy the image; open tabs show "New version is ready" → Reload.

Details and caching rules: [`docs/PWA.md`](../docs/PWA.md).

Pin a release instead of `latest` (e.g. `ghcr.io/harnesys/harnesys:0.10.4`) to control upgrades. Images are published by `.github/workflows/docker-publish.yml` — on `v*` release tags or manually via Actions → docker-publish → Run workflow (both produce `latest` + the version tag, amd64+arm64).

## Dokploy: Compose → Raw

1. In the Dokploy project create a **Docker Compose** service, provider **Raw**.
2. Paste `deploy/docker-compose.unified.yml`.
3. Environment tab: `PUBLIC_URL=https://harnesys.example.com` (and optional vars below).
4. Domains tab: hostname → service `app`, port `8080`, HTTPS on. For browser previews also add `*.preview.<your-domain>` → `app:8080` with wildcard TLS (see [Preview gateway](#preview-gateway-wildcard-subdomain)).
5. Deploy; the container must turn healthy. First owner: set `OWNER_PASSWORD` in the Environment tab before deploying (or after — then restart the service once).

## Env switches

| Variable | Default | Meaning |
|---|---|---|
| `PUBLIC_URL` | — | public origin; becomes `host.publicOrigin`, the relay URL hint, and the preview host suffix `<token>.<prefix>.<hostname>`; unset makes remote previews unreachable (local/desktop uses per-session loopback ports) |
| `PREVIEW_SUBDOMAIN_PREFIX` | `preview` | single DNS label between the token and public hostname (`<token>.<prefix>.<hostname>`); empty removes it (`<token>.<hostname>`; wildcard DNS/TLS must be `*.<hostname>`). Read by both host and web wrapper. |
| `HARNESYS_WEB_ENABLED` | `true` | `false` = API-only node (port `47474`, no UI) |
| `OWNER_PASSWORD` | required when `HARNESYS_WEB_ENABLED=false` | first owner password, applied at boot only while no users exist; API-only nodes refuse to start without it |
| `OWNER_LOGIN` / `OWNER_NAME` | `owner` / `Owner` | optional first-owner overrides |
| `HARNESYS_DATA_DIR` | `~/.harnesys` | host path bound to `/data` (compose only; with plain `docker run` pass your own `-v`) |
| `HARNESYS_MASTER_KEY` | generated into `/data` | optional fixed master key |

## Web search with SearXNG

Paste `deploy/docker-compose.searxng.yml` instead of the unified one — same `app` plus an internal-only SearXNG service (JSON API enabled, settings inlined via a compose config). After deploy, open Settings → Browser, set the search provider to `searxng` and the URL to `http://searxng:8080`; all agents follow that default, and a single agent can pin its own provider in its web pack settings.

## Edge auth (optional, UI only)

You may protect the SPA with Basic Auth, but if this machine serves any org as relay, leave `/api` and the WebSocket upgrades reachable without Basic Auth — browsers can attach no custom headers to SSE/WS, while API clients authenticate with their own session tokens. If Dokploy cannot exclude `/api`, use two hostnames (`app.*` with auth, `relay.*` without) and set `PUBLIC_URL` to the relay hostname; in that case run the relay node with `HARNESYS_WEB_ENABLED=false` and publish its `47474`. Browser login happens in the app: `POST /api/session/login`, access token in memory, refresh cookie `harnesys.refresh`.

## Data

Everything persists in the bind mount at `/data` (`HARNESYS_HOME`), default host path `~/.harnesys` (override with `HARNESYS_DATA_DIR`): org DBs, `config.json`, `machine.json`, `master.key`. The path survives container redeploys; deleting it wipes the instance. Do not store runtime data under Dokploy’s git `code/` checkout (it is wiped on redeploy).

## Developer toolchain inside the container

The image ships `git`, `node`, `npm`, `curl`, `unzip`, and `openssh-client` (Debian slim, glibc) next to Bun, so the workspace tools work out of the box: skill/plugin install clones repos, the LSP "Install" buttons run `npm i -g` without extra setup, private git sources authenticate through the credential helper that fetches tokens with `curl`, and SSH hosts in Settings → Hosts can open terminals, scan host keys, and edit files through SFTP. Go and Rust are not included — installing `gopls` or `rust-analyzer` from the UI returns a clear error until a Go/Rust toolchain is available on the host.

`HOME` inside the container points at `/data`, so **the whole home directory lives on the volume** and survives image updates: dotfiles, git identity (`/data/.gitconfig`), Bun globals (`/data/.bun`), npm globals (`/data/.npm-global`), node versions (`/data/.nvm/versions/node`), Go binaries (`/data/go/bin`), Rust/Cargo (`/data/.cargo`, `/data/.rustup`), and anything else written under `~`. Those directories are already on the effective PATH, so tools installed through a workspace terminal are picked up after a redeploy. `SHELL` is `/bin/zsh` (zsh and bash ship in the image) and interactive terminals receive the resolved PATH plus the persistent dirs above.

What does **not** survive: packages installed into system paths (`apt-get install ...`, files under `/usr/bin`, `/lib`). Those belong to the image layer, which is replaced on update. Install languages and tools into the home directory instead — `rustup`, `go install`, `nvm`, `npm i -g`, `bun add -g` all land on the volume with `HOME=/data`. The image is Debian (glibc) on purpose: browser engines downloaded by the browser pack are glibc builds and cannot run on a musl host.

Setup flow in the UI:

1. **Git identity** — Settings → VCS → "Git on this machine": set `user.name` / `user.email`; they are written to the global git config and used for commits. Pushing to HTTPS remotes still needs credentials (a PAT in the remote URL or a mounted SSH key); the identity alone is not authentication.
2. **Node versions** — Settings → Toolchain → "Install Node version": enter `22`, `22.14`, or a full version; it downloads the official build into the nvm layout and appears in the "Node version" picker. No version is imposed — pin any discovered version or leave it on Auto.
3. **Language servers** — Settings → Toolchain → Dependencies → Install (or LSP → Available servers → Add & install). Installs fall back to `bun add -g` when npm is absent.

Settings → Toolchain is not just diagnostics: the **Shell** picker chooses the shell for interactive terminals, and the Mode/extra-dirs/overrides define the PATH those terminals and agents receive.

### Updating the image

Redeploy pulls the new image; only the image layer changes, `/data` is untouched, and installed toolchains keep working. Check the update by opening Settings → Toolchain and pressing **Refresh** — discovered node versions, PATH dirs, and Dependencies states are re-probed. The only thing to redo manually after an update: anything the previous image provided that is gone in the new one (for example a package you added with `apt-get install` inside the running container).

> **Upgrading from an older root-owned `/data` volume:** The `host` and unified (`app`) images run as non-root user `harnesys` (UID `1000`, GID `1000`) with `cap_drop: [ALL]` and `no-new-privileges:true`. If your existing host bind mount or named Docker volume was created by an older image running as `root`, run a one-time ownership fix before starting the upgraded container:
>
> ```bash
> # For a host bind mount (e.g. HARNESYS_DATA_DIR=/srv/harnesys-data):
> chown -R 1000:1000 /srv/harnesys-data
>
> # Or for a Docker named volume (e.g. harnesys-data):
> docker run --rm -v harnesys-data:/data alpine chown -R 1000:1000 /data
> ```

## Advanced path: build from source

Two-image variant for self-builders (host and web built separately): `deploy/docker-compose.yml` (host + web, domain → `web:8080`) or `deploy/docker-compose.host.yml` (host only, domain → `host:47474`). Build context paths are `..` (repo root) relative to `deploy/`. Building on the VPS needs ~4 GB RAM and several minutes.

## Local smoke

```bash
docker build -f deploy/unified.Dockerfile -t harnesys .
docker run -d --name harnesys-smoke -p 8080:8080 -e PUBLIC_URL=http://127.0.0.1:8080 harnesys
curl -sf http://127.0.0.1:8080/healthz
curl -sf http://127.0.0.1:8080/api/health
curl -sf -X POST http://127.0.0.1:8080/api/session/login -H 'Content-Type: application/json' -d '{"login":"owner","password":"wrong"}'
docker rm -f harnesys-smoke
```
