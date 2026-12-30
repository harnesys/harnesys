---
title: "Google add-ons"
order: 8
description: "The seven bundled Google add-ons: Gmail, Calendar, Drive, Docs, Sheets, YouTube and Search Console, their tools, scopes, triggers, sources and OAuth setup."
---

## Shared shape

Each Google add-on is a separate package with one `google` connection (`google-account`, cardinality `many`) and an `http.fetch` permission scoped to `www.googleapis.com` plus `accounts.use` scoped to `google`. None of them handle OAuth tokens directly: the host resolves the bound Google account's access token (refreshing it from the stored refresh token when needed) and injects it into request `auth` blocks. A Google account requires a `google-oauth-client` application in **Settings → Integrations → Apps → Google**, and scopes selected on the account must cover the add-on's scopes. A Google account grant containing the `youtube` scope is stored under partition `youtube`, separate from an ordinary Google account for the same identity.

All Google tools accept an optional `accountId`; it is needed when several Google accounts are bound, otherwise the single bound account is used. Tool names below are the agent-facing names (`<pack>_<tool>`); the manifest descriptors use the unprefixed local names.

## Gmail

`harnesys.google-gmail` 1.6.0 is resident and binds the `google` connection with scopes `gmail-readonly`, `gmail-send` and `gmail-modify`. It declares `http.fetch`, `accounts.use`, `files.write`, `worker`, `lifecycle.resident` and `trigger`, and contributes the `gmail` tool pack, the `gmail.message` trigger, an `email` notification channel, the `gmail-mail-poller` worker and the `labels` route used by the access-filter config. Its view shows status, capabilities, permissions, connections, config and automations.

### Tools

The pack keeps the standalone action tools for existing agents and adds the REST-like `gmail_message` tool (one flat `action` schema, dashboard style): actions `search`, `read`, `read_thread`, `send`, `delete` and `save_attachment` forward to the same handlers and access filters. `search`, `read` and `read_thread` are reads (default allow); `send`, `delete` and `save_attachment` are writes (default ask), and `message` declares `fs.write` plus `pathField: path` for `save_attachment`. Policy keys are `tool:gmail_message` and per-action `tool:gmail_message:<action>`.

| Tool | Effect | Inputs and limits |
| --- | --- | --- |
| `gmail_search_messages` | read | `query` required (Gmail search syntax), optional `accountId`, `maxResults` 1–25 default 10; returns id, threadId, snippet, subject, from, date per match |
| `gmail_read_message` | read | `messageId`; returns headers (from/to/cc/subject/date), text/plain body, attachment list with stable `partId`, filename, mimeType, size, and the current `attachmentId` |
| `gmail_read_thread` | read | `threadId`; returns each message in order with headers, text/plain bodies and attachments (`partId` stays stable across reads; `attachmentId` does not) |
| `gmail_send_message` | write | `to`, `subject`, `body` required; optional `cc`, `accountId`; plain-text RFC 822 message sent from the bound account; `to` and `cc` accept comma-separated addresses; a non-ASCII subject is RFC 2047 encoded |
| `gmail_save_attachment` | write | `messageId`, a `path` relative to the current working directory or an absolute path inside that directory or a connected source, and one of `partId`, unique `filename`, or `attachmentId`. The host resolves a relative path against the run working directory before the add-on writes it, then links that file into the current thread the same way `attach_file` mode `link` does. The chat opens the file in place; the bytes are not copied. A stale `attachmentId` still selects the file when the message has one attachment. Files up to 6 MB, written in 4 MB chunks. Declares `fs.write` and `pathField: path` |
| `gmail_delete_message` | destructive | `messageId`; `permanent` defaults to `false`, which moves the message to Trash (recoverable in Gmail); `permanent: true` deletes it immediately and irreversibly (`DELETE`, skipping Trash). Checks access filters before mutating and requires the `gmail-modify` scope |
| `gmail_message` | write (per-action) | REST-like resource tool: flat `action` (`search`, `read`, `read_thread`, `send`, `delete`, `save_attachment`) plus the same action-specific fields as the standalone tools. `search`/`read`/`read_thread` are reads; `send`/`delete`/`save_attachment` are writes; `delete` follows the `gmail_delete_message` trash/permanent behavior and is destructive |

### Access filters

The add-on config holds a per-organization blocklist that applies to every agent-facing Gmail surface (tools, triggers and the poller):

| Key | Control | Meaning |
| --- | --- | --- |
| `blocked_accounts` | checklist of bound accounts | Accounts agents cannot use at all: every Gmail tool call fails with `permission_denied` and the poller skips the account. |
| `blocked_labels` | checklist of Gmail labels/folders grouped by bound account, loaded live from the `labels` route | Messages carrying any selected label are hidden from `search_messages` and denied on `read_message`, `read_thread`, `save_attachment`, `delete_message` and the equivalent `message` actions. Values are `accountId:labelId`, so blocking a label in one account does not affect another. |
| `blocked_senders` | tag list of email addresses or domains | Matching senders (exact address, domain or subdomain) are hidden from every bound account; Gmail search excludes them and results are re-checked locally. |
| `blocked_terms` | tag list of words or phrases | Case-insensitive substring matches against sender, subject, snippet and body; hidden from search, denied on reads/attachments/deletes, and skipped by triggers. |

Blocked search matches are omitted silently; direct reads or deletes of a blocked message, or reads of a thread containing one, throw `permission_denied` without returning content. The poller skips blocked accounts and drops blocked messages before firing `gmail.message`, so trigger payloads never expose blocked mail. Filters are read from `ctx.config` on every tool call and poll cycle, so config changes take effect without restarting the add-on.

### Trigger, notifications and poller

`gmail.message` (**New Gmail message**) fires for each new message in any bound Gmail account matching the filters. Fields:

| Key | Label | Meaning |
| --- | --- | --- |
| `query` | Gmail search query | Gmail search syntax applied by Gmail itself; empty matches every new message. It is combined with label filters (`label:x` or `label:"x y"`). |
| `labels` | Required labels | Comma-separated Gmail labels; every listed label must be present (Gmail query clauses). |
| `exclude` | Exclude terms | Comma-separated terms checked locally, case-insensitively, against subject + sender + snippet; any match skips the message. |

Limits are `perDay: 200` and `throttleSec: 5`. Actions are `status` (filters, per-account history watermark, pending message count, fire counters) and `reset_watermark` (optionally `{ accountId }`; clears the Gmail history watermark for one or all bound accounts and returns the cleared account IDs, noting the next poll re-baselines to the current `historyId` without replaying messages). The trigger uses Gmail `history.list` with `historyTypes=messageAdded` starting from the stored watermark; if the history ID has expired it falls back to a Gmail search using the stored date. Messages are claimed in the `fired` table by `instanceId:threadId:messageId`, fires whose outcome is not accepted are released for retry, and candidates whose Gmail search index lags behind `history.list` are stored in a pending table and retried on later polls. The fire payload carries `messageId`, `threadId`, `from`, `subject`, `snippet`, `url` (Gmail link); the task title is the subject, text is the snippet, fields are From and a Link.

The poller reads the add-on config `poll_sec` (clamped 30–3600 seconds, default 60) and `poll_disabled` (boolean; pauses polling while preserving the historyId watermark), and ignores accounts selected in `blocked_accounts`. It computes an initial watermark `historyId` without firing existing mail when it first sees an account, sleeps with ±15% jitter, and on Gmail rate limits backs off from 30 seconds doubling up to 10 minutes. Before firing, each candidate is checked against the access filters (`blocked_labels`, `blocked_senders`, `blocked_terms`); blocked messages are dropped silently. When an account rejects credentials (`account_failed`), the poller reports `invalid_credentials` to the Apps account record. The add-on also contributes the `email` notification channel with recipient field `to` (email address); both fire notifications and per-user notification deliveries can target an address and send through the bound Gmail account (`send_message` uses the same `to`/`cc`/plain-text constraints).

## Calendar

`harnesys.google-calendar` 1.0.0 is lazy, binds `google` with scope `calendar`, declares `http.fetch` and `accounts.use`, and contributes the `calendar` pack:

| Tool | Effect | Behavior |
| --- | --- | --- |
| `calendar_list_calendars` | read | Lists the account's calendars with ids, time zones and access roles; `maxResults` defaults to 100, max 250. The primary calendar ID is `primary`. |
| `calendar_list_events` | read | Lists events on a calendar (`calendarId` default `primary`), expanded occurrences, ordered by start. Optional `timeMin`/`timeMax` (RFC 3339) and `query`; `maxResults` default 25, max 250. |
| `calendar_create_event` | write | Requires `summary`, `start`, `end`; optional `description`, `location`, `attendees` (array of email strings). RFC 3339 date-times or `YYYY-MM-DD` for all-day events (`end` exclusive for all-day). |
| `calendar_update_event` | write (idempotent) | Requires `calendarId`/default and `eventId`; patches only the passed fields (`summary`, `start`, `end`, `description`, `location`, `attendees`); rejects a no-op patch with `nothing to update`. |
| `calendar_delete_event` | destructive (idempotent) | Cancels (deletes) an event permanently for every attendee by `calendarId`/`eventId`. |

## Drive

`harnesys.google-drive` 1.0.0 is lazy, binds `google` with scope `drive`, and declares `http.fetch`, `accounts.use` and `source`. It has no tool pack; it contributes the `google-drive` source kind (**Google Drive folder**, `connection: "google"`, `supportsRootMount: true`, `rootTitle: "My Drive"`). On the Drive add-on page → **Knowledge sources**, pick the bound account when several are bound, browse folders from **My Drive**, and use **Attach current folder** or **Attach entire drive** (available because root mount is supported); an optional source name can be entered. Attached sources appear under **Mounted sources** with **Refresh** and **Detach** actions; refresh reports a state (`ready`, `info`, `failed`) and any conflict count. If no Google account is bound, the picker is blocked with a "Bind an account first" warning.

The source backend implements `list` (children of a folder, excluding trashed items, up to 1000 per page, supports shared drives via `supportsAllDrives`/`includeItemsFromAllDrives`), `stat`, `download` (ranged reads, default 4 MB chunks), `export` (Google-native exports), `upload` (multipart create or update), `mkdir` and `remove` (delete). Google-native files are mirrored by exporting: Docs → DOCX, Sheets → XLSX, Slides → PDF, Drawings → PDF. Other `application/vnd.google-apps.*` entries without an export target (for example Forms, Apps Script, Sites) are omitted from the listing. Local edits write back through upload; new files upload into the selected folder. Drive API errors map 401 → `account_failed` (`invalid_credentials`), 403 quota/rate-limit → retryable `rate_limited`, other 403 → `permission_denied`, 404 → `not_found`, otherwise `invalid_response`. Source pipeline details are owned by [Knowledge sources](/knowledge/sources/).

## Docs

`harnesys.google-docs` 1.0.0 is lazy, binds `google` with scope `documents`, declares `http.fetch` and `accounts.use`, and contributes the `docs` pack:

- `docs_read_document` (`documentId`, optional `accountId`) reads a document as plain text: paragraphs in order, table cells joined with tabs; returns title, revisionId and text.
- `docs_append_text` (`documentId`, `text`, optional `accountId`) appends the text as a new paragraph at the end of the document (a `batchUpdate` `insertText` request before the final newline). There is no formatting, replacement or delete tool.

## Sheets

`harnesys.google-sheets` 1.0.0 is lazy, binds `google` with scope `spreadsheets`, declares `http.fetch` and `accounts.use`, and contributes the `sheets` pack:

- `sheets_list_tabs` (`spreadsheetId`) lists tabs with sheetId, title, index, rowCount and columnCount; use the tab title to build A1 ranges.
- `sheets_read_range` (`spreadsheetId`, `range`) reads an A1 range with `UNFORMATTED_VALUE` and `FORMATTED_STRING` date rendering, returning rows of values.
- `sheets_write_range` (`spreadsheetId`, `range`, `rows`) overwrites an A1 range with `USER_ENTERED` parsing (formulas starting with `=` are parsed as formulas). `rows` must be a non-empty array of arrays of strings, capped at 1000 rows.
- `sheets_append_rows` (`spreadsheetId`, `range`, `rows`) appends rows after the last row of a table (`INSERT_ROWS`, `USER_ENTERED`), with the same non-empty/1000-row validation.

## YouTube

`harnesys.google-youtube` 1.0.0 is lazy, declares `http.fetch`, `accounts.use` and `files.read`, and binds `google` with scopes `youtube`, `youtube-upload`, `youtube-manage`, `yt-analytics`. Because it requests `youtube`, the bound Google account lives in the `youtube` partition. It contributes the `youtube` pack:

| Tool | Effect | Behavior and limits |
| --- | --- | --- |
| `youtube_list_channels` | read | Lists the account's channels with title, subscriber/view/video counts and uploads playlist id; `not_found` when the account has no channel |
| `youtube_list_videos` | read | Recent uploads newest first; `limit` default 10, max 50 |
| `youtube_video_details` | read | Full metadata for one video (title, description, tags, duration, privacy, counts) |
| `youtube_update_video` | write | Updates `title`, `description`, `tags`, `categoryId`, `privacyStatus`; at least one field required |
| `youtube_upload_video` | write | Resumable upload from a workspace file; requires `path`, `title`; optional `description`, `tags`, `categoryId` (default `22`), `privacyStatus` (default `private`), `accountId`. The file must be `video/*`, non-empty, at most 1,000,000,000 bytes; uploads in 4 MB chunks. Manifest help notes roughly 1600 of the 10,000 daily YouTube quota units. |
| `youtube_set_thumbnail` | write | `videoId`, `path`; JPEG or PNG only, max 2 MB |
| `youtube_list_playlists` | read | Lists channel playlists; limit default 25, max 50 |
| `youtube_add_to_playlist` | write | `playlistId`, `videoId` |
| `youtube_list_comments` | read | Viewer comment threads newest first; `videoId`, limit default 20, max 50 |
| `youtube_reply_to_comment` | write | `commentId`, `text`; posts as the channel |
| `youtube_analytics_report` | read | Channel analytics query; metrics and dimensions are comma-separated API names |

YouTube writes run against the authorized channel; upload and thumbnail tools read files from the organization workspace using `files.read`. No add-on config fields, triggers or views are declared beyond the standard page.

## Search Console

`harnesys.google-search-console` 1.0.0 is lazy, binds `google` with scope `webmasters`, declares `http.fetch` and `accounts.use`, and contributes the `search-console` pack. Its exposed tool names replace the dash with an underscore, so agents see `search_console_list_sites` and `search_console_search_analytics`:

- `search_console_list_sites` — lists verified properties accessible to the bound account with their permission levels.
- `search_console_search_analytics` — requires `siteUrl`, `startDate`, `endDate`; optional comma-separated `dimensions` and `maxResults` (default 25, max 100). Returns rows with `keys`, `clicks`, `impressions`, `ctr`, and average `position`.

## OAuth setup

All seven add-ons share one Google OAuth client and account setup in **Settings → Integrations → Apps**:

1. In Google Cloud Console create or select a project, enable the APIs needed by the add-ons you plan to use (Gmail API, Google Calendar API, Google Drive API, Google Docs API, Google Sheets API, YouTube Data API v3, YouTube Analytics API, Search Console API), and configure the OAuth consent screen with the requested scopes.
2. Create an OAuth client of type **Web application** and add the host's **Redirect URI** (`<baseUrl>/api/apps/oauth/callback`, where `baseUrl` is `harnesys.publicUrl` or the local default `http://127.0.0.1:<port>`). The client ID and client secret go into the **Google OAuth client** application record (the optional Project ID field is shown for operators and not used by the OAuth flow). The Apps provider help lists the same steps and links to `https://console.cloud.google.com/apis/credentials`.
3. Connect a **Google account** in Apps: pick the OAuth client, choose scopes (defaults `openid`, `email`, `profile`; add `gmail-readonly`, `gmail-send`, `gmail-modify`, `calendar`, `drive`, `documents`, `spreadsheets`, `youtube`, `youtube-upload`, `youtube-manage`, `yt-analytics`, `webmasters` as needed), and complete the Google consent flow in the opened window. The host requests offline access with consent, exchanges the code with PKCE, fetches the user profile and stores the access and refresh tokens. If the `youtube` scope is granted the account is stored in the `youtube` partition; reconnect the account later to add scopes (already granted scopes stay locked in the dialog).
4. On each Google add-on page → **Connections**, bind the account (or **Connect new Google account…**). A Gmail poller or a Google Drive source requires a bound account and reports `account_failed` / account status when the grant is missing or revoked.

Scope failures are actionable: `403` responses from Google usually surface as `permission_denied` without changing account status, while rejected credentials (`401`) report `invalid_credentials` so the Apps page marks the account `expired` and the UI suggests reconnecting. Refresh tokens allow the host to resolve fresh access tokens per request; revoking an account from Apps calls Google's revoke endpoint with the refresh token and then deletes the stored secrets. Add-on data quotas and migrations: Gmail has migrations and 64 MB quota; the other Google add-ons have no add-on data quota or migrations. Tool runtime defaults apply (60-second handler timeout, 600-second maximum); the YouTube upload is a single handler and may be bounded by the tool timeout configuration.
