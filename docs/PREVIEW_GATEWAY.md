# Preview Gateway

Browser previews run on per-session origins: `<token>.preview.<main-host>`. Each session gets an opaque token label, so previews cannot read the main app's cookies or storage. Local/desktop uses `*.preview.localhost`; remote web uses `*.<PUBLIC_URL hostname>` prefixed with `preview.` (for example `https://harnesys.example.com` → `<token>.preview.harnesys.example.com`).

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
| Desktop / local | `<token>.preview.localhost:<host-port>` directly | No web wrapper; host server answers on its own port |
| Local Vite dev (`bun run dev`) | Iframe points directly at host port | Vite `/api` proxy uses `changeOrigin: true` so the host sees `127.0.0.1:<apiPort>` and builds correct preview URLs; Vite does not serve previews |
| Split Docker (`deploy/docker-compose.yml`, `deploy/docker-compose.image.yml`) | `https://<token>.preview.<domain>` | Edge routes to `web:8080`; web wrapper proxies to `HARNESYS_UPSTREAM` (host) |
| Unified Docker (`deploy/unified.Dockerfile`, `deploy/docker-compose.unified.yml`, `deploy/docker-compose.searxng.yml`) | `https://<token>.preview.<domain>` | Edge routes to `app:8080`; the bundled web wrapper proxies to the in-container host |

`apps/webui/server/index.ts` checks the incoming Host (or comma-separated `x-forwarded-host`) before the WebSocket and `/api` branches:

- Preview HTTP requests (any method, path, query, body) go to `proxyPreviewRequest` in `apps/webui/server/proxy.ts` → `HARNESYS_UPSTREAM`, preserving method/path/query/body/streaming/headers and setting `x-forwarded-host` to the original incoming host plus `x-forwarded-proto` (`https` when the original URL is HTTPS or incoming `x-forwarded-proto` is `https`, otherwise `http`). Upstream redirects are not followed by the wrapper: 3xx statuses and `Location` reach the browser unchanged. Upstream responses pass through untouched; SPA static files and their security headers are never applied.
- Preview WebSocket upgrades (any path, e.g. Vite HMR `/`) bridge to `ws(s)://<upstream host><pathname><search>`. The wrapper forwards filtered incoming request headers (cookies, authorization, origin, user-agent, and other end-to-end headers), excluding hop-by-hop headers (`connection`, `keep-alive`, `proxy-*`, `te`, `trailer`, `transfer-encoding`, `upgrade`), `host`, and all `sec-websocket-*` handshake headers; it then sets `x-forwarded-host` and `x-forwarded-proto` and preserves the offered subprotocols (`new WebSocket(url, { headers, protocols })`; Bun supports header options, no query fallback). The host server rewrites `Origin` (and `Referer`) to the loopback dev-server origin before connecting upstream.
- Non-preview requests keep existing behavior: `/api/*` proxy and SPA static with `X-Frame-Options: DENY` / `frame-ancestors 'none'`. The `/api/*` proxy forwards incoming `x-forwarded-host`/`x-forwarded-proto` when present, or fills them from the incoming `Host`/protocol, so host-side preview URL generation works on remote web even without `PUBLIC_URL`.

## Host matching

`apps/webui/server/config.ts` derives the preview suffix in `loadConfig` / `isPreviewHost`:

- `PUBLIC_URL=https://harnesys.example.com` → preview hosts match `*.preview.harnesys.example.com`.
- `PUBLIC_URL` unset → fallback `*.preview.localhost`.

There is no separate preview-domain override. Matching ignores ports and compares hostnames case-insensitively; bare `preview.<domain>` and multi-label prefixes do not match.

## Remote web requirement: wildcard DNS and TLS

For remote web builds, preview origins are subdomains of the public host. Configure the edge to route them to the same web service port (`8080`):

1. `PUBLIC_URL=https://harnesys.example.com` on the host **and** the web service (compose passes it to both). Without `PUBLIC_URL`, host-side URL generation falls back to `*.preview.localhost`, which browsers cannot reach from another machine.
2. Wildcard DNS record `*.preview.harnesys.example.com` → the same entry point as the main domain.
3. A TLS certificate covering `*.preview.harnesys.example.com` (wildcard for the preview label; a single-label wildcard does not cover deeper nesting). Wildcard certificates require a DNS-01 challenge; [Dokploy setup steps](../deploy/DOKPLOY.md#make-browser-previews-work-on-dokploy) cover the Traefik resolver and notes that free `sslip.io` domains cannot issue them.
4. Edge routing `*.preview.harnesys.example.com` → `web:8080` (split) or `app:8080` (unified), with WebSocket upgrades and SSE unbuffered. Do not add redirects or auth gates that block subdomain requests unless the host server's preview auth handles them.

Local and desktop installs need no DNS or TLS: `*.preview.localhost` resolves to loopback automatically and browsers treat localhost as a secure context.

## Security isolation

- Preview origins differ from the main app origin (`hostname` differs), so main-app cookies/local storage are unavailable to previewed content. Preview tokens are bearer capabilities scoped to a short-lived in-memory session: treat the URL as a secret, open a fresh preview after expiry, and stop a preview when done.
- Preview responses set `Referrer-Policy: no-referrer` so preview URLs are not leaked through `Referer` headers.
- Static previews are rooted at the opened file's directory; hidden dot segments and traversal outside the root are blocked.
- Main-app SPA responses keep `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'`; preview responses come from the project/dev server and are proxied without those SPA headers.
- Preview iframes use `sandbox="allow-scripts allow-forms allow-modals allow-popups allow-same-origin"` on the distinct preview origin (storage works within that preview origin while remaining isolated from the main app). The `srcDoc` fallback keeps the sandbox without `allow-same-origin`.
- The web wrapper never serves `dist/` or `/healthz` on a preview host; all preview paths, including `/api/*`, go to the host server, which enforces token validity and isolation.
- Do not expose the host's internal port directly to the internet; publish only the web wrapper (port `8080`) and let the host server validate preview hosts via `x-forwarded-host` / `Host`.

## Troubleshooting

| Symptom | Check |
|---|---|
| Preview subdomain shows the main SPA or 404 instead of the preview | DNS wildcard not routing to the web service, or `PUBLIC_URL` mismatch so `isPreviewHost` rejects the host |
| Preview URL points at `preview.localhost` in remote web | `PUBLIC_URL` missing on the **host** and/or **web** service (`deploy/docker-compose*.yml` env) |
| Dev preview URL uses the wrong port or host | Vite `/api` proxy `changeOrigin: true` and host `PUBLIC_URL`; restart the dev stand after config changes |
| Edge returns 404/502 before reaching the app | Wildcard DNS/TLS certificate or edge route for `*.preview.<domain>` missing; test with `curl -H 'Host: <token>.preview.<domain>' http://...:8080/` |
| HMR/WebSocket preview stays disconnected | Edge must forward WebSocket upgrades for the wildcard host; confirm upstream `ws://` reachability from the web container |
| TLS error only on preview subdomains | Certificate lacks `*.preview.<domain>` |
| Preview shows the 404 "Preview not available" page | Host-side session token is unknown, expired (short in-memory TTL), or the server restarted; open a fresh preview from the app |
| Main-app request with a preview `Origin` returns 403 | Host server blocks preview-origin requests to non-preview routes; use the preview URL in the preview frame |
