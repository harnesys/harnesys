---
title: "Previews"
order: 7
description: "The in-workspace preview pane, preview session kinds, port detection, the preview gateway, wildcard subdomains, and expiring preview tokens."
---

## Preview pane

The preview pane is an IDE tab (kind `preview`) opened with the globe **Open preview** button in the IDE tab bar or top bar, or with **Open browser** on the IDE home screen. A fresh tab shows an **Open preview** form with two ways to start:

- **Running servers** lists TCP ports detected on this machine (see below). Clicking one sets the preview port. **Port** accepts `1`–`65535` (default placeholder `5173`); submitting an invalid or out-of-range number shows `Enter a port between 1 and 65535.` and **Open preview** creates a proxy session.
- **Website** accepts an `http://` or `https://` address (or a bare host, which is treated as `https://`) and **Open website** creates an external website session. The request fails with `Enter a website address.` if the field is empty.

Once a session is active, the pane is an iframe with a browser-style toolbar:

- **Back** / **Forward** navigate a per-tab path history capped at 100 entries; **Reload preview** restarts the frame.
- The address bar accepts a local path (`/docs`), a loopback address with a port (`localhost:5174/path`, which switches the tab to that proxy port), or an external URL (which opens a new website preview tab). `Cmd/Ctrl+Enter` opens the address in a new tab. Invalid input shows `Enter a valid local path or http(s) website address`.
- **Select element for chat** enables an element inspector inside the page. Clicking an element inserts its selector, tag, id, classes, text, bounding box, computed styles, and HTML into the chat composer chosen in the **Insert into chat** picker. If no agent/thread is selected, a toast asks you to choose one in the preview toolbar.
- The viewport control switches between **Full**, **Mobile** (390×844), **Tablet** (768×1024), **Laptop** (1280×800), **Desktop** (1440×900), and a custom size (200–4000 px per side). A custom size is shown in the status bar.
- **Open in browser** opens the current preview URL in a new browser window (or the system opener on desktop). **Stop preview** deletes the session and returns the tab to the form.
- The right-side **Console** panel receives page `console` calls and evaluation results, keeps the latest 500 entries, and has an expression input (`> Evaluate expression in page`) that evaluates code in the page.

The server injects a small bridge script into served HTML for all three session kinds. It reports navigation, console output, element selections, and evaluation results, and strips the `__preview_theme` query parameter (added by the UI so page styling follows the app theme) before forwarding requests upstream.

Opening an `.html` file in the file pane shows a similar preview. Clean project files create a static preview session; unsaved/dirty buffers, non-project files, or failed session creation fall back to a sandboxed `srcDoc` iframe. The toolbar also toggles **Edit source** / **Show source**, **Reload preview**, and **Download**.

## Ports and sessions

Preview sessions are created per organization through the REST endpoints under `/api/orgs/:orgId/previews` and are held in memory only. Three kinds exist:

| Kind | Created from | Target | Session URL | WebSocket |
| --- | --- | --- | --- | --- |
| `static` | Clean HTML file in a local project, or `POST /previews/static` with `sourceId`, `path`, optional `worktreeId` | Directory containing the relative file path on this host | `<origin>/<entry-file>` | Not supported (404) |
| `proxy` | Port or detected server, or `POST /previews/proxy` with `port` | `http://127.0.0.1:<port>`, then `http://[::1]:<port>` | `<origin>/` | Bridged |
| `external` | Website URL, or `POST /previews/external` with `url` | Remote HTTP(S) origin through the server-side proxy | `<origin>/<path>` | Not supported (501) |

**Port detection** (`GET /api/orgs/:orgId/previews/ports`) lists TCP listeners owned by descendant processes of the Harnesys server process, excluding the Harnesys server port itself. It reads `/proc` on Linux, `ps` + `lsof` on macOS, and PowerShell + `netstat` on Windows, and returns `{ port, pid, command }` sorted by port. Servers started outside the server's process tree (for example a system service) are not listed. The UI refreshes the list on demand and caches it for 5 seconds.

**Static previews** require the source to be host-bound to the current machine; other sources fail with HTTP 422 `PREVIEW_SOURCE_NOT_LOCAL` (`Preview requires a local source on this host: …`). The `path` must be relative (absolute paths, `..`, and null bytes are rejected), and the static root is resolved to the real directory containing that file. Requests serve files strictly inside that directory, resolve directories and extensionless routes to `index.html`, reject symlink escapes, allow only `GET`/`HEAD` (otherwise 405 with `Allow: GET, HEAD`), and send `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff`.

**Proxy previews** reject the Harnesys server port with HTTP 400 `PREVIEW_PORT_RESERVED` (`Port <n> is reserved for the Harnesys server`). Requests are forwarded to loopback, rewriting `Host`, `Origin`, and `Referer`; responses strip hop-by-hop headers, remove `X-Frame-Options` and `frame-ancestors` from CSP, strip `Domain` from `Set-Cookie`, rewrite loopback redirects on the same port back to the preview origin, and inject the bridge into HTML. An unreachable dev server returns a 502 page titled **Dev server unavailable** with `The dev server is not reachable on port <n> at 127.0.0.1 or [::1]. Start it, then retry.` and a **Retry** link. WebSocket upgrades are bridged to the same loopback targets (first `127.0.0.1`, then `[::1]`); closing with `1011 dev server unavailable on port <n>` indicates neither answered.

**External previews** only accept HTTP(S) URLs without embedded credentials. Local, private, and reserved IPv4/IPv6 ranges and hostnames such as `localhost`, `*.local`, `*.internal`, and `metadata.google.internal` are rejected, and hostnames are DNS-resolved and checked (cached 30 seconds). Creation and proxying follow up to 5 redirects; the initial target probe times out after 10 seconds. The proxy drops `Cookie`/`Authorization` when redirecting to a different origin, rewrites same-origin `Location` and `Set-Cookie` values for the preview origin, removes `X-Frame-Options` and CSP headers, sets `Cache-Control: no-store`, and injects the bridge into HTML. Failures render a 502 **Website unavailable** page with the concrete reason (for example `only http:// and https:// addresses are supported`, `local, private, and reserved network addresses are not allowed`, `could not resolve <host>`, `timed out while opening <host>`, or `too many redirects while opening <host>`). External previews do not support WebSockets (501, `WebSocket is not available for external previews.`).

Sessions are reused while active: a static session is keyed by org + source + worktree + normalized path, a proxy session by org + port, and an external session by org + final origin/path. Listing, creating, and deleting sessions require a signed-in user with membership in the requested organization; the `DELETE /api/orgs/:orgId/previews/:id` call stops the session immediately and releases its loopback listener.

## Preview gateway

The Harnesys server wraps its request handler with a preview gateway. Before normal routing, it checks the request host (`Host`, or the first `X-Forwarded-Host` value if present). A host that names a preview session is handled by the gateway instead of the app or API; everything else continues to the normal Harnesys server.

```mermaid
flowchart LR
  Browser -->|preview host| Web["Web wrapper :8080"]
  Web -->|proxy to upstream| Host["Harnesys server"]
  Host -->|match preview host| Gateway["Preview gateway"]
  Gateway --> Static["Static files"]
  Gateway --> Proxy["Loopback dev server"]
  Gateway --> External["External website"]
  Browser -->|app host| Web
  Web -->|"/api proxies"| API["Harnesys API"]
```

In the production web wrapper (`apps/webui/server`), any host whose name is exactly one DNS label plus the configured preview domain is treated as a preview host and proxied to the upstream Harnesys server for every path and method, including `/api/*` paths and WebSocket upgrades. Preview redirects are not followed server-side (`redirect: manual`), so the browser receives them; WebSocket upgrades are forwarded with hop-by-hop headers removed and `X-Forwarded-Host`/`X-Forwarded-Proto` set. Non-preview requests serve the SPA and proxy `/api/*` to the API with the same forwarded headers.

Because preview pages run inside the Harnesys UI iframe (`allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-same-origin`), the gateway blocks cross-origin requests back into the main app: any request whose `Origin` is `null` or matches a preview hostname is answered with `403 Forbidden` (`text/plain`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`). This keeps preview content from calling organization APIs using the app's ambient session.

Unknown or expired tokens return an HTML error page (404 **Preview not available**, `This preview session does not exist or has expired.`). The bridge script itself is served at its fixed preview path for `GET`/`HEAD` on any valid session.

## Wildcard subdomains

Preview URLs use a per-session token as the leftmost DNS label:

```
<token>.<prefix>.<public-hostname>      # default prefix: preview
<token>.<public-hostname>               # when PREVIEW_SUBDOMAIN_PREFIX is empty
```

- `PUBLIC_URL` sets the base hostname. When it is unset, remote browser previews are not routable; requests from loopback hosts instead use a per-session loopback listener bound to `127.0.0.1` on a random port (`http://127.0.0.1:<port>/` or `http://localhost:<port>/`).
- `PREVIEW_SUBDOMAIN_PREFIX` defaults to `preview`. It must be a single DNS label matching `^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$` or be empty; otherwise config loading fails with `PREVIEW_SUBDOMAIN_PREFIX must be a single DNS label (a-z, 0-9, hyphen) or empty`. Both the host server and the web wrapper read it.
- Behind a reverse proxy, the original host is taken from the first `X-Forwarded-Host` value and the protocol from `X-Forwarded-Proto`; without those headers, a loopback `Host` triggers loopback mode.

Deployment requirements follow directly from the URL shape: point wildcard DNS and a wildcard TLS certificate at the web wrapper for `*.<prefix>.<hostname>` (or `*.<hostname>` with an empty prefix), and route all paths, including `/api/*` and WebSocket upgrades, on those preview hosts to the web wrapper. The wrapper computes its preview suffix from `PUBLIC_URL` (falling back to `localhost`) and `PREVIEW_SUBDOMAIN_PREFIX`; set the same `PUBLIC_URL`/`PREVIEW_SUBDOMAIN_PREFIX` on both containers. Relevant environment variables:

| Variable | Default | Used by |
| --- | --- | --- |
| `PUBLIC_URL` | unset | Host URL generation and host matching; web wrapper preview suffix |
| `PREVIEW_SUBDOMAIN_PREFIX` | `preview` | Both host and web wrapper |
| `SERVER_PORT` | `47474` | Host API port; web wrapper upstream default |
| `HARNESYS_WEB_PORT` / `WEB_PORT` | `8080` | Web wrapper listen port |
| `HARNESYS_UPSTREAM` / `UPSTREAM` | `http://127.0.0.1:<SERVER_PORT>` | Web wrapper upstream origin |

See [Environment variables](/reference/env/) for the full variable reference.

## Auth and expiring tokens

A preview token is generated from 16 random bytes as 32 lowercase hex characters. Every preview URL is therefore a bearer capability: no Harnesys login or cookie is required to load it, so anyone who obtains an active URL can view the preview until it expires or is deleted.

- **Lifetime:** every session expires 4 hours after creation (`expiresAt` is returned by the API and shown on the session view). There is no renewal; once expired, the token returns the 404 error page. Reopening the same static file, proxy port, or external URL creates a new session and token.
- **Storage:** sessions live in an in-memory map only. Restarting the Harnesys server invalidates all preview URLs. Deleting a session through **Stop preview** or the REST API removes the token immediately; loopback listeners are closed and their expiry timers cleared when a session is deleted, expires, or the server shuts down.
- **API access:** the preview REST endpoints (`/api/orgs/:orgId/previews`, `/ports`, `/static`, `/proxy`, `/external`, `/:id`) sit behind session authentication and organization membership. Non-session principals get `No session principal resolved` (401); users without a membership in the organization get `No membership for the requested organization` (403); a conflicting organization header is rejected as an org scope mismatch.
- **Origin separation:** preview hosts are separate origins from the app, and preview origins (plus `null`) are rejected as `Origin` on main-app requests, so preview pages cannot call Harnesys APIs with the user's session.

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| 502 **Dev server unavailable** | Nothing is listening on `127.0.0.1:<port>` or `[::1]:<port>`. Start the dev server in a terminal inside the workspace, bind it to loopback, or pick another port from **Running servers**. |
| `Port <n> is reserved for the Harnesys server` | The chosen port equals `SERVER_PORT`. Use the dev server's actual port. |
| 404 **Preview not available** | The token expired (4-hour lifetime), the session was stopped, or the server restarted. Reopen the preview tab or re-create the session. |
| `Preview requires a local source on this host` (422) | Static HTML previews only work for host-bound sources on this machine. Use a proxy preview or open the file through a local source. |
| `Preview path must be relative to the project root` / `Preview path is not accessible` | The static entry path is absolute, contains `..`, or the containing folder does not exist. Open the file from the project tree instead. |
| 502 **Website unavailable** | The URL is invalid, uses credentials, points to a local/private/reserved address, does not resolve, timed out (10 s), or exceeded 5 redirects. Check the message on the error page. |
| `WebSocket unavailable` (501 on external, 404 on static, 503 on proxy) | Only proxy previews bridge WebSockets, and proxy upgrades require the Bun server. |
| Preview host opens the main app or 404s at the proxy | The DNS/TLS wildcard or `PUBLIC_URL`/`PREVIEW_SUBDOMAIN_PREFIX` do not match the URL shape. Confirm the prefix on both host and web wrapper and that only a single label precedes the preview domain. |
| **Running servers** stays empty | No listening TCP ports belong to child processes of the Harnesys server, the OS port scan tool is unavailable, or the server only exposes its own port. Start the dev server from the workspace terminal and click refresh. |
| 403 `Forbidden` from the app API | A preview page tried to call the main app origin. Preview pages must use their own preview origin; use relative URLs inside the preview. |
| `Organization context is unavailable` in the preview pane | The preview tab was opened without an active organization. Reopen it from an organization workspace. |
