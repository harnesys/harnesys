---
title: "Browser and web access"
order: 4
description: "Organization browser settings, per-host engines, web search providers, website login credentials and the agent browser session model."
---

## Org browser settings

Browser and web settings live in **Settings → Agent setup → Browser** (`/o/<orgId>/settings/browser`). The page has four parts: **Search**, the per-host **Browser CLI** card, **Browser engines**, and **Website logins**. The server endpoints are under `/api/orgs/:orgId/browser`; the page and its mutations are organization-scoped. The online settings for default engine are stored in organization settings (`browser.defaultEngine`), and web search defaults are stored in the same organization settings (`webSearch`); the settings patch endpoint enforces the `org.update` capability for a signed-in user. Browser engine, CLI, allowlist and website-login endpoints sit under the organization path and require `OrgAccessGuard` (organization membership); mutations require `org.update` (`OrgUpdateGuard`), while credential attempt read/submit routes require `desk.write` (`DeskWriteGuard`). Per-agent exposure is controlled separately by the agent's `web` pack.

The organization default engine value is `auto` or an engine ID matching `^[a-z0-9][a-z0-9-]{0,63}$` (for example `obscura` or `chromium`). `auto` is the default and means "pick the first usable engine on the host". The browser pane switches the default by clicking the star on an engine row; clicking the star again resets it to `auto`. The engine row shows chips: **org default**, **system** (installed outside the managed directory), **not installed**, **update available**, **broken**, and capability chips such as screenshots, pdf, stealth build, ssrf guard, markdown and fetch cli.

## Browser engines

Engines are configured **per host**. The current server exposes the local host tab (`local`); engine installation is accepted only for the `local` host (`HOST_INSTALL_UNSUPPORTED` for any other). Each host card shows the allowlisted engines for that host, with actions:

- **Add engine** adds an engine ID to the host allowlist (writes it as enabled) so it can be configured; the menu lists catalog engines with an install recipe that are not yet on that host's list.
- **Install** / **Update** / **Reinstall** opens the engine install dialog. It fetches the available versions for the engine and host architecture, preselects the recommended version, labels versions **recommended** or unsupported, and shows the integrity badge: **checksum verified** when the catalog has a pinned SHA-256 for the version, or **publisher checksum unavailable** when the publisher does not publish one (download then relies on HTTPS only). Installation streams progress over SSE: `progress` events with download byte counts and `done`/`error` events. The download is performed on the local host and the engine is stored under the host engine directory.
- **Pause/Play** toggles the engine's enabled state in the host allowlist. An engine is usable only when it is on the host allowlist, installed and enabled, and not marked broken.
- **Remove** removes it from the allowlist and deletes managed installs for engines that have an install recipe.

The catalog in this build contains:

| Engine | Version | License | Capabilities | Approx. resources | Installation |
| --- | --- | --- | --- | --- | --- |
| Obscura | 0.2.4 (catalog marks it as a stealth build; install requests the stealth build) | Apache-2.0 | screenshots, pdf, stealth, ssrf guard, markdown, fetch cli, egress proxy | 30 MB RAM, 250 MB disk | Managed download per OS/arch, SHA-256 pinned for normal and stealth builds |
| Chromium | 156.0.8078.47 | BSD-3-Clause | screenshots, pdf, markdown, headed, egress proxy | 300 MB RAM, 670 MB disk | Managed Chrome for Testing download; supported on macOS x86_64/aarch64 and Linux x86_64 only |
| Lightpanda | 1.0.1 | AGPL-3.0 | markdown, fetch cli | 36 MB RAM, 150 MB disk | Managed binary download per OS/arch |
| Brave | 1.98.60 | MPL-2.0 | screenshots, pdf, headed, egress proxy | 320 MB RAM, 650 MB disk | Managed download (DMG on macOS, zip on Linux) |
| Chrome | system | Proprietary | screenshots, pdf, headed, egress proxy | 300 MB RAM, 700 MB disk | Detected system browser (macOS apps / Linux binaries), not installable |
| Edge | system | Proprietary | screenshots, pdf, headed, egress proxy | 320 MB RAM, 700 MB disk | Detected system browser |
| Vivaldi | system | Freeware | screenshots, pdf, headed, egress proxy | 320 MB RAM, 700 MB disk | Detected system browser |
| Opera | system | Freeware | screenshots, pdf, headed, egress proxy | 320 MB RAM, 650 MB disk | Detected system browser |

Installing a managed engine uses a target-specific URL template, format and pinned SHA-256 hash from the catalog; the engine probe reports whether each catalog and allowlisted engine is installed, which versions are present, whether a system binary was found, and whether the install looks broken. The **Browser CLI** card manages the separate `agent-browser` npm-based CLI that provides the `browser` tool surface. It shows the installed version and binary path, lists the commands parsed from the CLI's help output (version-matched to the installed CLI), and offers **Install** or **Check update** / **Update to vX**. The built-in pinned version is 0.44.0 with a registry integrity hash; a newer registry version can be installed by the update action. Managed CLI files live under `<HARNESYS_HOME>/tools/agent-browser/<version>` (default `~/.harnesys/tools/...`); if no managed install exists, the host falls back to `agent-browser` on `PATH`. If the CLI is missing, the `browser` and `browser_close` tools are not added to the web pack.

Engine selection for an agent's `web` pack is resolved in this order:

1. The agent pack's `engine` setting (an engine ID, optionally `id@version`).
2. The organization `browser.defaultEngine` setting when it is not `auto`.
3. The first allowlisted, installed, enabled, non-broken engine on the host.

An explicit engine ID (agent or organization) that is unknown, not installed, disabled or broken makes the pack fail with `BrowserEngineMissingError` rather than silently falling back. `auto` with no usable engine returns only `web_search` and `fetch`; the `browser` tools are omitted. An agent instance runs in **credentialed (hardened)** mode when its `web` pack spec includes one or more `browserLoginRefs`, the host provides credential resolver and egress proxy ports, and the platform is not Windows; that mode requires an engine with egress proxy capability.

## Web search

The `web` pack provides `web_search` and `fetch` to every agent granted the pack. Organization **Search** settings apply to every agent's `web` pack unless an agent overrides them in its pack settings:

| Setting | Default | Values and behavior |
| --- | --- | --- |
| Provider | `duckduckgo` | `duckduckgo` or `searxng`. DuckDuckGo requires no setup and posts to `https://html.duckduckgo.com/html/`; it detects anti-bot challenges and asks the user to switch to SearXNG or use browser/fetch for a known URL. |
| SearXNG URL | empty (falls back to `http://localhost:8888`) | Base URL of a self-hosted SearXNG instance with JSON API enabled; shown only when provider is `searxng`. Requests time out after 10 seconds. |
| Max results | `8` | Integer 1–20; used when a tool call omits `max_results`. |

`web_search` accepts a single `query` or a `queries` array of up to 5 entries (deduplicated; returns a single result object for one query or `{ queries: [...] }` for a batch). Each result entry carries `provider`, `results` (`title`, `url`, `snippet`), and provider metadata when available (`number_of_results`, `engines_used`, `unresponsive_engines`, `answers`, `infoboxes`). `max_results` is clamped to 1–20. SearXNG also accepts `language` (ISO 639-1 or `all`), `time_range` (`day`, `week`, `month`, `year`), `categories` (`general`, `news`, `images`), `pageno`, and `engines` (for example `["bing","startpage"]`); passing any of those with DuckDuckGo returns an error naming the searxng-only parameters and the current provider. DuckDuckGo requests are serialized with at least a 2-second gap; SearXNG requests with at least a 1-second gap. Search failures are returned as a result entry with an `error` string rather than thrown tool failures, and connection failures include guidance to check the SearXNG instance URL, switch provider, or use `fetch`/`browser_fetch` for known URLs.

`fetch` performs one HTTP request with `GET`, `POST`, `PUT`, `PATCH`, `DELETE` or `HEAD` to only `http`/`https` URLs. It returns `status`, `ok`, `statusText`, `headers`, `body` text and `durationMs`. `timeout_ms` defaults to the host HTTP default and is capped by the host maximum. The agent's `web` pack can override `provider`, `searxngUrl` and `maxResults` for that agent; `provider` and `maxResults` are the primary per-agent overrides. When the pack is used by an agent without its own overrides, organization settings are used as defaults.

## Browser credentials

**Website logins** on the Browser page are organization-scoped credentials that let an agent sign in to a site without seeing the password. Each credential has:

| Field | Required | Notes |
| --- | --- | --- |
| Name | yes | Unique in the organization; a duplicate name is rejected |
| Login URL | yes | Must be a valid `https` URL |
| Username | yes | Stored in the credential record |
| Password | yes on create | Stored in the host secret store under `browser-login:<id>`; on edit leave blank to keep the current password, entering a value replaces it |
| Username selector, password selector, submit selector | yes | Non-empty CSS selectors |
| Pre-login click selector | no | Clicked once before filling only when visible (for example a cookie-consent button); can be disambiguated with `:not([aria-hidden="true"])` |
| Success URL path prefix | no | Defaults to `/`; the current URL path must start with this prefix |
| Success cookie name, success selector | at least one | Login is verified only when the URL path matches and the cookie or selector is present |
| 2FA code selector, 2FA submit selector | no | When a code selector is set, a failed login can park the run and ask the user for a verification code |
| Extra egress hosts | no | Comma-separated additional hosts needed by the login; the login host is added automatically |

The dialog also collects an optional password on create and shows the current values on edit without returning the stored password. The page lists credentials with status chips (`unverified`, `ok`, `failing`, `locked`), a `2fa` chip when a code selector exists, last login time, login host and failure count; **Reset status** appears for `failing` or `locked` credentials and resets the failure state; **Delete** removes the credential, releases browser sessions bound to it and releases its egress proxy. Login results and credential resolutions are recorded in **Audit** as `browser.login_result`, `browser.login`, and `browser.credential.resolve` / `browser.credential.get` events with result `ok`, `denied` or `failed`.

Failure lockout is shared across attempts for a credential: the first two failures set status `failing`; the third failure locks the credential for 60 seconds (`lockedUntil`), and each later failure doubles the lock duration up to 15 minutes, capping at 15 minutes. A locked credential is listed as `locked`; authentication resolution returns `locked` and logs a denial. Resetting status clears the failure count and lock. The page warns that an agent receives `browser_login` whenever it is granted a login; deny the agent's shell tool policy (`tool:shell`) for a hardened session because with shell allowed the agent can read the browser session and the feature is not isolated from shell access. Login activity is recorded in Audit.

Credentials are granted to an agent through the `web` pack's `browserLoginRefs` array (the pack settings UI exposes this; each entry is a credential ID). `browser_credentials` lists only credentials present in that agent's `browserLoginRefs` that resolve as granted (status `ok`, or `locked` when the lockout window is active); `browser_login` refuses missing, unassigned or non-active credentials with `browser_login_not_allowed` and expects only `{ credentialId }`.

## Agent browser sessions

The `web` pack creates browser tools from the resolved engine and CLI:

- Always: `browser` (agent-browser command surface), `browser_close`.
- When the engine supports one-shot fetch (Obscura, Lightpanda): `browser_fetch`.
- In credentialed mode (a pack with `browserLoginRefs` on a platform with resolver and egress proxy support): `browser_login` and `browser_credentials` instead of the unrestricted browser surface; `browser_fetch` is omitted because the credentialed browser is restricted.

In the normal mode, `browser` accepts `{ command, args }` and runs the agent-browser CLI in a per-org, per-thread session named from the scope key. The tool description is version-matched to the installed CLI and warns not to guess commands; common commands include `open`, `snapshot`, `click`, `fill`, `type`, `press`, `get title|text|url`, `eval`, `screenshot`, `pdf`, `read <url>` (when one-shot fetch is supported), `tab`, `scroll`, `hover`, `select`, `upload`, `download`, `wait`, `navigate`, `back`, `forward`, `close`. Relative screenshot/pdf output paths are redirected into the host's `browser-artifacts/<session>` directory and swept after 7 days; absolute paths keep files elsewhere. The engine sidecar is released after an idle timeout (10 minutes) and `browser_close` stops the CLI session and engine sidecar; agents are told to always call `browser_close` when done.

In credentialed mode, the browser session is bound to the credential used by `browser_login` and runs behind a per-session local egress proxy whose allowlist is the credential's egress hosts (login host plus extra hosts). HTTPS traffic is allowed only to allowlisted hosts on port 443 and plain HTTP only on port 80; DNS is resolved and pinned, private/loopback/link-local IPv4 and IPv6 ranges are rejected, and a blocked host fails the command. Only commands on an allowlist are available: `open`, `snapshot`, `click`, `dblclick`, `type`, `fill`, `press`, `hover`, `focus`, `select`, `check`, `uncheck`, `scroll`, `scrollintoview`, `wait`, `back`, `forward`, `reload`, `tab`, `get title|text|url|count`, `is visible|enabled|checked`, `screenshot`, `close`. `eval`, cookies, storage, state, HAR, network, upload, download, auth, flow, set and batch are unavailable by design. Calling `browser` before `browser_login` fails with `browser_not_credentialed`; if the bound credential stops being active (for example it is reset to failing or deleted), the session is released.

`browser_login` itself is a direct tool with a `credentialed` side effect and an `ask` gate; it reads the password through the host's credential socket plugin without placing the password in the tool input, result or logs. On a login failure with a challenge/multi-step form, the host parks the run and asks the user to submit a verification code, retype credentials, or import a browser session within 10 minutes; submitting input through `/api/orgs/:orgId/browser/credentials/:credentialId/attempt/:attemptId/input` resumes the parked run. A successful or failed login updates the credential status, records an audit entry, and a failure reaching the lockout threshold releases the credential's sessions and egress proxy. `browser_login` returns `{ ok, url }`; error prefixes are `browser_login_not_allowed` (missing, locked or not granted) and `browser_login_failed` (selectors or success markers did not match; do not retry blindly).

The agent's `web` pack spec fields are `provider`, `searxngUrl`, `maxResults`, `engine`, `allowPrivateNetwork`, `stealth`, `headed`, and `browserLoginRefs`. `stealth` is honored only for engines with a stealth capability (Obscura has a separate stealth build), `headed` only for engines with a headed capability, and `allowPrivateNetwork` permits private-network targets in the normal (non-credentialed) browser session; credentialed sessions are always restricted by the egress proxy. The pack's browser skill provides the command reference (`browser` skill), and the generic `fetch` tool remains available for HTTP requests outside a browser session. See [Web tools](/tools/reference/web/) for the tool contracts and [Agents capabilities](/agents/capabilities/) for how pack grants are attached to agents.
