---
title: "Webhook and scheduler add-ons"
order: 12
description: "Inbound HTTP webhook triggers, outbound notification webhook deliveries, and the cron scheduler add-on: endpoints, verification, dedupe, missed-run policy, limits and security."
---

## Inbound webhook

`harnesys.webhook` version 2.2.2 (**Webhook**) is a lazy, connectionless add-on that provides the `webhook.http` trigger (**Webhook — Wake the thread when a public HTTP endpoint is called**). It declares two permissions: `trigger` and the high-risk `routes.public`, has migrations and an 8 MB data quota, and contributes two public routes, five organization routes (two member, three admin), one view with two tables and no config fields.

Every enabled `webhook.http` trigger instance gets its own token: 24 lowercase hex characters (96 bits of randomness from 12 bytes), generated on instance start. Its public URL is:

```
<hostBaseUrl>/api/addons/public/<orgId>/harnesys.webhook/r/<token>
```

The settings page derives the endpoint URL from the request's `origin` header or `x-forwarded-proto`/`x-forwarded-host`/`host`. `POST` is the normal path (body limit 512 KiB). `GET` is rejected with `405 {"error":"method not allowed"}` unless the instance config has `allowGet: true`; the GET route exists with a declared body limit of 1 KiB, and a GET fire takes the task text from the `?text=` query parameter. Unknown or malformed tokens return `404 {"error":"webhook not found"}`.

### Trigger configuration

| Field | Required | Default | Behavior |
| --- | --- | --- | --- |
| `auth` | no | `none` | Verification mode: `none` (URL is the secret), `hmac` or `apiKey` |
| `signatureHeader` | no | `x-hub-signature-256` | Header carrying the HMAC signature when auth is `hmac`; an `algo=` prefix such as `sha256=` is stripped before comparison |
| `signatureAlgo` | no | `sha256` | `sha256`, `sha1`, or `sha512` |
| `signatureEncoding` | no | `hex` | `hex` or `base64` |
| `keyHeader` | no | `x-harnesys-key` | Header that must equal the instance secret when auth is `apiKey` |
| `payload.textPath` | no | — | Dot path into a JSON object body used as task text when the fast path has no text |
| `payload.textTemplate` | no | — | Template rendered with `{{text}}` and `{{payload}}` placeholders; wins over `textPath` |
| `payload.detail` | no | — | Fallback task text when no text is extracted |
| `payload.maxTextKb` | no | `8` | Truncates payload-derived task text, clamped 0.01–512 KB |
| `payload.samplePayload` | no | — | Body used by the **Send test** action; parsed as JSON when possible |
| `noise.dedupeWindowSec` | no | `0` | Identical payloads within this window replay the previous result instead of firing (0 disables; clamped 0–86400) |
| `noise.throttleSec` | no | `0` | Requests closer than this to the previous accepted request get HTTP 429 (0 disables; clamped 0–3600) |
| `noise.honorIdempotencyKey` | no | `true` | Honor an `Idempotency-Key` request header for 24 hours |
| `noise.allowGet` | no | `false` | Also fire on GET requests; task text comes from `?text=` |
| `response.respondMode` | no | `default` | `default` returns 202 `{ "status": "fired", "runId": … }`; `custom` returns `responseStatus` and `responseBody` when the fire succeeds |
| `response.responseStatus` | no | `200` | Custom success status, clamped 100–599 |
| `response.responseBody` | no | — | Custom success body as JSON; if it is not valid JSON it is sent as `{"text": "<raw>"}` |

The `payload`, `noise` and `response` fields are declared as grouped fields and rendered as collapsible/advanced settings groups.

Task text extraction order: first the "fast path" — a JSON object body with a string `text` field, a string body, or query `text`; if `textTemplate` is set it always renders the template with the fast text and pretty-printed payload; otherwise the fast text is used; then `textPath` from a JSON object body; then the whole payload serialized; however a non-empty template always wins and is truncated to `maxTextKb`. If the result is empty, `payload.detail` is used as fallback. The fire passes title = the instance label, fields `Method` and `Source` (`Webhook` or `Test call`), the extracted text and the parsed body as `payload`.

### Delivery flow and outcomes

The route handler resolves the webhook by token from the add-on store. Paused instances return 202 `{"status":"paused"}` and record a delivery with outcome `paused`. Before firing, housekeeping checks run in this order:

1. **Idempotency**: when enabled and the request has an `Idempotency-Key` header, a key seen within 24 hours replays the stored outcome as HTTP 200 `{"status":"<outcome>"}` and records a `deduped` delivery.
2. **Dedupe window**: when `dedupeWindowSec > 0`, the request basis is `rawBody` for non-GET requests or canonicalized query JSON for GET; an identical hash within the window replays the same way.
3. **Throttle**: when `throttleSec > 0`, a request within the window returns HTTP 429 `{"error":"throttled"}` and records a `throttled` delivery. The add-on performs the throttle check before updating the stored throttle timestamp only after a non-throttled request passes; the stored dedupe/throttle keys are written after the fire response is computed.

When auth is enabled, verification runs before dedupe/throttle and before firing: an instance with `auth != none` has a random 32-byte base64url secret generated on first start and stored in the add-on secret store under the instance key. HMAC computes the MAC over the exact raw request body (the hook route preserves `rawBody`); an invalid or missing signature returns **401** `{"error":"invalid_signature"}` (recorded outcome `rejected`); API key uses a constant-time compare on the configured header and returns **403** `{"error":"invalid_key"}`. If the secret has not been generated the verification returns 500 `webhook secret missing` (outcome `failed`).

After firing `ctx.triggers.fire` with a fresh `runKey` (UUID), the HTTP reply maps the host outcome:

| Fire outcome | HTTP status / body | Delivery outcome | Counts as fired / stored for replay |
| --- | --- | --- | --- |
| `fired` | 202 `{"status":"fired","runId":…}` or custom status/body | `fired` | yes |
| `queued` or `busy` | 202 `{"status":"queued-behind-active-run"}` | `queued` | yes |
| `suppressed` | 202 `{"status":"paused"}` | `suppressed` | no |
| `script-only` / `script-running` | 202 `{"status":"script-only"}` / `{"status":"script-running"}` | same | yes |
| `notified` | 202 `{"status":"notified"}` | `notified` | yes |
| `failed` | 500 `{"error":"webhook fire failed"}` | `failed` | no (last error `dispatch failed`) |

Every request that reaches delivery is recorded in the add-on's delivery log with instance ID, origin (`hook` or `test`), method, outcome, HTTP status, run ID, 160-character summary of the task text, error text and latency in milliseconds. The **Webhooks** table (`GET /instances`, member role) lists name, endpoint, auth label (`None`/`HMAC`/`API key`), status, last fired, fire count and last error. Row actions call admin-role routes: **Send test** (`POST /test/:token`; uses `samplePayload` and the `test` origin), **Rotate URL** (`POST /rotate-url/:token`; generates a new token and the old URL stops working immediately, with a confirmation), and **Rotate secret** (`POST /rotate-secret/:token`; generates a new 32-byte secret and shows it once in a toast, requiring senders to recompute signatures/keys). The **Recent deliveries** table (`GET /deliveries?limit=`; default 40, max 200) shows received time, webhook, outcome, method, summary and error.

### Triggers and limits

The manifest declares `limits: { throttleSec: 2, maxBurst: 20 }`, enforced by the host's per-instance fire window before dispatch (separate from the configurable per-instance `throttleSec` and `dedupeWindowSec`). Trigger actions exposed to agents through the automations pack (for the `webhook.http` kind) are `status` (URL, token, endpoint path, auth label, status, fires, last fired, last error), `deliveries` (recent deliveries for one instance; optional `limit` 1–200 default 40), `rotate_url`, `rotate_secret` (returns the new secret once) and `test` (optional `body` string or the instance's sample payload; does not require an external request). Actions are handled by the add-on's `trigger.action` handler and are subject to the standard trigger permissions.

## Notification webhook

`harnesys.notify-webhook` 1.1.0 (**Webhook notifications**) is a lazy, connectionless add-on with a single `http.fetch` permission (no host scope). It contributes one notification channel, kind `webhook`, title **Webhook**, with config field `url` (type `url`, required, label **Target URL**) and the same field for `userDelivery` (per-user notification settings). It has no triggers, routes, views, tools, jobs or config fields outside the notification descriptor.

When a fire notification targets the `webhook` channel, or a user notification delivery targets it, the add-on sends `POST` to the recipient URL with `Content-Type: application/json` and body:

```json
{
  "title": "…",
  "text": "…",
  "fields": [{ "label": "…", "value": "…", "href": "…" }],
  "event": { "name": "…", "occurredAt": "…" },
  "instanceId": "…"
}
```

The notification router passes `title`, `text`, `fields`, `event` and `instanceId` to the channel handler. A missing/empty `recipient.url` fails with `invalid_params` "recipient has no url". Any status outside 2xx fails with `unavailable` and detail `webhook endpoint responded <status>`; the error is marked `retryable: true` only for status `>= 500` (network errors are retryable by the host's delivery layer). For fire notifications the fire journal records the failed delivery; for queued per-user deliveries the retry policy retries while the failure is retryable. The channel never includes headers/secrets beyond what the recipient URL itself encodes; there is no signing or auth header support in this add-on.

## Scheduler add-on

`harnesys.scheduler` 1.6.0 (**Scheduler**) is resident and has no connection. It declares `trigger`, `lifecycle.resident`, `org.read`, `agents.read`, `threads.create`, `approvals.request`, has migrations with a 16 MB quota, and contributes the `scheduler.cron` trigger, the `trigger` `missed` event descriptor (domain `schedules`, title **Missed schedule**, dedup fields `instanceId` and `scheduledFor`), the `tick` job, the `schedules` GET route, and a view with status, capabilities, permissions, automations, jobs and a **Schedules** table.

`tick` is declared with `schedule: { everySec: 60 }`, `timeoutSec: 55`, `catchUp: "none"`, `defaultEnabled: true`; it runs every 60 seconds while the add-on is enabled. Each tick loads active schedules with a `nextRunAt`, plans due decisions, and for each due schedule fires `ctx.triggers.fire` with `runKey = schedule:<instanceId>:<scheduledFor ISO>` (the planned fire ID), title = schedule name, fields `Schedule` (cron) and `Scheduled for` (ISO), and the stored legacy `detail` string as its text (empty once migrated); the host appends the instance's `instructions` to the task (legacy `config.detail` is migrated into `instructions` when present, so subsequent fires carry it as Instructions). After a fire the schedule advances `nextRunAt` to the next cron occurrence (computed from now); a fire that fails marks the schedule `failed` with the reason and clears `nextRunAt`; suppressed or queued fires still advance. Fires are evaluated in the organization timezone from `org.settings()` (falling back to UTC with a warning if settings can't be read); cron validation is done with Croner and accepts 5- or 6-field expressions; an invalid cron on instance start fails with `invalid_params` naming the timezone. The `/schedules` route returns rows with instanceId, name, cron, status, nextRunAt, lastFiredAt, error and threadId.

### Missed runs

The planner uses a 3600-second catch-up window, a 120-second tick grace, and a batch of at most 50 firings per tick. `miss_policy` config (default `catch-up`) controls overdue schedules:

- `catch-up`: a schedule more than 3600 seconds overdue is treated as stale (`miss_stale`), emits the missed event and advances; if it is within the window it fires.
- `skip`: a schedule more than the grace window (120 seconds) overdue is stale, emits the missed event without opening an approval and advances; within grace it fires.
- `escalate`: behaves like skip for staleness and also calls `ctx.approvals.request` for a thread-target schedule, creating a `question` approval with interrupt ID `schedule-miss:<instanceId>:<scheduledFor or none>`, question `Schedule "<name>" missed (stale|offline)`, options `approve`/`deny`, source `schedule`, note reason, and a tool preview `schedule.miss` with the cron. A script-target schedule has no `agentId`/`threadId`, so no inbox item is created; the log records that. The approval request is a warning-only path: failure is logged.

The planner's `onlineOf` currently returns true, so `miss_offline` is not produced in this build; staleness is decided by age. The missed event is emitted through `ctx.events.emit('harnesys.scheduler:schedules:missed', { instanceId, label, cron, scheduledFor, action, missPolicy })`; event-emit failures are logged. The event descriptor's dedup config means event-subscription consumers key instances by `instanceId` + `scheduledFor`.

### Trigger, jobs and config

The `scheduler.cron` trigger (**Cron schedule**) has config fields `cron` (required text; default `0 9 * * *`) and `miss_policy` (`catch-up` default, `skip`, `escalate`). Targets behave like any add-on trigger: a thread target wakes the agent, a script target runs its main script without an agent (the manifest description notes script-only automations), and a notification/workflow target follows the common target rules. Actions: `status` (schedule row: name, cron, missPolicy, status, nextRunAt, lastFiredAt, error, target thread/agent IDs) and `check_cron` (validates `input.cron` in the organization timezone and returns `{ cron, timezone, valid, nextRunAt? | error }`). Fire limits are not declared on this trigger (no `perDay`/`throttleSec` manifest values). Schedule state is persisted in the add-on's `schedule_state` table; instances are stored in `instances`. The **Jobs** section shows `tick` with its 60-second schedule, toggle and run-now action via the generic jobs API. The **Schedules** table lists name, cron, status, next run, last fired and thread for active schedules from `/schedules`; the UI also provides the cron composer widget for the `cron` field.

## Triggers

All three packages in this page use the common trigger instance model described in [Add-ons overview](/integrations/addons/#jobs-triggers-events):

- Inbound webhook instances are created from the Webhook add-on page → **Automations → New trigger** (or the global Automations picker), configured with the fields above and a target: a thread target (existing or new dedicated thread, instructions, optional mode/workspace), a script target (workspace-required main script), a notification target (any trigger kind), or a workflow target. Enabling starts the trigger in the add-on process (`trigger.start`) and registers its token/route; pausing stops it (`trigger.stop`) but keeps the instance and its data; deleting removes it and its delivery history; **Fire once** archives after the first accepted fire. The add-on's view tables have row actions that call the admin routes directly, so users can send tests and rotate URL/secret from the table.
- Scheduler instances are created from the Scheduler page's **Automations** section or the global picker. A schedule with a target `agentId` but no `threadId` is resolved by the host into a new dedicated thread (`origin: automation`, history mode none, kind chat) titled with the schedule label; that thread is reused for subsequent fires. Editing a schedule patches config/target through the common `PATCH` API and the add-on updates its stored instance; archiving restores/pauses through lifecycle calls; `/schedule` `tick` sees only active schedules. The `/schedules` route and **Schedules** table are read-only (no row actions in the view descriptor).
- The notification webhook has no triggers of its own; it is selected as a channel in notification settings and fire-notification targets. See [Automations](/automation/) and [Notifications](/desk/notifications/) for the surrounding model.

## Security

- **Public endpoint exposure.** Inbound webhook routes are the only bundled add-on public routes (`exposure: "public"`), and they can only work while the add-on is enabled and holds the `routes.public` grant. The host enforces `routes.public` at request time, restricts every public route to `role: member`/no admin role (admin+public is rejected at registration), applies a per-org+addon token bucket of 20 requests/sec with burst 40, caps public bodies at 512 KiB, and validates any declared `requestSchema` before calling the add-on. Inbound webhook routes declare no request schema (raw bodies are intentional), so authentication is the webhook's own token + optional HMAC/API-key check.
- **Token and secret handling.** The URL token is 96-bit random hex; rotate URL immediately invalidates the old endpoint. The signing/API-key secret is 32 random bytes, generated on instance start when auth is not `none`, stored only in the add-on secret store under a per-instance key, and never returned by `status`; **Rotate secret** shows the new secret once. Config secrets and the webhook secret are stored in the host vault (see [Vault](/security/vault/)). Delivery logs and status expose only error text, not secrets.
- **Abuse controls.** Configurable dedupe window and throttle prevent duplicate/storm deliveries; `Idempotency-Key` replays the stored result for 24 hours; the host trigger fire window adds `throttleSec: 2` / `maxBurst: 20` for `webhook.http`. The fire deduplication by `runKey` only affects identical firing keys from the add-on (the webhook generates a fresh UUID per request unless dedupe/idempotency applies). Paused instances return 202 and do not fire.
- **Notification webhook egress.** `notify-webhook` has unrestricted `http.fetch` (needed for user-configured URLs) and posts plain JSON without authentication headers; treat the target URL as the capability. Failures are non-2xx-driven; 4xx errors are not retried (non-retryable) while 5xx and network errors are marked retryable. No delivery log is kept in the add-on; the host notification pipeline records per-user delivery state and fire journal records fire notification outcomes.
- **Scheduler approvals.** `scheduler` can open approval inbox questions (`approvals.request`) and create threads (`threads.create`) — both are declared, visible permissions. Approval requests only happen for `miss_policy: escalate` and stale/offline schedules with a thread target; the auto-approval options are `approve`/`deny` as a user-facing inbox item, not automatic cancellation of the schedule. The planner evaluates schedules for the whole organization; it reads org settings (`org.read`) and agent IDs (`agents.read`) as declared.
- **Host policy.** Host-level forbidden permissions/hosts and per-org grants apply to these add-ons like any other; revoking `routes.public` stops the public webhook endpoint (403 `routes.public is not granted` from the host route controller), and disabling/uninstalling the add-on stops the routes and workers.
