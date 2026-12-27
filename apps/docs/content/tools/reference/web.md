---
title: "Web tools"
order: 10
description: "Reference for web_search, fetch and the browser toolset."
---

# Web tools

The `web` pack exposes `web_search`, `fetch`, and a browser subset selected at pack creation: `browser` and `browser_close` always when the agent-browser CLI is available; `browser_fetch` on one-shot engines (`obscura`, `lightpanda`); in hardened mode `browser_login` and `browser_credentials` replace `browser_fetch`. The pack also ships the `browser` skill (which bypasses the agent's skill allowlist). Search provider and result limits default from organization settings; browser engine resolution uses the agent pack spec, then the organization default engine, then the first installed/enabled/usable engine on the host.

| Tool | Operations | Side effect | Default gate | Policy key |
| --- | --- | --- | --- | --- |
| `web_search` | `network` | read | ask | `tool:web_search` |
| `fetch` | `network` | read | ask | `tool:fetch` |
| `browser_fetch` | `network` | read | ask | `tool:browser_fetch` |
| `browser` | `network` | write | ask | `tool:browser` |
| `browser_close` | `network` | read | ask | `tool:browser_close` |
| `browser_login` | `network` | credentialed | ask (forced gate) | `tool:browser_login` |
| `browser_credentials` | none | read | allow | `tool:browser_credentials` |

## `web_search`

Searches the web through `duckduckgo` (no setup) or a SearXNG instance. Input: `query` (single search request) and/or `queries` (batch of up to 5 queries, returned in request order; duplicates removed; empty list gives `query is required`; more than 5 gives `up to 5 queries per call`), `max_results` (integer 1–20; defaults to pack/org `maxResults`, built-in default 8, invalid values clamp to default), and SearXNG-only refinements: `language` (ISO 639-1 or `all`), `time_range` (`day`, `week`, `month`, `year`), `categories` (`general`, `news`, `images`), `pageno` (integer ≥ 1), `engines` (string array, e.g. `["bing","startpage"]`). Passing any SearXNG-only parameter with the `duckduckgo` provider returns `{ error: "<params> require the searxng web search provider; current provider is duckduckgo — drop these parameters or set the provider to searxng in org browser settings" }`.

A single query returns one entry; a batch returns `{ queries: entries }`. Each entry is `{ query, provider, results: [...], number_of_results?, engines_used?, unresponsive_engines?, dropped_unusable_links?, answers?, infoboxes? }` or `{ query, provider, error }` on provider failure. Provider errors are returned as `error` in the entry rather than thrown.

## `fetch`

HTTP request to `url` (required) with `method` (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`; default `GET`), optional `headers` (string map), `body` (string; ignored for GET/HEAD), `timeout_ms` (integer ≥ 1, default 30,000 ms, max 600,000; clamped). URLs must parse and use `http:` or `https:` (`http: invalid URL: ...`, `http: only http/https URLs are allowed, got <protocol>`). Returns `{ status, ok, statusText, headers, body, durationMs }` (body read as text). Aborts with the run signal (`http aborted`); timeout throws `http timed out after <n>ms`.

## Browser tools

### `browser`

Runs the agent-browser CLI in the thread's browser session. Input: `command` (string, required — the CLI command, e.g. `open`, `snapshot`, `click`, `fill`, `press`, `get`, `eval`, `screenshot`, `pdf`, `read`, `tab`, `wait`, `close`), `args` (string array; one token per argument, never a shell line and never repeat the command word; `click` → `["@e129"]`, `fill` → `["@e130","Test User"]`, `open` → `["https://example.com"]`, `tab` → `["new","https://example.com"]` or `["1"]`). Commands are version-matched to the installed CLI; the description tells the model to load the `browser` skill (`browser { command: "skills", args: ["get", "core", "--full"] }`) and that `help` is not a valid CLI command. The session is keyed by `<orgId>:<threadId>`; the engine sidecar is shared per scope and releases after a 10-minute timeout if not closed. Relative screenshot/PDF output paths are redirected to `<HARNESYS_HOME>/browser-artifacts/<session>` (default `~/.harnesys/browser-artifacts/<session>`) (artifacts older than 7 days are swept); pass an absolute path to keep a file elsewhere. Success returns `{ output, engine }` where `output` is the CLI stdout/stderr joined; a non-zero exit throws `agent-browser <command> failed: <tail>`. Errors: `browser: command is required` when empty/leading `-`; `agent-browser CLI is not available on this host`; attach failures when the engine port does not match.

In **hardened** sessions (`browserLoginRefs` non-empty and credential resolver + egress proxy available), commands are restricted by `browser-command-allowlist`: simple commands `open`, `snapshot`, `click`, `dblclick`, `type`, `fill`, `press`, `hover`, `focus`, `select`, `check`, `uncheck`, `scroll`, `scrollintoview`, `wait`, `back`, `forward`, `reload`, `tab`, `screenshot`, `close`; `get title|text|url|count`; `is visible|enabled|checked`; an allowlist of flags (`--json`, `--text`, `--timeout`, `--full-page`, `--label`, `--interactive`, `--compact`, `--depth`, `--selector`, `--new-tab`, `--by`, `-i`, `-c`, `-d`, `-s` and value flags); navigation URLs with local/script/extension schemes (`file:`, `javascript:`, `data:`, `blob:`, `chrome:`, `chrome-extension:`, `about:`, `view-source:`, `vbscript:`, `ftp:`, `ws:`, `wss:`) are blocked. Disallowed commands throw `BrowserCommandNotAllowedError` with code `browser_command_not_allowed`. A hardened session also requires `browser_login` before browser use (`browser_not_credentialed` error: call `browser_login` with a granted credential first). Egress goes through a per-session proxy scoped to the credential's hosts.

### `browser_close`

Takes no input. Closes the CLI session, releases the credentialed session binding and stops the engine sidecar; returns `{ closed: true }`. Always call it when done.

### `browser_fetch`

One-shot page scrape to Markdown without a browser session, available only when the resolved engine supports `oneShotFetch` (`obscura`, `lightpanda`; not system browsers like Chrome/Chromium/Brave/Edge/Vivaldi/Opera). Input: `url` (string, required), `max_bytes` (integer ≥ 200, Lightpanda only via `--dump-max-bytes`). Returns `{ url, markdown, engine, bytes }`; when the page yields no content after the retry with `--wait-until networkidle0` (non-Lightpanda), adds `note` explaining it is an unreadable page (JS shell/WAF block), not an empty page, plus `waited_for_network_idle: true` and optional `warning` from stderr. Process timeout is 60 seconds; non-zero exit throws `browser_fetch failed: ...`.

### `browser_login`

Logs the current browser session into a website with a credential granted to this agent. Input: `credentialId` (string, required; listed by `browser_credentials`). The forced `ask` gate means every login requires approval. The password stays in the vault and never enters input, output or logs; the host injects credentials through the credential provider protocol, fills selectors, checks success markers and uses an egress proxy scoped to the credential hosts. Returns `{ ok, url }`. Error codes: `browser_login_not_allowed` (credential missing, locked or not granted; do not retry), `browser_login_failed` (selectors/success markers did not match; do not retry, ask the user to fix the credential). A login that needs a verification code, manual sign-in or session import parks the run with an approval/question and resumes after the user responds. Attempts expire after 10 minutes. Login activity is audited.

### `browser_credentials`

Takes no input. Returns `{ items: [{ credentialId, name, loginUrl, status }] }` for website logins granted to this agent, where `status` is `ok`, `locked`, `missing` or `not_granted`. An empty list means the owner has granted none. Use `credentialId` with `browser_login`.

## Engines, settings and credentials in the UI

The org **Browser** page configures web search defaults (`Provider` duckduckgo/searxng, `SearXNG URL` default `http://localhost:8888`, `Max results` 1–20 default 8), the per-host **Browser engines** list, the org default engine, the managed `agent-browser` CLI and **Website logins**. An engine is usable only when it is on the host list, installed and enabled and not broken. The engine catalog (`packages/harnesys/src/packs/web/browser/engine-definitions.ts`) contains `obscura` (Apache-2.0; screenshots, PDF, stealth build, SSRF guard, Markdown, one-shot fetch, egress proxy), `chromium` (Chrome for Testing), `lightpanda` (AGPL-3.0; Markdown, one-shot fetch), `brave`, `chrome`, `edge`, `vivaldi` and `opera` (system browsers where available). Engine selection can pin `engineId@version`; `resolveBrowserEngine` treats an explicitly pinned engine that is not usable as a `missing` error (`browser engine "<id>" is not available: ...`) rather than silently falling back, while an unset/`auto`/`org-default` selection falls back to the org default then the first usable engine, or returns `none` (only `web_search` and `fetch` are exposed).

Agent **Capabilities → Tools → web → Settings** overrides search provider/URL/max results, browser engine (every installed version is an option; the badged option follows the organization default), **Allow private network (SSRF guard off)**, **Stealth (Obscura only)**, **Headed window**, and the **Allowed website logins** checklist. Selecting any login enters hardened mode when backed by the resolver and egress proxy; the form shows `hardened · shell denied` only when `tool:shell` is set to Deny, otherwise `insecure · shell allowed` with an explanation that a shell-capable agent can read the browser profile, vault key or credential socket.

Website logins are created in **Browser → Website logins → Add website login** with: `Name`, `Login URL (https)`, `Username`, `Password` (optional new password on edit), `Username selector`, `Password selector`, `Submit selector`, optional `Pre-login click selector`, `Success URL path prefix` (default `/`), `Success cookie name`, `Success selector` (at least one success indicator required), optional 2FA selectors and `Egress hosts`. Logins list status and provide edit, reset status and delete (deleting the credential deletes the stored password).
