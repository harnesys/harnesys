---
title: "Deployment and networking"
order: 8
description: "Fix reverse proxy routing, HTTPS/cookies, WebSocket upgrades, preview subdomains, and PWA installation in self-hosted deployments."
---

# Deployment and networking

A production deployment is either the unified image (`deploy/unified.Dockerfile`, `deploy/start.sh` runs the host on `47474` and the web proxy on `8080`, or host-only when `HARNESYS_WEB_ENABLED=false`), the split `host` + `web` images, or a host-only binary. The web proxy serves the SPA, proxies `/api/*` to `HARNESYS_UPSTREAM`, tunnels WebSocket upgrades under `/api/*`, serves preview hosts, and exposes `/healthz`. Deployment layouts are covered in [Docker and Compose](/install/docker/), [Server](/install/server/), [Dokploy](/install/dokploy/), and [PWA](/install/pwa/).

## Reverse proxy

Point the public hostname at the web proxy port (`8080` by default) or, in host-only deployments, at the host port (`47474`). Requirements and failure points:

| Symptom | Check / cause | Fix |
| --- | --- | --- |
| `/healthz` works but `/api/*` returns 502/504 | Web proxy cannot reach `HARNESYS_UPSTREAM` (default `http://host:47474` in Compose, `http://127.0.0.1:47474` otherwise) | Check the upstream env (`HARNESYS_UPSTREAM`, legacy `UPSTREAM`) and that the host container/service is healthy; Compose `web` waits for `host` health via `/health/live`. |
| SPA routes return 404 after a proxy | Static server falls back to `index.html` only for paths with no file extension; files/extensions return 404, traversal returns 403 | Route the whole hostname to the web proxy; don't strip the path; keep `HARNESYS_WEB_STATIC` pointing at `/srv/dist`. |
| API sees wrong host/origin (preview URLs, webhooks, OAuth redirects, relay hints) | `PUBLIC_URL` unset or wrong; proxies may also rewrite `Host` | Set `PUBLIC_URL` to the external origin (`https://...`) and forward `Host` and/or `X-Forwarded-Host`/`X-Forwarded-Proto`. The web proxy removes `host`, sets `x-forwarded-host`/`x-forwarded-proto` if absent, and preview detection also reads `x-forwarded-host`. |
| Streaming/SSE responses stall behind a proxy | Proxy buffering or short read timeout | Disable response buffering for `/api/*` and allow long-lived responses (the host Bun server uses `idleTimeout: 120` seconds, web proxy `idleTimeout: 255`; host health checks default 10s intervals). |
| Stale `index.html` served from cache | Static assets under `/assets/` are sent `Cache-Control: public, max-age=31536000, immutable`; other files are `no-cache`. Proxy caching HTML breaks updates | Do not cache HTML at the proxy; preserve the web server's cache headers. The static handler adds `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`, `nosniff`, and referrer policy. |
| Compose container exits immediately | Missing `POSTGRES_PASSWORD` (compose interpolation error), or unified `HARNESYS_WEB_ENABLED=false` without `OWNER_PASSWORD` (`OWNER_PASSWORD is required when HARNESYS_WEB_ENABLED=false...`) | Set `POSTGRES_PASSWORD` (URL-safe hex, e.g. `openssl rand -hex 24`) on every compose invocation; set `OWNER_PASSWORD` for host-only unified boot. |
| Host exits with storage error | `STORAGE=postgres` without `DATABASE_URL` (`STORAGE=postgres requires DATABASE_URL; set DATABASE_URL or STORAGE=sqlite`) or unknown `STORAGE` value | Set `DATABASE_URL` (the Compose files construct it from `POSTGRES_PASSWORD`), use `STORAGE=sqlite`, or leave both unset for SQLite. `STORAGE=sqlite` wins even if `DATABASE_URL` is present. |
| Healthcheck unhealthy | Host healthcheck calls `/health/live`; web healthcheck calls `/healthz`; unified selects based on `HARNESYS_WEB_ENABLED` | Check container logs (`docker compose logs host web app`) and the matching endpoint from inside the container; the Compose healthcheck start period is 20s for `host` and 10s for `web`. |

The web proxy's `/api/*` handler forwards to the configured upstream, deletes `Host`, fills `X-Forwarded-Host`/`X-Forwarded-Proto` when absent, and preserves upstream `content-length` under `x-upstream-content-length`. WebSocket upgrades on normal hosts are taken over only when the path starts with `/api/` (in addition to preview hosts). Requests with an `Origin` header whose host is a preview hostname are rejected with `403 Forbidden` (`Referrer-Policy: no-referrer`) when they reach the main host rather than the preview gateway — this is the cross-host guard for previewed apps calling the main API.

## HTTPS

- **Terminate TLS at your reverse proxy** and set `PUBLIC_URL=https://<domain>`. This drives public links: OAuth callback `https://<domain>/api/apps/oauth/callback`, app webhook URLs, connection launch pages, relay URL hints, preview hostnames, and the fallback VAPID subject. Without `PUBLIC_URL`, the apps URL adapter falls back to `http://127.0.0.1:<server.port>` (`SERVER_PORT`, default `47474`), which external providers and browsers cannot use.
- **Cookies.** The refresh cookie `harnesys.refresh` is `HttpOnly`, `SameSite=Strict`, path `/api/session`, with `Secure` set when the host request URL is `https://` or `x-forwarded-proto` is `https`. Web browsers authenticate through `/api/session/web/{login,refresh,logout,owner/init}` (and `/api/invites/web/accept`), store no refresh token in `localStorage`, and send `X-CSRF-Token` matching the companion `harnesys.csrf` cookie on `/api/session/web/{refresh,logout}`. CLI and Tauri desktop continue to use `/api/session/*` with `x-refresh-token`. If login works but refresh fails behind a TLS proxy, verify the proxy forwards `/api/session/web/refresh`, forwards `X-Forwarded-Proto: https` and `X-Forwarded-Host`, and preserves multiple `Set-Cookie` headers (`harnesys.refresh` and `harnesys.csrf`). A rejected refresh returns `SESSION_EXPIRED` or `SESSION_REUSE` and the browser returns to the login screen. Login failures are `INVALID_CREDENTIALS` (`Login or password is incorrect`), `ACCOUNT_LOCKED` (`423`, `Too many failed logins; try again later`), `LOGIN_RATE_LIMITED` (`429`, `Too many login attempts from this source; try again later`), both with `retryAfterSec` in details.
- **Web Push/VAPID.** Push requires a VAPID subject that is `mailto:` with a non-empty address or an `https://` URL on a non-localhost host. `PUBLIC_URL` is used as the subject fallback; `http://` and localhost subjects are rejected (`invalid VAPID subject from ...`). A warning is logged when neither `HARNESYS_VAPID_SUBJECT` nor `PUBLIC_URL` is set and the placeholder `mailto:admin@localhost` is used. Partial or mismatched key pairs fail boot; push sender errors include `web push VAPID credentials rejected; check HARNESYS_VAPID_SUBJECT/PUBLIC_KEY/PRIVATE_KEY and PUBLIC_URL`. Keys auto-generate in `$HARNESYS_HOME/push-vapid.json` (0600) on first boot.
- **PWA/service workers and camera/microphone need a secure context**, which browsers grant only on HTTPS or localhost. Plain HTTP keeps the service worker unregistered and hides the install prompt.
- **TLS for previews:** if you use preview subdomains, issue a wildcard certificate covering `*.<prefix>.<domain>` (default `*.preview.<domain>`) with DNS-01 validation; the host resolver matches the exact generated hostnames. `PUBLIC_URL` determines the base hostname for preview origins, so an `http://` PUBLIC_URL yields `http://` preview origins even if the proxy terminates TLS. Set `PUBLIC_URL` to the https origin.

## WebSockets

WebSocket endpoints on the host:

| Endpoint | Used by | Notes |
| --- | --- | --- |
| `/api/fleet/worker` | Fleet worker → relay | Worker opens `ws://` or `wss://` based on `relayUrl`; first frame is `CONNECT` with org/node/token; bad credentials close `1008 node unauthorized`. Relay routes `COMMAND` frames over it and falls back to the durable command queue when the peer is gone. |
| `/api/terminals/:sessionId` | Workspace terminal (host terminals and previews) | Requires a node ticket; unauthorized sockets are rejected. |
| Preview hostnames | Browser previews | Preview gateway upgrades on the preview host; static previews return 404 `WebSocket upgrades are not supported for static previews.`, external previews return `501 WebSocket unavailable`, and if the server does not expose Bun's `upgrade` it returns `503 WebSocket unavailable` (`Preview WebSocket upgrades require the Bun server.`). |

Through the bundled web proxy, WebSocket upgrades work for `/api/*` on the main host and for all paths on preview hosts; the proxy connects to the upstream WebSocket, buffers messages while connecting, and closes the client with code `1011` and reason `upstream error` if the upstream fails. If the upgrade itself cannot be completed it returns `400 WebSocket upgrade failed`.

Behind an external reverse proxy:

- Forward `Upgrade` and `Connection: upgrade` headers (and do not strip `Sec-WebSocket-*`); disable proxy read timeouts shorter than the 25–30s ping intervals, or workers will reconnect constantly.
- For preview hosts, route `*.<prefix>.<domain>` (or `*.<domain>` with an empty prefix) to the web proxy port and forward WebSockets too, otherwise previewed apps with HMR/dev sockets fail.
- If workers connect directly in host-only mode, expose `/api/fleet/worker` on the same origin as `PUBLIC_URL`; the worker derives `ws`/`wss` from `relayUrl`.
- The web proxy selects the first offered `Sec-WebSocket-Protocol` and passes it upstream; ensure the proxy does not require a different subprotocol.

## Preview subdomains

Preview origins are built by `PreviewUrlAdapter`: when `PUBLIC_URL` is set, the hostname is `<token>.<prefix>.<PUBLIC_URL hostname>` (prefix from `PREVIEW_SUBDOMAIN_PREFIX`, default `preview`; an empty prefix yields `<token>.<hostname>`) with the PUBLIC_URL port if any. Without `PUBLIC_URL`, it derives from the request `Host`/`X-Forwarded-Host`; requests on loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) without `X-Forwarded-Host` use per-session loopback ports on the desktop/local host (`http://127.0.0.1:<port>` or `http://localhost:<port>`) instead of subdomains.

Checklist for **Preview not available** / broken previews:

1. **Wildcard DNS and TLS** cover the generated `<token>.<prefix>.<domain>` host and route to the web proxy (`8080`); the proxy intercepts preview hosts before the SPA/API (`previewHostOf` checks `Host` then `X-Forwarded-Host`). The host gateway also matches preview hosts from `X-Forwarded-Host` first, then `Host`, using `PUBLIC_URL` as the base when configured (otherwise it accepts `*.preview.localhost` and active tokens from the registry).
2. **Prefix mismatch.** A preview URL created with prefix `preview` has a different hostname if the server later starts with `PREVIEW_SUBDOMAIN_PREFIX=` (empty) or another prefix. Keep the env consistent across restarts and update DNS/TLS accordingly. `token.<base>` must have the token as a single label; extra labels (`a.b.preview.domain`) do not match.
3. **Session expired or unknown.** The gateway returns `404 Preview not available — This preview session does not exist or has expired.` Start the preview again from the source/app; tokens are per session.
4. **Dev server not reachable.** Proxy previews return `502 Dev server unavailable — The dev server is not reachable on port <n> at 127.0.0.1 or [::1]. Start it, then retry.` Start the dev server in the workspace (or verify it listens on loopback at the expected port). For an external website preview, failures show `Website unavailable` with `Could not open website: <reason>` (`timed out while opening <host>`, `could not reach <host>: <error>`, `too many redirects while opening <host>`, or URL validation errors such as `local, private, and reserved network addresses are not allowed`, `local and internal hostnames are not allowed`, `only http:// and https:// addresses are supported`, `website addresses with credentials are not supported`). External previews block private/loopback/metadata IP ranges and `.local`/`.internal` hostnames by design.
5. **Preview blocked/forbidden.** If a request carrying a preview `Origin` hits the main host (not a preview hostname), the gateway rejects it with `403 Forbidden`. Use the preview URL itself; do not serve the preview under a non-preview hostname.
6. **Preview creation errors.** `Preview requires a local source on this host: <sourceId>` (`422 PREVIEW_SOURCE_NOT_LOCAL`) — previews are only for local sources; `Port <n> is reserved for the Harnesys server` (`400 PREVIEW_PORT_RESERVED`) — choose another port; `Preview session not found: <id>` / `PreviewPathInvalidException` for invalid session/path inputs. Static previews do not support WebSocket or non-GET/HEAD requests (`405 Method not allowed`, `Static previews support GET and HEAD requests only.`). External previews do not support WebSocket (`501`).
7. **Cookies inside previews.** Response `Set-Cookie` loses its `Domain` and is scoped to the preview host; `Location` headers are rewritten to the preview origin. WebSocket frames for proxy previews are bridged to the loopback dev server; when the preview is served over HTTPS the client-preview origin is HTTPS while the upstream is HTTP loopback.

## PWA install

The WebUI registers `/sw.js` (scope `/`) only in production builds, when `window.isSecureContext && 'serviceWorker' in navigator`, and not inside the Tauri desktop shell. **Settings → Install app** shows:

- **This device** — installed state, platform, and **Secure connection**: `HTTPS` or `Plain HTTP`. Browsers only register a service worker and offer installation over HTTPS or localhost; on plain HTTP the pane shows **HTTPS required — Open this host through its HTTPS domain — behind Traefik or another TLS terminator — and reload. Plain HTTP keeps the service worker unregistered and the install prompt hidden.**
- **Install** — if the browser fired `beforeinstallprompt`, the **Install app** button prompts the browser; otherwise it shows manual steps for iOS/iPadOS (Safari → Share → Add to Home Screen → Add), Android (browser menu → Install app / Add to Home screen), or desktop (install icon/address bar → Install Harnesys). In dev builds it shows **Disabled in development builds** (run `bun run build` and serve `apps/webui/dist` over HTTPS).
- **Updates** — the service worker caches the app shell. When a new worker is waiting, a persistent `New version is ready` toast and the pane's **Reload to update** apply it (`SKIP_WAITING` then reload). **Check for updates** calls `registration.update()` and reports **You are on the latest build.** If no registration exists it says **The service worker is not active here, so there is no cached shell to update.** — fix the secure context/production build first. If the browser keeps serving an old shell after a deploy, use the in-app update action or clear site data for that origin.
- The install toast appears once per browser unless dismissed (dismissal stored in `localStorage` under `harnesys.pwa.install-dismissed`); installed detection checks `display-mode: standalone|fullscreen|minimal-ui` and `navigator.standalone` for iOS. An installed app still talks to the same host origin; service worker scope and `/api/*` requests must not be intercepted by a different reverse-proxy path.

See [Progressive web app](/install/pwa/) for platform-specific behavior and [Workspace previews](/workspace/previews/) for preview setup.
