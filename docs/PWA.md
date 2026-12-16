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
- **Categories.** Notification kinds are `system`, `assignment`, `mention`, `escalation`, `structure`, `agent`, and `approval`. New push preference rows default to `assignment`, `mention`, `escalation`, `agent`, and `approval`; `system` and `structure` stay off until the user enables them. Add-on user channels start with no kinds enabled until the user picks them.
- **Approvals.** Approval requests are pushed to every eligible approver and respect the `approval` category toggle. The push payload's `unread` count, the test notification, and the app badge use total inbox unread: unread notifications plus pending approvals the user is eligible to decide. Approval queue jobs are dropped if the approval is no longer pending or the recipient is no longer eligible before delivery.
- **Organization notices.** An org-wide notice (no recipient actor) fans out to active user actors in the org, each evaluated against their own channel preferences, so a notice only reaches a channel whose category (`system` or `structure`) the user enabled. Fan-out is capped at 100 recipients per notice; beyond that the delivery is truncated and the server logs a warning (the in-app notice itself still exists).
- **Browser/PWA vs desktop app.** Browsers and installed PWAs use standard Web Push (VAPID). The Tauri desktop app does not use Web Push because its webview has no reliable Push API; it shows native OS notifications while the app process runs, including while hidden in the tray. Its enable toggle is per device and per org (stored locally) and requesting it asks the OS for notification permission. While running, approval requests also raise a native desktop notification when the desktop channel is enabled and `approval` is one of its categories.
- **iOS / iPadOS** delivers Web Push only to the app installed on the Home Screen (Share → Add to Home Screen). Permission must be requested from a user gesture: tap Enable in Settings → Notifications rather than expecting a prompt on load.
- **App badge.** The badge shows the current org and user's total inbox unread (unread notifications plus pending approvals). Supported browsers use the Badging API (`navigator.setAppBadge` / `clearAppBadge`); Chrome Android also shows its automatic notification badge while notifications are present. The desktop app uses `setBadgeCount` on macOS and Linux; on Windows it draws a numeric overlay badge on the taskbar button from a canvas PNG. The badge is cleared on logout, session expiry, and org switches with zero unread.
- **Tauri desktop clicks and startup.** With notification plugin 2.8.1, clicking a desktop notification focuses (or shows) the Harnesys window and opens the notification's org URL. Settings → Notifications also offers **Start Harnesys at login**: the app starts minimized in the tray (`--minimized`) so notifications still arrive after sign-in; choosing **Quit** from the tray stops the app and its notifications until the next launch or login.
- **VAPID config.** Leave `HARNESYS_VAPID_*` unset and the server generates a P-256 key pair once on first boot at `$HARNESYS_HOME/push-vapid.json` with mode `0600`. Set `HARNESYS_VAPID_SUBJECT`, `HARNESYS_VAPID_PUBLIC_KEY`, and `HARNESYS_VAPID_PRIVATE_KEY` together to override (a partial or mismatched key pair fails boot). An explicit `HARNESYS_VAPID_SUBJECT`, or `PUBLIC_URL` when the subject is unset, must be a `mailto:` with a non-empty address or an `https://` URL whose host is not `localhost`, `127.0.0.1`, or `::1`; `http:` and other schemes are rejected at boot. If neither is set, the server falls back to the placeholder `mailto:admin@localhost` and logs a warning. Apple push services require a real non-localhost contact/HTTPS subject. The private key is never logged or returned by the API.
- **Subscription rotation.** Registering a device returns a rotation token; only its SHA-256 hash is stored. When the browser rotates a push subscription, `pushsubscriptionchange` in `sw.js` resubscribes with the old options and, while the app is closed, calls the public rotate endpoint for every stored per-org registration matching the old endpoint; on success it updates the stored endpoint, subscription, and new token. If rotation fails (for example the token was already rotated, the org is gone, or no registration matches), the worker keeps the pending subscription in IndexedDB and notifies open clients so the next app open reconciles it. Devices registered before rotation tokens existed get a token on their next app visit (per active org, lazily on org activation). Disabling push in one org unregisters only that org's record; the shared browser subscription is kept while another org still uses it.
- **Verify in a production build.** The service worker is registered only in production builds (`import.meta.env.PROD`). Build with `cd apps/webui && bun run build`, serve the result over HTTPS or `localhost`, confirm the stamped `sw.js` includes the `push`, `notificationclick`, and `pushsubscriptionchange` handlers.

### Manual end-to-end checklist

Run against a production build (`cd apps/webui && bun run build`) served over HTTPS (or `localhost`). Real-device verification is user-side.

1. **Phone PWA (iOS and Android).** On iOS install via Share → Add to Home Screen; on Android install from Chrome's install prompt. Open the installed app, go to Settings → Notifications, tap Enable from the user gesture, allow OS permission, and confirm the device appears in the device list.
2. **Desktop browser.** Open the same origin in a Chromium browser (or install it as a PWA), enable push, and send a test notification; confirm the OS notification appears and clicking it focuses/opens the org URL.
3. **Tauri per OS.** Launch the desktop app on macOS, Linux, and Windows. Enable desktop notifications, send a test notification, and confirm delivery. Click a notification: the window shows/focuses and navigates to the org. On Windows confirm the taskbar overlay badge shows the unread number; on macOS/Linux confirm the dock/launcher badge count. Toggle **Start Harnesys at login**, relaunch (or sign out/in), and confirm it starts in the tray with `--minimized`; confirm **Quit** from the tray stops notifications until the next launch.
4. **Categories.** Enable push with categories including Approvals (and `system`/`structure` for org notices), trigger an approval request as an eligible approver, and confirm the push arrives and the badge count includes it. Trigger an organization notice and confirm active users with that category enabled receive it; disable the category and confirm it stops.
5. **Badge and disable.** Send a test notification and confirm the badge shows total inbox unread (notifications plus pending approvals); mark items read and confirm it clears. Disable push and unsubscribe; confirm the endpoint is removed and no further pushes arrive.
6. **Add-on channel.** Install/configure a per-user channel (for example `harnesys.notify-webhook` with a Target URL, `harnesys.telegram-bot`, or `harnesys.google-gmail`), enter its destination in Settings → Notifications, enable a category, and confirm delivery arrives at the configured destination.
7. **Rotation.** Where feasible, rotate a browser push subscription (for example clear site data or let the browser rotate it) while the app is closed and confirm the stored registration updates via the rotate endpoint or is reconciled on the next open without losing delivery.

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
