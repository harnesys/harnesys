# Preview Gateway

Browser previews run on per-session origins. Each session gets an isolated origin, so previews cannot read the main app's cookies or storage. Local/desktop uses per-session loopback listeners on ephemeral ports (`http://localhost:<session-port>` or `http://127.0.0.1:<session-port>`); remote web uses `<token>.<prefix>.<PUBLIC_URL hostname>`, where `<prefix>` is `PREVIEW_SUBDOMAIN_PREFIX` (default `preview`; empty removes the label). For example, `https://harnesys.example.com` gives `<token>.preview.harnesys.example.com` by default and `<token>.harnesys.example.com` with an empty prefix.

A preview URL is a bearer capability: anyone who can load the subdomain can view that preview until the session expires or is deleted. Sessions live in host-server memory (not persisted) with a short TTL; a restart invalidates all preview URLs.

## Two preview kinds

| Kind | Served by | Notes |
|---|---|---|
| Static project file preview | Host server (`apps/server`), same per-session origin | Serves files rooted at the opened file's directory; hidden dot segments and path traversal are blocked |
| Dynamic dev-server proxy | Host server reverse-proxies the agent's dev server | Streams HTTP, SSE, binary, and WebSockets (for example Vite HMR) |

The host server owns session tokens, routing, sandboxing, and project lookup. The web wrapper only forwards requests that arrive on a preview hostname.

## How a request reaches the host

| Deployment | Browser hits | Route |
|---|---|---|
| Desktop / local | `http://<loopback-host>:<session-port>` directly | No web wrapper; host server opens a per-session listener on `127.0.0.1` for preview sessions |
| Local Vite dev (`bun run dev`) | Iframe points directly at host's per-session loopback listener | Vite `/api` proxy uses `changeOrigin: false` so the host sees `localhost:<ui-port>` and allocates loopback session origins on the opposite loopback host; Vite does not serve previews |
| Split Docker (`deploy/docker-compose.yml`, `deploy/docker-compose.image.yml`) | `https://<token>.<prefix>.<domain>` | Edge routes to `web:8080`; web wrapper proxies to `HARNESYS_UPSTREAM` (host) |
| Unified Docker (`deploy/unified.Dockerfile`, `deploy/docker-compose.unified.yml`, `deploy/docker-compose.searxng.yml`) | `https://<token>.<prefix>.<domain>` | Edge routes to `app:8080`; the bundled web wrapper proxies to the in-container host |

`apps/webui/server/index.ts` checks the incoming Host (or comma-separated `x-forwarded-host`) before the WebSocket and `/api` branches:

- Preview HTTP requests (any method, path, query, body) go to `proxyPreviewRequest` in `apps/webui/server/proxy.ts` → `HARNESYS_UPSTREAM`, preserving method/path/query/body/streaming/headers and setting `x-forwarded-host` to the original incoming host plus `x-forwarded-proto` (`https` when the original URL is HTTPS or incoming `x-forwarded-proto` is `https`, otherwise `http`). Upstream redirects are not followed by the wrapper: 3xx statuses and `Location` reach the browser unchanged. Upstream responses pass through untouched; SPA static files and their security headers are never applied.
- Preview WebSocket upgrades (any path, e.g. Vite HMR `/`) bridge to `ws(s)://<upstream host><pathname><search>`. The wrapper forwards filtered incoming request headers (cookies, authorization, origin, user-agent, and other end-to-end headers), excluding hop-by-hop headers (`connection`, `keep-alive`, `proxy-*`, `te`, `trailer`, `transfer-encoding`, `upgrade`), `host`, and all `sec-websocket-*` handshake headers; it then sets `x-forwarded-host` and `x-forwarded-proto` and preserves the offered subprotocols (`new WebSocket(url, { headers, protocols })`; Bun supports header options, no query fallback). The host server rewrites `Origin` (and `Referer`) to the loopback dev-server origin before connecting upstream.
- Non-preview requests keep existing behavior: `/api/*` proxy and SPA static with `X-Frame-Options: DENY` / `frame-ancestors 'none'`. The `/api/*` proxy forwards incoming `x-forwarded-host`/`x-forwarded-proto` when present, or fills them from the incoming `Host`/protocol, so host-side preview URL generation works on remote web even without `PUBLIC_URL`.

## Host matching

`apps/webui/server/config.ts` derives the preview suffix in `loadConfig` / `isPreviewHost`; the host server reads the same environment variable into `appConfig.harnesys.previewSubdomainPrefix`:

- `PREVIEW_SUBDOMAIN_PREFIX` defaults to `preview` and must be a single DNS label (a-z, 0-9, hyphen) or empty. `preview` → `*.preview.<hostname>`; `p` → `*.p.<hostname>`; empty → `*.<hostname>` (for example `<token>.harnesys.example.com`).
- `PUBLIC_URL=https://harnesys.example.com` → preview hosts match `*.<prefix>.harnesys.example.com` (or `*.harnesys.example.com` with an empty prefix).
- `PUBLIC_URL` unset on direct loopback requests (no `x-forwarded-host`) → per-session loopback listeners (`http://localhost:<port>` for a `127.0.0.1` API host, `http://127.0.0.1:<port>` for a `localhost` API host). The listener binds `127.0.0.1` on an ephemeral port and routes every HTTP, SSE, and WebSocket request for that session token; it is closed when the session is deleted or expires.
- `PUBLIC_URL` unset on non-loopback requests → `<token>.<prefix>.<request hostname>` (wildcard DNS/TLS required).

Host matching ignores ports and compares hostnames case-insensitively; bare `<prefix>.<domain>` and multi-label prefixes do not match. Loopback session listeners route by their allocated port and bearer token instead of hostname matching.

## Remote web requirement: wildcard DNS and TLS

For remote web builds, preview origins are subdomains of the public host. Configure the edge to route them to the same web service port (`8080`):

1. `PUBLIC_URL=https://harnesys.example.com` and `PREVIEW_SUBDOMAIN_PREFIX` (optional, passed to both host and web wrapper by compose) on the service. Without `PUBLIC_URL`, remote web requests cannot derive reachable preview hosts (the web wrapper only matches `<prefix>.localhost`, which browsers cannot reach from another machine).
2. Wildcard DNS record `*.<prefix>.harnesys.example.com` → the same entry point as the main domain; with an empty prefix that is `*.harnesys.example.com` (all subdomains of the domain).
3. A TLS certificate covering the same wildcard host (a single-label wildcard does not cover deeper nesting). Wildcard certificates require a DNS-01 challenge; [Dokploy setup steps](../deploy/DOKPLOY.md#make-browser-previews-work-on-dokploy) cover the Traefik resolver and notes that free `sslip.io` domains cannot issue them.
4. Edge routing for the same wildcard host → `web:8080` (split) or `app:8080` (unified), with WebSocket upgrades and SSE unbuffered. Do not add redirects or auth gates that block subdomain requests unless the host server's preview auth handles them.

Local and desktop installs need no DNS or TLS: per-session loopback listeners use `localhost`/`127.0.0.1` literal hosts on ephemeral ports, avoiding `*.localhost` resolution entirely (macOS WKWebView does not resolve `*.localhost` on macOS 15 and earlier).

## Security isolation

- Preview origins differ from the main app origin, so main-app cookies/local storage are unavailable to previewed content. Remote previews isolate by token subdomain; with an empty `PREVIEW_SUBDOMAIN_PREFIX` the wildcard cert/route covers every subdomain of the public host, so avoid setting cookies with `Domain=.<public-host>` from the main app. Local/desktop previews isolate from the API host by using the opposite loopback hostname (`localhost` vs `127.0.0.1`) and by allocating a unique port per session for storage origin isolation. Preview tokens/ports are capabilities scoped to a short-lived in-memory session: treat the URL as a secret, open a fresh preview after expiry, and stop a preview when done.
- Preview responses set `Referrer-Policy: no-referrer` so preview URLs are not leaked through `Referer` headers.
- Static previews are rooted at the opened file's directory; hidden dot segments and traversal outside the root are blocked.
- Main-app SPA responses keep `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'`; preview responses come from the project/dev server and are proxied without those SPA headers.
- Preview iframes use `sandbox="allow-scripts allow-forms allow-modals allow-popups allow-same-origin"` on the distinct preview origin (storage works within that preview origin while remaining isolated from the main app). The `srcDoc` fallback keeps the sandbox without `allow-same-origin`.
- The web wrapper never serves `dist/` or `/healthz` on a preview host; all preview paths, including `/api/*`, go to the host server, which enforces token validity and isolation.
- Do not expose the host's internal port directly to the internet; publish only the web wrapper (port `8080`) and let the host server validate preview hosts via `x-forwarded-host` / `Host`.

## Troubleshooting

| Symptom | Check |
|---|---|
| Preview subdomain shows the main SPA or 404 instead of the preview | DNS wildcard not routing to the web service, `PUBLIC_URL`/`PREVIEW_SUBDOMAIN_PREFIX` mismatch so `isPreviewHost` rejects the host, or a prefix changed without redeploying both host and web |
| Preview URL points at `preview.localhost` in remote web | `PUBLIC_URL` missing on the **host** and/or **web** service (`deploy/docker-compose*.yml` env) |
| Preview URL uses `preview.` but `<token>.<domain>` expected | `PREVIEW_SUBDOMAIN_PREFIX` is unset/default; set it to empty on the service and update wildcard DNS/TLS/route to `*.<domain>` |
| Preview iframe is blank on macOS desktop | Should use `http://localhost:<session-port>`/`http://127.0.0.1:<session-port>`; if it still shows `*.preview.localhost`, the host request did not hit the server's own loopback port or the image predates loopback listeners |
| Dev preview URL uses the wrong port or host | Vite `/api` proxy `changeOrigin: false` and host `PUBLIC_URL`; restart the dev stand after config changes |
| Edge returns 404/502 before reaching the app | Wildcard DNS/TLS certificate or edge route for `*.<prefix>.<domain>` (or `*.<domain>` with empty prefix) missing; test with `curl -H 'Host: <token>.<prefix>.<domain>' http://...:8080/` |
| HMR/WebSocket preview stays disconnected | Edge must forward WebSocket upgrades for the wildcard host; confirm upstream `ws://` reachability from the web container |
| TLS error only on preview subdomains | Certificate lacks `*.<prefix>.<domain>` (or `*.<domain>` with empty prefix) |
| Preview shows the 404 "Preview not available" page | Host-side session token is unknown, expired (short in-memory TTL), or the server restarted; open a fresh preview from the app |
| Main-app request with a preview `Origin` returns 403 | Host server blocks preview-origin requests to non-preview routes; use the preview URL in the preview frame |
