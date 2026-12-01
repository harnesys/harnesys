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
