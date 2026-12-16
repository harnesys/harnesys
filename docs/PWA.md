# Web app (PWA)

The desk installs as an app on Android, iOS/iPadOS, and desktop Chromium from the same self-hosted origin. No app store, no second build: the web UI in `apps/webui` is the app.

## What ships

| File | Role |
|---|---|
| `apps/webui/public/site.webmanifest` | Name, `standalone` display, `#0f1114` theme, 192/512 icons in `any` and `maskable` variants |
| `apps/webui/public/icon.svg`, `icon-maskable.svg` | Icon sources; `scripts/icons-web.sh` rasterizes the manifest icons and `apple-touch-icon.png` from them |
| `apps/webui/index.html` | `theme-color` (synced to the resolved theme), Apple web-app meta, manifest link |
| `apps/webui/public/sw.js` | Service worker: shell + asset caching, offline fallback, update handshake |
| `apps/webui/public/offline.html` | Standalone offline page used when even the shell is missing |
| `apps/webui/src/features/pwa` | Runtime registration, install prompt, update prompt, Settings → Install app |

`vite.config.ts` stamps `sw.js` with a per-build `BUILD_ID`, so every redeploy produces a byte-different worker and the browser detects the update.

## Caching rules

- App shell (`index.html`, `offline.html`, manifest, icons) is precached at worker install.
- `/assets/*` is content-hashed and served cache-first.
- Icons and the manifest are served stale-while-revalidate.
- Navigations are network-first; offline they fall back to the cached shell, then to `offline.html`.
- `/api/*` is never intercepted: sessions, SSE, and terminal WebSockets go straight to the host. The app is not offline-capable by design.

## HTTPS is mandatory for install

Browsers register a service worker and offer installation only in a secure context (HTTPS or `localhost`).

- Behind TLS (Dokploy/Traefik, Caddy, nginx) install prompts and the offline shell work.
- Plain `http://192.168.x.x:8080` stays a browser tab: no worker, no install prompt, and Settings → Install app reports "HTTPS required".
- Serve the app at a domain root. `start_url`, `scope`, and worker scope are `/`; a subpath deployment (`https://host/harnesys/`) would need a Vite `base` and relative manifest paths, which are not configured.

## Push notifications

Settings → Notifications lets each user enable external delivery per org and choose notification categories per channel. The in-app inbox is always on.

- **HTTPS is required** for Web Push: the service worker and Push API exist only in a secure context. `localhost` works for local checks, but real devices and Apple push services need a public HTTPS origin.
- **Browser/PWA vs desktop app.** Browsers and installed PWAs use standard Web Push (VAPID). The Tauri desktop app does not use Web Push because its webview has no reliable Push API; it shows native OS notifications while the app process runs, including while hidden in the tray. Its enable toggle is per device and per org (stored locally) and requesting it asks the OS for notification permission.
- **iOS / iPadOS** delivers Web Push only to the app installed on the Home Screen (Share → Add to Home Screen). Permission must be requested from a user gesture: tap Enable in Settings → Notifications rather than expecting a prompt on load.
- **App badge.** The badge shows the current org and user's unread *notifications* count (`notificationUnread`; approvals are not pushed and not counted). Supported browsers use the Badging API (`navigator.setAppBadge` / `clearAppBadge`). On Chrome Android the OS also shows its automatic notification badge while notifications are present. The desktop app uses `setBadgeCount` on macOS and Linux; Windows has no numeric Tauri badge API, so the badge is a documented no-op there (notifications still work). The badge is cleared on logout, session expiry, and org switches with zero unread.
- **VAPID config.** Leave `HARNESYS_VAPID_*` unset and the server generates a P-256 key pair once on first boot at `$HARNESYS_HOME/push-vapid.json` with mode `0600`. Set `HARNESYS_VAPID_SUBJECT`, `HARNESYS_VAPID_PUBLIC_KEY`, and `HARNESYS_VAPID_PRIVATE_KEY` together to override (a partial or mismatched key pair fails boot). An explicit `HARNESYS_VAPID_SUBJECT`, or `PUBLIC_URL` when the subject is unset, must be a `mailto:` with a non-empty address or an `https://` URL whose host is not `localhost`, `127.0.0.1`, or `::1`; `http:` and other schemes are rejected at boot. If neither is set, the server falls back to the placeholder `mailto:admin@localhost` and logs a warning. Apple push services require a real non-localhost contact/HTTPS subject. The private key is never logged or returned by the API.
- **Subscription rotation.** When a browser rotates a push subscription while the app is open, `pushsubscriptionchange` in `sw.js` resubscribes using the old options, stores the pending subscription in IndexedDB, and asks open clients to re-register it. If the rotation happens while the app is closed, this is an accepted platform limitation: the server prunes the old endpoint when the push service answers `410`, and the next app open reconciles the pending subscription and registers the new endpoint. If the browser dropped the subscription without delivering an event, re-enable push on that device.
- **Verify in a production build.** The service worker is registered only in production builds (`import.meta.env.PROD`). Build with `cd apps/webui && bun run build`, serve the result over HTTPS or `localhost`, confirm the stamped `sw.js` includes the `push`, `notificationclick`, and `pushsubscriptionchange` handlers, then enable push from Settings → Notifications, send a test notification, and check the badge and category toggles.

## Reverse proxy (Traefik / Dokploy)

Enable HTTPS on the domain route and point it at `app:8080` — nothing PWA-specific to configure. Keep these properties:

- The app's own `cache-control` header: `/sw.js` is `no-cache` so the browser revalidates the worker; hashed `/assets/*` are `immutable`.
- No redirects or rewrites for `/sw.js` and `/site.webmanifest` — a redirect breaks the worker scope.
- SSE (`text/event-stream`) and WebSocket upgrades stay unbuffered; the app sets `X-Accel-Buffering: no` and Traefik does not buffer streamed responses.
- Edge Basic Auth still works (the browser attaches credentials to worker fetches), but each device must pass the challenge once before install.

## Install steps per platform

- **Android (Chrome)** — install toast, or Settings → Install app → Install app.
- **iOS / iPadOS (Safari)** — Share → Add to Home Screen. iOS has no install prompt; a home-screen shortcut is offered even over plain HTTP, but without a worker there is no cached shell and no update prompt.
- **Desktop Chromium** — install icon in the address bar, or Settings → Install app.

## Updates

Redeploy the image. Open tabs show "New version is ready" after the browser revalidates `sw.js` (on navigation, or from Settings → Install app → Check for updates); Reload applies the new worker (`skipWaiting` + `controllerchange`). Caches of previous builds are deleted on activate.

## Development

Registration is disabled in dev builds (`import.meta.env.PROD`), because caching breaks HMR. To test the installed flow:

```bash
cd apps/webui && bun run build
bun apps/webui/server/index.ts    # serves dist on HARNESYS_WEB_PORT (8080)
```

Open the served URL over HTTPS or `localhost`. Plain-HTTP LAN origins cannot register the worker.

Regenerate icons after editing the SVG sources with `./scripts/icons-web.sh`.
