---
title: "Install as an app (PWA)"
description: "What the PWA build includes, the HTTPS requirement, install steps per platform, service worker caching and offline behavior, and update handling."
order: 6
---

# Install as an app (PWA)

## What ships

The WebUI build in `apps/webui` includes these progressive-web-app assets in `public/`:

- `site.webmanifest` — name and short name `Harnesys`, description, `start_url: "/"`, `scope:
  "/"`, `display: "standalone"`, `orientation: "any"`, background and theme color `#0f1114`,
  categories `productivity` and `developer`, `launch_handler.client_mode: "focus-existing"`, and
  192×192/512×512 PNG icons in both `any` and `maskable` purposes.
- `index.html` metadata — `mobile-web-app-capable` and `apple-mobile-web-app-capable`, status bar
  style `black`, title `Harnesys`, 180×180 `apple-touch-icon.png`, favicon links, and manifest link.
- `sw.js` — the service worker, built with a stamped `__BUILD_ID__` and `PRECACHE_ASSETS` list
  produced by a Vite plugin from the built `index.html` `/assets/...` references.
- `offline.html` — a standalone offline page with a **Reload** button.
- Icons: `favicon.svg`, `favicon.ico`, `favicon-96x96.png`, `apple-touch-icon.png`, `icon.svg`,
  `icon-maskable.svg`, and `web-app-manifest-*.png` variants.

The PWA is only the client shell. It does not include a host backend; it connects to the
`harnesys-web` server (or whatever serves the built UI) and its API.

## HTTPS requirement

Service workers and install prompts require a **secure context**: HTTPS, or localhost for local
testing. `shouldRegisterServiceWorker()` in `apps/webui/src/features/pwa/model/pwa.ts` requires:

1. `import.meta.env.PROD` — development builds do not register a worker;
2. `window.isSecureContext && 'serviceWorker' in navigator`;
3. not running inside the Tauri desktop shell (`__TAURI_INTERNALS__` absent).

On plain HTTP the service worker stays unregistered, the install prompt is not offered, and push
notifications are unavailable. **Settings → Install app** shows **Plain HTTP** versus **HTTPS**
under **Secure connection** and explains the requirement. Terminate TLS at your reverse proxy so
the browser reaches the site over HTTPS; the web server's proxy forwards `x-forwarded-proto` so
API cookies use the secure flag. On iOS, Web Push also requires the app to be added to the Home
Screen and opened from there. Push additionally needs VAPID keys and a valid subject
(`HARNESYS_VAPID_SUBJECT`, or `PUBLIC_URL` if it is a non-localhost `https://` URL or a `mailto:`
with an address); keys are auto-generated at `HARNESYS_HOME/push-vapid.json` (`0600`) otherwise.

## Installing on mobile and desktop

The runtime captures `beforeinstallprompt` (cancels the default prompt and stores the event) and
listens for `appinstalled`. A persistent toast **Install Harnesys** with an **Install** action is
shown once when the browser offers installation, unless the user dismissed it before
(`localStorage` key `harnesys.pwa.install-dismissed`). The same install controls are in **Settings
→ Install app**:

| Platform shown | Steps displayed |
| --- | --- |
| **iOS / iPadOS** | Open the page in Safari → tap Share → choose **Add to Home Screen** → **Add**. |
| **Android** | Open the browser menu → choose **Install app** or **Add to Home screen**. |
| **Desktop** | Use the install icon in the address bar or the browser menu → choose **Install Harnesys**. |

When a stored install prompt is available, the pane shows an **Install app** button (the browser
asks for confirmation before adding the icon). On iOS, push notification guidance links directly
to **Install app settings**. Installed status is detected via `display-mode` matches
(`standalone`, `fullscreen`, `minimal-ui`) or `navigator.standalone` and shown as **Installed**
versus **Browser tab**. The installed app opens in its own standalone window with the manifest
icons and focuses an existing window on launch (`focus-existing`).

## Caching and offline

The service worker uses two versioned caches named with the build stamp:
`harnesys-shell-<BUILD_ID>` and `harnesys-assets-<BUILD_ID>`.

**Install:** precaches the shell paths (`/index.html`, `/offline.html`, `/site.webmanifest`,
favicons, icons, and manifest PNGs) and the pre-cache asset list stamped from the build. Precache
failures for individual files are ignored (`cache.add(path).catch(...)`).

**Activate:** deletes every cache whose name is not one of the two current caches, then claims
open clients. The next navigation refreshes the browser's HTML and service worker.

**Fetch handling** — only same-origin `GET` requests are intercepted; `/api/*` and `/sw.js` are
always passed through to the network, as are cross-origin requests and non-GET requests:

- **Navigations** — network first. If the network fails, the worker returns cached `/index.html`
  (the app shell), or `/offline.html` if the shell is not cached. The bundled `offline.html`
  states that the app shell is installed but the host is unreachable and offers **Reload**.
  In practice the cached shell loads offline even though API requests fail until the host is
  reachable.
- **`/assets/*`** — cache first; on a miss fetches from the network and stores successful
  responses in the asset cache.
- **Other static files** (`.css`, `.js`, `.png`, `.svg`, `.webmanifest`, fonts, `.wasm`, etc.) —
  serves the cached copy if present while refreshing from the network in the background; on a
  miss waits for the network and caches successful responses, or returns HTTP 504 `offline` if
  neither is available.
- **Web Push** — `push` events show a notification using the payload title/body/tag (defaults
  title `Harnesys`, tag `harnesys-notification`), icon and badge, and update the app badge from
  `data.unread` when supported. Clicking focuses an existing window for `data.orgId` (or
  navigates it to `data.url` / `/o/<orgId>/`) or opens a new window. A `pushsubscriptionchange`
  event attempts to resubscribe, rotates the server registration through
  `/api/orgs/<orgId>/notifications/push/rotate` with the stored rotate token, and keeps pending
  state in IndexedDB (`harnesys-push`) for reconciliation if that fails; open windows receive a
  `PUSH_SUBSCRIPTION_CHANGED` message.

## Updating

Two different updates are involved:

1. **App shell (PWA).** The service worker is registered at `/sw.js` with `scope: '/'` and
   `updateViaCache: 'none'`. When an installed worker is waiting (or installing), the runtime sets
   update status `available`. The desk shows a persistent toast **New version is ready** with a
   **Reload** action, and **Settings → Install app → Updates** offers **Check for updates** and
   **Reload to update**. Applying the update posts `{ type: 'SKIP_WAITING' }` to the waiting
   worker and reloads the page on the `controllerchange` event (or reloads directly if there is no
   waiting worker). Browsers may also deliver a new worker on their own schedule; closing and
   reopening the installed app eventually activates it. Activating a new worker removes the old
   caches.
2. **Host/server.** The PWA uses the same server that serves the shell. Server updates follow
   the deployment method (desktop auto-update, Docker image pull, or `harnesys update`). The app
   shell update only refreshes UI assets; it does not upgrade the host. See
   [Updates](/install/updates/).

## Troubleshooting

- **Install app says "HTTPS required":** open the deployment through its HTTPS origin behind the
  TLS terminator and reload. Plain HTTP keeps the worker unregistered and the prompt hidden.
- **Settings → Install app says "Disabled in development builds":** the UI is running from Vite
  dev. Run `bun run build` and serve `apps/webui/dist` over HTTPS (or use a production container).
- **No install prompt appears:** not every browser fires `beforeinstallprompt` immediately or at
  all. Use the browser menu/address bar, the iOS Share → Add to Home Screen steps, or check the
  pane's platform-specific instructions. Clearing the dismissed flag (`harnesys.pwa.install-dismissed`)
  restores the install toast.
- **Updates section says the service worker is not active:** the worker is only registered in a
  production, secure context outside Tauri. Check the Secure connection row; serve over HTTPS and
  confirm `sw.js` is reachable at the site root.
- **Offline page or blank app offline:** navigations use the cached `index.html` when available;
  API calls require the host. If you enabled HTTPS after an HTTP visit, reload to register the
  worker and populate caches. The app cannot reach the host over an unreachable network or VPN.
- **Push unavailable on iPhone/iPad:** add the app to the Home Screen and open it from there;
  the pane shows **Add Harnesys to your Home Screen** when this is the blocker. On all platforms,
  push requires HTTPS, browser permission, and working VAPID configuration.
- **Push subscription stops after browser changes keys:** the service worker rotates the
  registration and retries through IndexedDB pending state; if the server rejects the rotate
  token, open the app so the client can reconcile, or disable/re-enable push on that device in
  Settings → Notifications.
- **New build not applied:** in **Settings → Install app → Updates** click **Check for updates**,
  then **Reload to update**. Closing all installed windows or clearing site data also forces a
  fresh fetch of the shell.
