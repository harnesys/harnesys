---
title: "Bundled add-ons"
order: 6
description: "The add-on packages shipped in the repository add-ons directory: versions, connections, permissions, triggers, tools and links to their reference pages."
---

## Bundled package list

The repository's `add-ons/` directory contains 18 packages. They are discovered automatically as **System** (`builtin`) packages; no host policy source allowlist is needed for them. Each is enabled per organization from **Settings → Agent setup → Add-ons → Marketplace** after reviewing the consent dialog. The table is generated from each package's `addon.json`.

| Package ID | Version | Title | Activation | Connections | Declared permissions | Runtime additions |
| --- | --- | --- | --- | --- | --- | --- |
| `harnesys.github` | 1.2.0 | GitHub | resident | `github` (github-installation, many) | http.fetch (`api.github.com`), accounts.use (`github`), worker, lifecycle.resident, trigger, source | 21-tool pack, `github.repo-events` trigger, repo poller worker, `github-repos` git source |
| `harnesys.google-gmail` | 1.6.0 | Gmail | resident | `google` (google-account, many) | http.fetch (`www.googleapis.com`), accounts.use (`google`), files.write, worker, lifecycle.resident, trigger | 7-tool pack (6 standalone tools + REST-like `message` action tool), `gmail.message` trigger, email notification channel, mail poller worker, `labels` route, access-filter config |
| `harnesys.google-calendar` | 1.0.0 | Google Calendar | lazy | `google` (google-account, many) | http.fetch, accounts.use | 5-tool pack |
| `harnesys.google-drive` | 1.0.0 | Google Drive | lazy | `google` (google-account, many; scopes drive) | http.fetch, accounts.use, source | `google-drive` source kind |
| `harnesys.google-docs` | 1.0.0 | Google Docs | lazy | `google` (google-account, many; scopes documents) | http.fetch, accounts.use | 2-tool pack |
| `harnesys.google-sheets` | 1.0.0 | Google Sheets | lazy | `google` (google-account, many; scopes spreadsheets) | http.fetch, accounts.use | 4-tool pack |
| `harnesys.google-youtube` | 1.0.0 | YouTube | lazy | `google` (google-account, many; scopes youtube, youtube-upload, youtube-manage, yt-analytics) | http.fetch, accounts.use, files.read | 11-tool pack |
| `harnesys.google-search-console` | 1.0.0 | Google Search Console | lazy | `google` (google-account, many; scopes webmasters) | http.fetch, accounts.use | 2-tool pack |
| `harnesys.telegram-bot` | 1.5.1 | Telegram bot | resident | `telegram-bot` (one, optional) | http.fetch (`api.telegram.org`), accounts.use, worker, lifecycle.resident, bridge.inbound, files.read, runs.read, threads.compact, usage.read, skills.read | telegram transport, telegram notification channel, poller worker, chats/pair/unbind routes and view |
| `harnesys.telegram-groups` | 1.7.0 | Telegram groups | resident | `telegram-bot` (one, optional) | http.fetch, accounts.use, worker, lifecycle.resident, bridge.inbound, files.read, runs.read, runs.dispatch, threads.create, threads.read, threads.write, agents.read, bindings.write, threads.compact, usage.read, skills.read | telegram transport, poller worker, chats/topics/connect/unbind/bindings routes and view |
| `harnesys.telegram-account` | 1.2.0 | Telegram account | resident | `telegram-user` (one) | worker, lifecycle.resident, trigger, accounts.use, accounts.credentials (high), http.fetch, files.read, files.write | 23-tool pack, `telegram.feed` trigger, feed-poller worker, `/sources` route and view |
| `harnesys.telegram-tools` | 1.1.0 | Telegram tools | lazy | `telegram-bot` (many) | http.fetch (`api.telegram.org`), accounts.use, files.read, files.write | 15-tool pack |
| `harnesys.notion` | 1.0.3 | Notion | lazy | none | http.fetch (`api.notion.com`) | 10-tool pack, `howto` skill, `token` config secret |
| `harnesys.openapi` | 1.2.0 | OpenAPI Gateway | lazy | none | http.fetch (`allowHttp: true`), agents.read, files.read, files.locate, files.write | 10-tool pack, 9 routes, view, `usage` skill, migrations (quota 16 MB) |
| `harnesys.webhook` | 2.2.2 | Webhook | lazy | none | trigger, routes.public | `webhook.http` trigger, public POST/GET routes, org routes, view, migrations (quota 8 MB) |
| `harnesys.scheduler` | 1.6.0 | Scheduler | resident | none | trigger, lifecycle.resident, org.read, agents.read, threads.create, approvals.request | `scheduler.cron` trigger, `schedules.missed` event, `tick` planner job, `/schedules` route, view, migrations (quota 16 MB) |
| `harnesys.drawio` | 0.1.0 | Draw.io | lazy | none | none | `.drawio` viewer, `/viewer` and `/template` routes |
| `harnesys.notify-webhook` | 1.1.0 | Webhook notifications | lazy | none | http.fetch | `webhook` notification channel (recipient `url`) |

Secret configuration fields for each package are declared in its manifest; package-specific details are on the pages linked below. In the table, `http.fetch` without a host scope means the manifest declares no scope restriction; the dispatcher's `http.fetch` definition allows any host when no scope is granted, which is why the UI shows the reason text rather than a host list.

## GitHub

[GitHub add-on](/integrations/addons/github/) — connects one or more GitHub App installations. It exposes a `github` tool pack with 21 tools for repositories, contents, code search, issues, pull requests, reviews, merges, Actions workflow runs and reruns. The `github.repo-events` trigger polls issues, pull requests and workflow runs with ETag caching and per-stream watermarks; a resident poller worker watches repos every `poll_sec` seconds (default 300, range 60–3600). A `github-repos` source kind mounts repositories as git sources for knowledge and projects. The add-on's view shows status, capabilities, permissions, connection, configuration, automations and a repository table from `/repos`. GitHub App creation, installation accounts and webhook signatures are described on the add-on page and in [Apps and connections](/integrations/apps/).

## Google

All seven Google add-ons use the same `google` connection (`google-account`) and declare only the Google scopes they need. The Google account is created in **Settings → Integrations → Apps → Google** through a Google OAuth client; a grant containing the `youtube` scope is stored under the separate `youtube` partition.

- [Gmail](/integrations/addons/google/#gmail) — tool pack `gmail` (standalone tools and the REST-like `gmail_message` action tool for search/read/thread/send/delete/save attachment; trash-by-default deletion with `gmail-modify` scope; attachments up to 6 MB), `gmail.message` trigger with Gmail query/labels/exclude filters, `email` notification channel, resident mail poller (`poll_sec` 30–3600 default 60; `poll_disabled` pause), and access filters that block accounts, labels/folders, senders and keywords from tools and triggers.
- [Google Calendar](/integrations/addons/google/#calendar) — tool pack `calendar` (list calendars/events, create/update/delete events; primary calendar default; list default 25 max 250).
- [Google Drive](/integrations/addons/google/#drive) — source kind `google-drive` mounting Drive folders; the view lets you browse folders and attach/refresh/detach them as knowledge sources. Google-native Docs/Sheets/Slides/Drawings are exported to DOCX/XLSX/PDF; unsupported native types are skipped.
- [Google Docs](/integrations/addons/google/#docs) — tool pack `docs` (read as plain text, append text).
- [Google Sheets](/integrations/addons/google/#sheets) — tool pack `sheets` (list tabs, read/write ranges, append rows).
- [YouTube](/integrations/addons/google/#youtube) — tool pack `youtube` (channels, videos, metadata updates, resumable video upload from the workspace up to 1 GB, thumbnails up to 2 MB, playlists, comments, analytics). YouTube grants use the dedicated account partition.
- [Google Search Console](/integrations/addons/google/#search-console) — tool pack `search-console` (list verified sites and query search analytics).

## Telegram

Four packages cover Telegram, and they are deliberately independent so an organization can use any combination:

- [Telegram bot](/integrations/addons/telegram/#bot) — direct-message transport and notification channel. A personal bot pairs private chats to Harnesys threads one-to-one with a `/start` pair code; replies, drafts, HITL asks and attachments come back through the bot. It also contributes the `telegram` notification channel (`chatId`).
- [Telegram groups](/integrations/addons/telegram/#groups) — group and forum-topic transport. Groups register via `/start` or `/join` when the bot is an administrator or privacy mode is disabled; an administrator connects a group or topic to a thread, with responder mode `auto` (agent answers every message) or `mention` (only @mentions and replies). Batches queued group messages into agent turns with configurable batch/char/backlog/TTL and reply anchoring settings.
- [Telegram account](/integrations/addons/telegram/#account) — MTProto user account. Watches configured channels/groups, stores and filters posts, fires `telegram.feed` trigger instances, and exposes a 23-tool pack to read dialogs/history/chats/participants/topics, send/edit/delete/forward/copy/react/pin messages, send media/albums, join/leave chats and download attachments. Includes `read_only`, `allowed_chats`, `join_allowed`, send-rate limits and media size caps. Uses the high-risk `accounts.credentials` permission because MTProto needs the session inside the add-on.
- [Telegram tools](/integrations/addons/telegram/#tools) — optional 15-tool pack over the Bot API (`telegram` pack). It never calls `getUpdates`, so it can safely share a bot token with the transport add-ons. It supports `read_only`, `allowed_chats`, `default_chat` and per-bot `bots` JSON rules.

## Notion

[Notion add-on](/integrations/addons/notion/) — a lazy tool-only add-on using a Notion internal integration token stored in host vault (`config` field `token`, `config.read`/secret access). It provides 10 tools (`notion_search`, `notion_get_page`, `notion_get_page_content`, `notion_create_page`, `notion_update_page`, `notion_append_blocks`, `notion_update_block`, `notion_delete_block`, `notion_query_database`, `notion_get_database`) and the `howto` skill. There is no OAuth connection or account record; pages and databases must be shared with the integration inside Notion.

## OpenAPI

[OpenAPI add-on](/integrations/addons/openapi/) — an API gateway implemented as a lazy add-on with its own SQLite tables. Administrators import OpenAPI 3.x or Swagger 2.0 JSON specs (up to 4 MB) per project, choose a base URL and one of five auth kinds, and grant operations to agents individually or in bulk. Agents receive the `api` tool pack (`api_list`, `api_docs`, `api_get`, `api_post`, `api_put`, `api_patch`, `api_delete`, `api_grants_list`, `api_grants_grant`, `api_grants_revoke`), which checks per-agent grants on every call, shapes responses, supports batches and file uploads, and never exposes stored credentials. The add-on page has tables for projects and operations with grant toggles.

## Webhook

[Webhook add-on](/integrations/addons/webhooks/#inbound-webhook) — the `webhook.http` trigger. Each trigger instance owns a public endpoint with a generated 24-hex URL token under `/api/addons/public/<orgId>/harnesys.webhook/r/<token>`. Configurable HMAC (`sha256`/`sha1`/`sha512`, hex/base64, signature header with optional `algo=` prefix) or API-key header verification, payload text extraction (fast `text` field, `textPath`, `textTemplate`, fallback), dedupe window, throttle, `Idempotency-Key` replay for 24 hours, optional GET, custom success responses and a delivery log are all per instance. The view shows webhooks and recent deliveries with row actions to send a test, rotate the URL or rotate the signing secret. It declares `trigger` and high-risk `routes.public` and is the only bundled add-on with public routes.

## Scheduler

[Scheduler add-on](/integrations/addons/webhooks/#scheduler-add-on) — the `scheduler.cron` trigger plus the `tick` planner job (every 60 seconds, 55-second timeout, `catchUp: "none"`, default enabled). Cron expressions are evaluated in the organization timezone (falling back to UTC if org settings cannot be read), with a helper `check_cron` action and `status` action. Missed runs follow `miss_policy`: `catch-up` fires within an hour, `skip` advances silently, and `escalate` advances and opens an approval inbox question when the target has an agent and thread. It also contributes the `schedules` event domain (`missed`) and the `/schedules` route and view table. The add-on is resident because it keeps the planner process alive; `permissions` include `approvals.request` and `threads.create` for schedules that create a dedicated thread.

## Draw.io

[Draw.io add-on](/integrations/addons/drawio/) — a lazy, no-permission add-on that registers a viewer contribution for the `.drawio` extension and serves the embedded draw.io editor page at `/viewer` plus the starter diagram XML at `/template`. It adds **New Draw.io** in the sources tree folder menu for editable diagrams. The editor runs inside a sandboxed iframe and saves via the file pane's `viewer.*` postMessage protocol.

## Notify webhook

[Notify webhook](/integrations/addons/webhooks/#notification-webhook) — a lazy, connectionless notification channel add-on implementing channel kind `webhook`. Both fire notifications and per-user notification deliveries send a JSON `POST` to the recipient's configured `url` with `{ title, text, fields, event, instanceId }`. A non-2xx response fails the delivery: the fire journal records the failure and queued user deliveries retry while the failure is retryable (5xx or network errors). Its only permission is that it can send HTTP requests to user-configured URLs.
