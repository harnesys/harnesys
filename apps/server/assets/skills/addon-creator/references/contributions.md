# Contributions

A contribution is a static entry in `addon.json.contributions`:

```json
{ "id": "pack", "family": "tool-pack", "v": 1, "optional": false, "descriptor": { } }
```

The `family` names the core extension point (authoritative list: `packages/sdk/src/families/registry.ts`). The host registers the descriptor as data; your handler code is only called when the contribution is used. Full, real descriptors live in `add-ons/*/addon.json` and are explained in `docs/add-ons/contributions.md`.

| Family | `defineAddon` key | Host call | Permission | Full example |
|---|---|---|---|---|
| `tool-pack` | `tools` (by tool name) | `tools.call` | — | `harnesys.webhook`, `harnesys.telegram-tools` |
| `trigger` | `triggers` (by descriptor `kind`) | `trigger.start/stop` + `ctx.triggers.fire` | `trigger` | `harnesys.webhook` (`webhook.http`) |
| `event` | — (data; emit via `ctx.events.emit`) | host lists it in the subscription catalog | `events.emit.own` (baseline) | `harnesys.scheduler` (`schedules:missed`) |
| `notification` | `notificationChannels` (by descriptor `kind`) | `notification.deliver` | — | `harnesys.notify-webhook`, `harnesys.telegram-bot` |
| `job` | `jobs` (by descriptor `id`) | `job.run` | — | `harnesys.scheduler` (`tick`) |
| `worker` | `workers` (by descriptor `id`) | `worker.start/stop` + `ctx.workers.*` | `worker` (for `ctx.workers.*`) | `harnesys.github` (`repo-poller`) |
| `route` | `routes` (by contribution `id`) | `route.handle` | `routes.public` for `exposure: public` | `harnesys.webhook` |
| `transport` | `transport` | `transport.send/edit/typing` + `ctx.bridge.inbound` | `bridge.inbound` | `harnesys.telegram-bot` |
| `hook` | `hooks` (by descriptor `id`) | `hook.deliver` | `events.subscribe` (events) / `accounts.use` (provider events) | `harnesys.github` |
| `content` | — (package files) | host registers org skills | — | — |
| `config` | — (`notifications['config.changed']`) | notification on change | `config.read` (baseline) | `harnesys.telegram-tools` |
| `view` | — (data via `route`) | renders sections | — | `harnesys.webhook` |
| `viewer` | — (editor doc via `route`) | open file from sources tree | — | `harnesys.drawio` |
| `dashboard` | — (data via `route`; optional `templates[]`) | dashboard catalog entry + widget templates | — | `harnesys.scheduler` |
| `source-kind` | `sources` (by descriptor `id`) | `source.*` | `source` | `harnesys.google-drive` |
| `mcp`, `lsp` | — | **stubs**: descriptors accepted, no consumer | — | — |

Rule: a contribution without a handler fails the handshake (`incompatible_handlers`); a handler without a contribution is dead code the host never calls. Key mismatches by family are listed below.

## tool-pack

```json
{ "id": "pack", "family": "tool-pack", "descriptor": {
  "name": "example", "title": "Example tools", "description": "Read Example data",
  "connection": "example",
  "tools": [{ "name": "get_user", "description": "Read a profile",
    "inputSchema": { "type": "object", "properties": { "login": { "type": "string" } }, "required": ["login"] },
    "effect": "read", "idempotent": true }] } }
```

- Global pack name `<addonId>.<name>`, agent-facing tool name `<pack>_<tool>` with unsafe chars replaced by `_` (the add-on id stays out of it). The tool namespace is flat and shared with the core packs, so a colliding pack name is rejected at activation.
- Host validates `inputSchema` before the call and `outputSchema` (if given) after; both are the JSON Schema subset validated by `validateInputSchema`. A schema mismatch or oversized result fails the call with `invalid_response`.
- `effect: read | write | destructive` drives host approval policy; the add-on cannot lower it. `idempotent` is metadata declaring retry safety (the host does not retry failed tool calls automatically). `timeoutSec` (default 60, cap 600), `maxResultKb` (default 256, serialized output cap in KiB).
- `connection` requires a binding; without it tool calls return `account_failed` / show `needsSetup`.
- `specFields` are per-assignment settings; `skills` reference `content` contribution ids in the same add-on.
- Key in `defineAddon.tools` is the **tool name**, not the pack name.

## trigger

```json
{ "id": "cron", "family": "trigger", "descriptor": {
  "kind": "scheduler.cron", "title": "Cron schedule", "description": "Run an agent on a cron schedule",
  "configFields": [{ "key": "cron", "label": "Cron", "type": "text", "required": true, "widget": { "kind": "cron" } }],
  "limits": { "perDay": 100, "throttleSec": 5, "maxBurst": 3 },
  "standard": { "instructions": { "label": "Message to the agent" } } } }
```

- Global kind `<addonId>.<kind>`; key in `defineAddon.triggers` is the **`kind`**.
- `configFields` are `FieldSpec[]`; the user creates instances. `connection` links a binding; `standard` relabels/disables the host's standard form blocks (`name`, `agent`, `target`, `mode`, `instructions`, `scripts`).
- `trigger.start` gets `config`, `instructions` (operator text the host appends to every fired run) and the host-owned `target` `{ threadId, agentId, modeId?, workspace? }`; `workspace` is applied to the target thread's workspace binding, so runs and manual messages in that thread execute there. Do not persist or rewrite them, read them.
- `target.scripts` is writable: pre/post shell commands with an optional gate, set through `ctx.triggers.create/update` and read through `ctx.triggers.get`. An update that omits `scripts` keeps the stored ones; non-empty scripts need `acknowledged: true`. The pre script runs before the fire limits and can suppress the fire; the post script runs on terminal status. Express preflight checks ("only when changes exist", "volume mounted") as scripts instead of add-on polling. See `docs/external-addons/trigger-scripts.md`.
- Agents manage every trigger instance through the core `automations` pack, driven by the descriptor's `configFields`. Do not add trigger tools to the pack; instance operations go through `descriptor.actions` and `trigger.action`.
- Several instances may target one thread; all instances on the same thread must agree on the workspace (or none) or the bind is rejected with 422. A fire on a busy thread is queued and delivered later (outcome `queued`). The trigger settings dialog edits thread, mode and workspace.
- Fire events with `ctx.triggers.fire({ instanceId, runKey, text?, title?, fields?, payload? })`; the host dedups by `(instanceId, runKey)` over 7 days and enforces `perDay`/`throttleSec`/`maxBurst`. `text` is the event body, `fields` are labelled chips.
- `trigger.start` runs at instance enable and again on every process start (replay): make it idempotent (upsert).
- `source` is the third-party path for an event-driven kind of your own: `{ pattern }` (fixed comma-separated globs over event names) or `{ patternField }` (a config field holds the patterns) — exactly one. The host engine subscribes the kind on the bus and fires instances like a `ctx.triggers.fire`: the dedup identity comes from the event's declaration (see `event`), the text is the payload JSON, the fields are flattened payload values. Your own events must be declared as `event` contributions; platform subscriptions need no add-on kind at all, so do not rebuild them.
- The stored target is a union: `{ threadId, agentId, ... }` or `{ kind: 'notify', channel, recipient }`. A notify fire runs no agent and journals outcome `notified`; `channel` must be a registered `notification` channel and `recipient` must satisfy its `configFields` (422 otherwise). Scripts on a notify target are rejected (422).

## event

```json
{ "id": "missed", "family": "event", "descriptor": {
  "domain": "schedules", "name": "missed", "title": "Missed schedule",
  "dedup": { "fields": ["instanceId", "scheduledFor"] } } }
```

- The subscribable name is `${addonId}:${domain}:${name}` (`harnesys.scheduler:schedules:missed`); `domain` and `name` match `^[a-z][a-z0-9-]*$`. Emit with `ctx.events.emit(name, payload)`: your own namespace only, payload a JSON object ≤ 64 KiB, the `platform:` prefix is reserved.
- Declaration is the only door into the catalog (`automation_logs` with `action: "events"` shows it): an emit of an undeclared name is dropped with a server warning, and while your add-on is disabled its events stay listed with `available: false` and no subscription fires on them.
- `dedup.fields` are payload dot-paths identifying one logical event: subscription fires collapse repeats with equal values (per instance, 7-day journal window); `byOccurrence: true` or no `dedup` means every emission is its own fire.

## notification

```json
{ "id": "webhook", "family": "notification", "descriptor": {
  "kind": "webhook", "title": "Webhook",
  "configFields": [{ "key": "url", "type": "url", "required": true, "label": "Target URL" }] } }
```

```ts
const channels = {
  webhook: async ({ recipient, title, text, fields, event, instanceId }, ctx) => {
    await ctx.http.fetch({ url: recipient.url, method: 'POST',
      body: JSON.stringify({ title, text, fields, event, instanceId }) });
  },
};
```

- Key in `defineAddon.notificationChannels` is the descriptor `kind`; the host then calls your `notification.deliver` handler with `{ channelKind, recipient, title, text, fields, event: { name, occurredAt }, instanceId }` (10 s). Return normally → the fire journals `notified`; throw → `failed` with a server warn. No fallback to the inbox.
- The channel appears in the automation target picker; `recipient` is validated against your `configFields`, so declare one field per address part (`url`, `chatId`, `to`).
- `connection` gates delivery on a bound account (e.g. telegram on `telegram-bot`, email on `google`): while unconnected every fire fails with a fix note in the log.
- Reference: `harnesys.notify-webhook` (1.1.0) — unsigned v1, the unique unguessable recipient URL is the documented protection (HMAC is a follow-up, not implemented); it stores nothing and declares `userDelivery` (`url`), so it also appears as a per-user channel using the same handler and payload.

## job

```json
{ "id": "heartbeat", "family": "job", "descriptor": {
  "id": "heartbeat", "title": "Heartbeat", "schedule": { "everySec": 60 },
  "timezone": "org", "catchUp": "once", "defaultEnabled": true, "timeoutSec": 300 } }
```

- `schedule` is `{ "cron": "*/5 * * * *" }` (croner) or `{ "everySec": 60 }`; `timezone: "org" | "utc"`; `catchUp: "once" | "none"`; `timeoutSec` default 900, cap 3600.
- The host owns the schedule (no permission, no timer in your code). Key in `defineAddon.jobs` is the descriptor `id`. Single-flight: overlapping runs are skipped.

## worker

```json
{ "id": "poller", "family": "worker", "descriptor": {
  "id": "poller", "title": "Updates poller", "autostart": true, "restart": "on-failure" } }
```

- `autostart` starts the worker on every instance start (after replay); `restart: "on-failure"` restarts 5s after `ctx.workers.report(id, 'failed')`.
- Use `ctx.workers.lease/release` so two nodes never poll the same stream; loop on `!ctx.signal.aborted`; `release` in `worker.stop`.
- Key in `defineAddon.workers` is the descriptor `id`.

## route

```json
{ "id": "items-create", "family": "route", "descriptor": {
  "id": "items-create", "method": "POST", "path": "/items", "role": "member",
  "exposure": "org", "bodyLimitKb": 64, "requestSchema": { "type": "object", "required": ["text"] } } }
```

- Org routes: `/api/orgs/:orgId/addons/:addonId/r/<path>` (`role: member | admin`). The **descriptor `path`** is what appears in the URL, not the contribution id.
- Public routes (`exposure: "public"`) require `routes.public` and are served at `/api/addons/public/:orgId/:addonId/r/<path>`; `public + role: admin` is rejected. Rate limit 20/s (burst 40).
- `:param` segments are parsed by your handler from the raw request. Handler returns `{ status, headers?, body? }`; a string body is sent as-is (used by viewers).
- Key in `defineAddon.routes` is the **contribution id**. The same routes back `view` tables/forms/actions and `optionsFrom.addonRoute`.

## transport

```json
{ "id": "channel", "family": "transport", "descriptor": {
  "provider": "example", "title": "Example chat", "connection": "example",
  "capabilities": { "threads": true, "edit": true, "typing": true, "attachments": true },
  "limits": { "textMax": 4096 } } }
```

- Implements `send` / `edit` / `typing` in `defineAddon.transport`; inbound messages go through `ctx.bridge.inbound`. The core bridge owns chat↔thread binding, echo policy, and streaming projection. Needs `bridge.inbound`. Full guide: `docs/add-ons/transport.md`.

## hook

```json
{ "id": "thread-created", "family": "hook", "descriptor": { "id": "thread-created", "on": { "event": "thread.created" } } }
```

- `on.event` subscribes to the org bus (`thread.created`, `run.finished`, `addon.*`); scope the grant `events.subscribe` with `{ "patterns": ["..."] }` covering the event.
- `on.providerEvent: { connection, types? }` receives provider webhook deliveries for bound accounts (needs `accounts.use`).
- Delivery is at-most-once (queue 256, drop-oldest, ≤10s). Build reliability on triggers/jobs, not hooks. Key in `defineAddon.hooks` is the descriptor `id`.

## config

```json
{ "id": "settings", "family": "config", "descriptor": { "fields": [
  { "key": "default_repo", "label": "Default repo", "type": "text", "required": true },
  { "key": "api_note", "label": "API note", "type": "secret", "help": "Stored in the host vault" } ] } }
```

- `type`: `text | secret | textarea | url | select | number | boolean | group`. Read with `ctx.config.get`; `secret` fields never appear there — use `ctx.secrets.get(key)`.
- Fields support `default`, `options`, `multi`, `visibleWhen`, `optionsFrom` (`addonRoute` | `connections` | `agents`), `pattern`, `widget`, `advanced`. Full `FieldSpec`: `docs/add-ons/ui.md#fieldspec`.
- React to edits in `defineAddon.notifications['config.changed']` and reload values there.

## view

```json
{ "id": "main", "family": "view", "descriptor": { "id": "main", "title": "Overview", "sections": [
  { "type": "status" }, { "type": "capabilities" }, { "type": "permissions" },
  { "type": "connections", "connections": ["example"] }, { "type": "config" },
  { "type": "automations", "triggers": ["example.kind"] }, { "type": "jobs" },
  { "type": "table", "title": "Rows", "source": { "route": "/items" },
    "columns": [{ "key": "name", "label": "Name", "format": "text" }] } ] } }
```

- At most one `view` per add-on. Closed set of 12 section types: `status`, `capabilities`, `permissions`, `config`, `connections`, `automations`, `jobs`, `table`, `form`, `actions`, `markdown`, `frame`. The frontend orders them.
- Without a `view`, the card uses the default set (`status`, `capabilities`, `permissions`, `connections`, `config`, `automations`, `jobs`).
- `table`/`form`/`actions` call the add-on's own routes. `frame` is an isolated iframe (no `allow-same-origin`) talking only over the `postMessage` bridge.
- A `notes.md` at the package root or in `assets/` is appended as a markdown section automatically; no contribution needed.

## viewer

```json
{ "id": "drawio", "family": "viewer", "descriptor": {
  "id": "drawio", "title": "Diagram", "extensions": [".drawio"], "route": "/viewer", "mode": "edit",
  "create": true, "createLabel": "New Draw.io", "icon": "assets/icon.svg" } }
```

- Claims dot-prefixed, lowercase file extensions and a GET `route` serving the editor HTML. One extension has one owner; a second claim fails the handshake (`viewer_extension_conflict`).
- `create: true` adds a "create file" entry to the sources tree menus. `createLabel` is its full label, rendered verbatim (`L10n`; without it the host falls back to `New <title>`); the created file gets the first entry of `extensions`.
- `icon` (lucide name or `assets/*.svg`) is rendered for the claimed extensions in the sources tree and in the create entries.
- The host exposes the table at `GET /api/orgs/:orgId/addon-viewers`. Reference: `harnesys.drawio`.

## dashboard

```json
{ "id": "schedules-dashboard", "family": "dashboard", "optional": true, "descriptor": {
  "id": "schedules", "label": "Scheduled runs", "description": "Next and last runs",
  "method": "GET", "path": "/schedules", "refreshTopics": ["automations-changed"],
  "responseSchema": { "type": "object", "properties": { "rows": { "type": "array" } } },
  "templates": [{ "id": "scheduled-runs", "title": "Scheduled runs", "description": "Table",
    "rect": { "x": 0, "y": 0, "w": 408, "h": 320 }, "doc": { "schemaVersion": 1, "title": "Scheduled runs", "sources": [{ "kind": "orgApi", "id": "schedules", "method": "GET", "path": "/orgs/:orgId/addons/<your.addon>/r/schedules" }], "items": [] } }] } }
```

- Exposes one of your GET routes as a dashboard widget source. `path` is relative to your add-on route prefix; the host publishes catalog id `<addonId>:<id>`, path `/orgs/:orgId/addons/<addonId>/r<path>` and invalidates with `refreshTopics`.
- `templates[]` are starter WidgetDocs using `:orgId` placeholders; the host validates them with the shared widget guard at enable time (`dashboard_invalid_template`), publishes ids `<addonId>:<templateId>`, and removes entries and templates when the add-on is disabled. `responseSchema`/`querySchema` use the SDK JSON Schema subset.
- Mark the contribution `"optional": true` so older hosts skip the unknown family instead of rejecting the package. Reference: `harnesys.scheduler`.

## source-kind

```json
{ "id": "example-drive", "family": "source-kind", "descriptor": {
  "id": "example-drive", "title": "Example folder", "connection": "example" } }
```

- Implements `source.list/stat/download` (required handlers) plus `upload/mkdir/remove/export` (optional; capabilities derive from which you declare). Key in `defineAddon.sources` is the descriptor `id`.
- Bytes move as base64 chunks (4 MiB per call). Needs `source`. Reference: `harnesys.google-drive`.

## mcp / lsp

Descriptors are accepted and registered; there is no consumer yet. Do not build integration behavior on them.
