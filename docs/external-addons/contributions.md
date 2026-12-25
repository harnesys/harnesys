# Contributions

Every capability is a **contribution**: a static declaration in
`addon.json.contributions` plus, for most families, a handler in `defineAddon`. The
family registry is the source of truth for the descriptor shapes
(`packages/sdk/src/families/registry.ts`). Descriptors are validated with the same Zod
schemas the host uses, so an invalid descriptor fails install (`descriptor_schema`).

A contribution is `{ id, family, v?, optional?, descriptor }`. The `id` matches
`^[a-z][a-z0-9-]*$` and is unique within the manifest.

| Family | `defineAddon` key | Host call | Permission |
|---|---|---|---|
| `tool-pack` | `tools` | `tools.call` | — |
| `route` | `routes` | `route.handle` | `routes.public` for public routes |
| `trigger` | `triggers` | `trigger.start` / `trigger.stop` + `ctx.triggers.fire/get/create/update` | `trigger` |
| `event` | — (emit via `ctx.events.emit`) | catalog admission only (no RPC) | `events.emit.own` (baseline) |
| `job` | `jobs` | `job.run` | — |
| `worker` | `workers` | `worker.start` / `worker.stop` | `worker` |
| `hook` | `hooks` | `hook.deliver` | `events.subscribe` / `accounts.use` |
| `notification` | `notificationChannels` | `notification.deliver` | — |
| `transport` | `transport` | `transport.send/edit/typing` | `bridge.inbound` |
| `source-kind` | `sources` | `source.list/stat` (+ optional ops) | `source` |
| `content` | — (package files) | host registers skills/prompts | — |
| `config` | `notifications['config.changed']` | notification | baseline `config.read` |
| `view` | — (data via routes) | host renders sections | — |
| `viewer` | — (editor document via a route) | open a file from the sources tree | — |
| `mcp` | — | registered, listed as a capability | — |
| `lsp` | — | registered, listed as a capability | — |

`mcp` and `lsp` descriptors are accepted and shown in the capability list, but the host
has no consumer that acts on them yet. Do not build behavior on them.

## tool-pack

```json
{
  "id": "pack", "family": "tool-pack",
  "descriptor": {
    "name": "bookmarks",
    "title": "Bookmarks",
    "description": "Save and list bookmarks",
    "skills": ["usage"],
    "tools": [{
      "name": "add",
      "description": "Save a bookmark",
      "inputSchema": {
        "type": "object",
        "properties": { "url": { "type": "string" } },
        "required": ["url"]
      },
      "effect": "write",
      "idempotent": false
    }]
  }
}
```

- The pack is the unit an agent is assigned; the LLM sees each tool as
  `<pack>_<tool>` with non-word characters replaced by `_`.
- `effect`: `read` | `write` | `destructive` (drives host approval policy);
  `idempotent` allows safe retries (`timeoutSec` default 60 cap 600, `maxResultKb`
  default 256).
- Tool calls made from an agent session carry the caller in `ctx.meta` (`agentId`,
  `threadId`); calls started outside a session (routes, jobs) do not. Per-agent
  scoping inside the pack is the add-on's own data + check, keyed by `ctx.meta.agentId`.
- `inputSchema`/`outputSchema` is a JSON Schema subset validated by the host before and
  after the call (`invalid_params` / `invalid_response`): `type`, `properties`,
  `required`, `items`, `enum`, `const`, `additionalProperties`, numeric/length/pattern/
  item bounds, `uniqueItems`, bounded `oneOf`/`anyOf`, `description`, `default`, local
  `$defs`/`$ref`. Depth ≤ 8, size ≤ 64 KiB, no external `$ref`.
- `connection` — when set, tools need a bound account (otherwise `account_failed`).
- `specFields` — per-assignment settings (same `FieldSpec` as `config`).
- `skills` — ids of this add-on's `content` skill contributions; the pack embeds them.

## route

```json
{ "id": "items", "family": "route",
  "descriptor": { "id": "items", "method": "GET", "path": "/items", "role": "member" } }
```

```ts
const items: RouteHandler = async (call, ctx) => {
  const rows = await listBookmarks(ctx, { limit: 20 });
  return { status: 200, body: { rows } };
};
```

- Methods: `GET POST PUT PATCH DELETE`. `path` starts with `/` and may use `:param`
  segments; the handler parses params from `call.request.path` itself.
- Org routes mount at `/api/orgs/:orgId/addons/:addonId/r/<path>`; `role` is `member`
  (default) or `admin`.
- `exposure: 'public'` mounts at `/api/addons/public/:orgId/:addonId/r/<path>` without
  org auth and requires the `routes.public` permission; `public + role: 'admin'` is not
  allowed.
- Return `{ status, headers?, body? }`; `bodyLimitKb` limits request size and
  `requestSchema` validates the body.

## trigger

```json
{ "id": "cron", "family": "trigger",
  "descriptor": {
    "kind": "scheduler.cron",
    "title": "Cron schedule",
    "description": "Run an agent on a schedule",
    "configFields": [
      { "key": "cron", "label": "Cron", "type": "text", "required": true }
    ]
  } }
```

```ts
const cron: TriggerPair = {
  start: async (params, ctx) => {
    // params.instanceId, params.kind, params.label, params.config,
    // params.target, params.instructions
  },
  stop: async (params, ctx) => { /* params.reason: paused | removed */ },
};
```

- Global kind is `<addonId>.<descriptor.kind>`. `configFields` is a `FieldSpec[]`; the
  host renders them in the trigger settings dialog.
- `trigger.start` is replayed on every process restart; be idempotent. It carries the
  instance `config`, the host-owned `target` and the operator-facing `instructions`. The
  host appends `instructions` to every fired run, so an add-on normally does not repeat
  them as `text`. `trigger.stop` carries the reason (pause vs removal).
- `target` is validated by the host: `{ threadId, agentId, modeId?, workspace?, scripts? }`.
  `scripts` (pre/post shell commands with an optional gate) can be set by the add-on through
  `ctx.triggers.create/update`; read it back with `ctx.triggers.get`. See
  `docs/external-addons/trigger-scripts.md`.
  `workspace` is a `WorkspaceRef` (`inherit` | `thread` | `folder{path}` |
  `source{sourceId, subpath?}` | `worktree{sourceId, worktreeId, subpath?}`). The host
  applies it to the target thread's workspace binding, so the trigger's folder is the
  thread's working directory: every fired run (`pwd` included) and every manual message in
  that thread run there. The host re-applies it before each fire, so an edited binding does
  not drift away; a binding that can no longer be resolved is logged and the fire keeps the
  current binding. `folder` must be an absolute path that exists on the host and lies
  outside the org data roots, otherwise the instance is rejected. Folder workspaces are
  host-bound: the host that applies the binding stamps its id, so a fleet trigger runs on
  that host. Only chat threads accept `workspace`; issue threads keep the workspace derived
  from the issue and group threads run without a shared environment, so the host rejects
  `workspace` for them. Operators edit thread, mode and workspace in the trigger settings
  dialog, which writes the same binding.
- A thread accepts any number of trigger instances; there is no 1:1 limit. All instances bound
  to the same thread must agree on the workspace (same `workspace` value or all unset), and
  the core rejects a divergent bind with 422 naming the conflicting instance. A fire that
  arrives while the thread is busy is enqueued to the thread queue and delivered later: the
  fire outcome is `queued`, and the instance's post script still runs after the queued run
  settles.
- Fire with `ctx.triggers.fire({ instanceId, runKey, text?, title?, fields?, payload? })`,
  deduplicated by `(instanceId, runKey)`. `text` is the event body, `title` the card
  heading, `fields` are labelled chips. `limits` (`perDay`, `throttleSec`, `maxBurst`) are
  enforced by the host.
- `target.scripts` adds pre/post shell commands with an optional gate. The add-on owns them
  like the rest of the target: pass them to `ctx.triggers.create/update`, read them with
  `ctx.triggers.get`. An update that omits `scripts` keeps the stored ones. The pre script
  runs before the fire limits and may suppress the run (`exit 2`, a failed gate, a failed
  command under `onError: skip-run`); the post script runs after the run reaches a terminal
  status. Operators and agents configure them the same way; the dialog offers Test and recent
  runs. `standard.scripts` relabels or disables the dialog block. Semantics:
  `docs/external-addons/trigger-scripts.md`.
- Trigger instances of every declared kind are manageable by agents through the core
  `automations` pack: it lists kinds with their `configFields`, validates config against them,
  and writes label/config/instructions/target/scripts. An add-on does not need trigger CRUD
  tools or a trigger-specific tool pack; instance operations go through actions. The `automations` system
  skill covers config, gate and action semantics.
- `descriptor.actions` declares instance operations the add-on owns: `{ id, title,
  description?, inputSchema? }`. Implement `action({ instanceId, kind, action, input }, ctx)` in
  the trigger pair; the host calls `trigger.action` and agents invoke it through
  `automation_action`. The pack validates `input` against `inputSchema` before the call. Use
  actions for status, test, delivery listings, secret rotation and any other runtime operation
  instead of shipping trigger tools.
- `source` binds the kind to the host event bus for event-driven kinds (see the `event`
  family below): exactly one of `pattern` (fixed comma-separated glob patterns over event
  names) or `patternField` (the config field that carries them). The host engine subscribes
  the kind and fires instances itself: `title` is the event name, `text` the payload JSON
  (≤4000 chars), `fields` up to 12 flattened payload values, and the run key is derived from
  the event's `dedup` declaration. Your own events must be declared first, or the host drops
  the emit; for a plain host-event subscription an agent needs no add-on kind at all — the
  core `subscription` kind (the `automations` pack) covers it, so use `source` only for
  add-on-owned kinds that need their own config or actions.
- A trigger instance target is a union: a thread target (`{ threadId, agentId, modeId?,
  workspace?, scripts? }`) or a notification target (`{ kind: 'notify', channel, recipient }`).
  `channel` must be a registered `notification` channel (the `inbox` channel is always present;
  others require their add-on's `notification` contribution) and `recipient` is validated
  against that channel's `configFields` — a wrong channel or shape is rejected with 422. A
  notify target runs no agent and journals the outcome `notified`; **scripts are rejected** on
  a notify target (422), because there is no run to gate.

## event

An `event` contribution declares a name your add-on emits on the host event bus, so agents and
`source`-bound triggers can subscribe to it. Names are `namespace:domain:event`; your events
live in your add-on's namespace.

```json
{
  "id": "missed", "family": "event",
  "descriptor": {
    "domain": "schedules",
    "name": "missed",
    "title": "Missed schedule",
    "description": "A schedule's planned instant passed without a fire",
    "dedup": { "fields": ["instanceId", "scheduledFor"] }
  }
}
```

```ts
// Emit from a job, worker, trigger or hook handler once the miss is detected:
await ctx.events.emit('acme.example:schedules:missed', {
  instanceId: 'sched_1',
  scheduledFor: '2026-11-29T09:00:00.000Z',
});
```

- The full, subscribable name is `${addonId}:${domain}:${name}` (e.g.
  `harnesys.scheduler:schedules:missed`). `domain` and `name` each match `^[a-z][a-z0-9-]*$`.
- `ctx.events.emit(name, payload)` requires the name to start with your own `<addonId>:` (the
  `platform:` namespace is reserved for the host) and the payload to be a JSON object ≤ 64 KiB
  (baseline `events.emit.own`; no separate permission is needed to emit your own events).
- **Declaration is the only door.** The host drops an emit whose name is not in the catalog
  (`dropped event outside the host event catalog`) — undeclared names never reach a subscriber,
  and the catalog the `automations` pack reads (`automation_logs` with `action: "events"`) is built from these
  declarations. While your add-on is disabled its events are listed with `source.available:
  false` and a subscription matching only them never fires until it is enabled again.
- `dedup.fields` are dot-paths into the payload that identify one logical event: a subscriber
  collapses repeats with equal values while its fire journal row lives (7 days). Omit `dedup`
  (or set `byOccurrence: true`) and every emission is its own fire.

## notification

A `notification` contribution registers a channel a trigger instance can target with
`{ kind: 'notify', channel, recipient }` — the host delivers the fire there instead of waking a
thread, and journals the outcome `notified` (no agent run, no scripts).

```json
{
  "id": "webhook", "family": "notification",
  "descriptor": {
    "kind": "webhook",
    "title": "Webhook",
    "description": "POST the notification to a URL",
    "configFields": [
      { "key": "url", "type": "url", "required": true, "label": "Target URL" }
    ]
  }
}
```

```ts
import { defineAddon } from '@harnesys/sdk';
import type { NotificationChannelHandler } from '@harnesys/sdk';

const webhook: NotificationChannelHandler = async (
  { channelKind, recipient, title, text, fields, event, instanceId },
  ctx,
) => {
  await ctx.http.fetch({
    url: recipient.url,
    method: 'POST',
    body: JSON.stringify({ title, text, fields, event, instanceId }),
  });
};

export const addon = defineAddon({ notificationChannels: { webhook } });
```

- The key in `defineAddon.notificationChannels` is the descriptor `kind`; declaring any channel
  handler adds `notification.deliver` to the handshake. The host calls it with
  `{ channelKind, recipient, title, text, fields: [{ label, value, href? }], event: { name,
  occurredAt }, instanceId }` and a 10 s deadline.
- `recipient` is validated against the channel's `configFields`, so model one field per address
  part (`url`, `chatId`, `to`). The core `inbox` channel needs none and is always available.
- Return normally → the fire journals `notified`; throw or exceed the deadline → `failed` with a
  server warning. There is no silent fallback to the inbox.
- `connection` gates delivery on a bound account (e.g. telegram on `telegram-bot`, email on
  `google`): while unconnected every fire fails with a fix note in the log.
- **Per-user delivery (`userDelivery`).** Add an optional `userDelivery: { configFields: FieldSpec[] }`
  to a `notification` descriptor to expose the channel in each user's Settings → Notifications.
  The descriptor's top-level `configFields` are trigger-target fields (`{ kind: 'notify', channel,
  recipient }`); `userDelivery.configFields` are the per-user destination fields for the same
  channel and the same `notification.deliver` handler. Allowed field types are `text`, `url`,
  `select`, `number`, and `boolean`; `secret`, `file`, `group`, and `optionsFrom` are rejected.
  `select` uses static `options`. Keep credentials in `connection`, never in user fields.
- **Reserved kinds.** `inbox` and `web-push` are owned by core and rejected in add-on descriptors;
  pick your own `channelKind` (e.g. `telegram`, `email`). Duplicate kinds across add-ons are also
  rejected.
- **User-channel delivery payload.** For a user channel, core normalizes the user's stored config
  against `userDelivery.configFields` (defaults applied, unknown keys rejected, every value a
  string) and calls the same `notification.deliver` handler with:
  - `channelKind` — descriptor `kind`
  - `recipient` — normalized `Record<string, string>` map (for example `{ chatId: "42" }` or
    `{ to: "user@example.com" }`)
  - `instanceId` — `notification.instanceId ?? notification.id` (always non-empty)
  - `title` — non-empty title with fallback, `text`, and `fields`
  - `event` — `{ name: 'notification.created:<kind>', occurredAt: notification.createdAt }`, where
    `<kind>` is the notification category (`assignment`, `mention`, `escalation`, `structure`,
    `agent`, `system`, `approval`)
  The handler protocol schema is unchanged; trigger-target calls keep their own recipient shape.
  `connection` still gates delivery, and user preferences gate which categories are delivered.
  Core push preferences default to `assignment`, `mention`, `escalation`, `agent`, and `approval`;
  `system` and `structure` (which include org-wide notices) are opt-in.
- Reference: `harnesys.notify-webhook` (1.1.0) is an **unsigned v1** — both trigger-target calls
  and per-user delivery declare a `url` field, and the same handler POSTs
  `{ title, text, fields, event, instanceId }` to that URL. The unique unguessable URL is the
  documented protection (HMAC signing is a planned follow-up, not shipped). It stores nothing (no
  tables, no migrations). It declares `userDelivery` with a `url` field, so it appears as a
  per-user channel in Settings → Notifications.

## job

```json
{ "id": "heartbeat", "family": "job",
  "descriptor": { "id": "heartbeat", "title": "Heartbeat",
                  "schedule": { "everySec": 60 }, "catchUp": "none", "defaultEnabled": true } }
```

```ts
const jobs = { heartbeat: async (params, ctx) => { /* ... */ } };
```

- `schedule` is `{ cron }` or `{ everySec }`; `timezone` is `org` (default) or `utc`;
  `catchUp` is `none` or `once`; `timeoutSec` default 900 cap 3600. Overlapping runs are
  skipped (single-flight). No permission is needed.

## worker

```json
{ "id": "poller", "family": "worker",
  "descriptor": { "id": "poller", "title": "Poller", "autostart": true, "restart": "on-failure" } }
```

```ts
const poller: WorkerPair = {
  start: async (_params, ctx) => { while (!ctx.signal.aborted) { /* pollOnce(ctx) */ } },
  stop: async (_params, ctx) => { await ctx.workers.release('poller'); },
};
```

- `autostart` starts the worker with the instance; `restart` is `on-failure` or `never`.
- `ctx.workers.lease/release` gives a durable lease so two hosts do not poll at once.
- Requires the `worker` permission.

## hook

```json
{ "id": "thread", "family": "hook",
  "descriptor": { "id": "thread", "on": { "event": "thread.created" } } }
```

- `on.event` is an org event pattern and needs the `events.subscribe` permission with a
  covering `{ patterns }` scope.
- `on.providerEvent: { connection, types? }` receives provider events for a bound
  account.
- Delivery is at-most-once with a per-add-on queue; call timeout ≤ 10 s. Use triggers or
  jobs when you need stronger guarantees.

## transport

```json
{ "id": "channel", "family": "transport",
  "descriptor": {
    "provider": "example",
    "title": "Example chat",
    "connection": "example",
    "capabilities": { "threads": true, "edit": true, "typing": true, "attachments": false },
    "limits": { "textMax": 4096 }
  } }
```

```ts
const transport: TransportHandlers = {
  send: async ({ message }, ctx) => { /* call the provider; return { messageId } */ },
  edit: async ({ messageId, message }, ctx) => { /* ... */ },
  typing: async ({ channel, on }, ctx) => { /* ... */ },
};
```

Inbound messages go through `ctx.bridge.inbound({ channel, from, text, payload? })`. All
three handlers are optional; derive the capabilities from what you implement.

## source-kind

```json
{ "id": "drive", "family": "source-kind",
  "descriptor": { "id": "drive", "title": "Example drive", "connection": "example" } }
```

```ts
const sources = {
  example: {
    list: async (params, ctx) => ({ entries: [] }),
    stat: async (params, ctx) => ({ entry: { id: params.fileId, name: 'x', kind: 'file' } }),
    download: async (params, ctx) => ({ data: '', eof: true }),
  },
};
```

`list` and `stat` are required; `download`, `upload`, `mkdir`, `remove`, `export` are optional and the host infers capabilities from what you implement. Bytes travel as base64 chunks. Requires the `source` permission.

The optional descriptor `mount` selects what attaching a source produces:

- `mount: 'cloud'` (default) — the source is a file mirror served by the add-on backend
  (`source.download`/`upload` drive the mirror and sync-back). Implement the handlers
  your surface needs; the host requires `download` whenever the kind is attached.
- `mount: 'git'` — the source is a core git repository, cloned and pushed by the host
  with the bound account's credentials (short-lived provider tokens via the git
  credential helper; no token ever reaches the add-on). Only `source.list` and
  `source.stat` are required. Entries the user can attach must carry `url`: an HTTPS
  clone URL (`{ id: 'owner/repo', name: 'owner/repo', kind: 'folder', url: 'https://…' }`).
  Repositories are leaves — `list` returns the attachable entries at the root and empty
  results for any other `folderId`. Works for any git host (GitHub, GitLab, Bitbucket, …);
  the host never hardcodes a vendor.

## content

```json
{ "id": "usage", "family": "content",
  "descriptor": { "id": "usage", "title": "Bookmark usage", "kind": "skill", "path": "content/usage" } }
```

- `kind` is `skill` or `prompt`; `path` is relative to the package root.
- For a `skill`, `path` is a directory containing `SKILL.md` (and optional `references/`).
  The host registers it as `addon-<addonId>-<skillId>` and copies `SKILL.md` plus its
  supporting files into the org skills directory. At most 32 supporting files, 256 KiB
  each, 1 MiB total.
- Reference a skill from a `tool-pack` with `skills: ["usage"]` — the contribution id.

## config

```json
{ "id": "settings", "family": "config",
  "descriptor": { "fields": [
    { "key": "default_tag", "label": "Default tag", "type": "text", "required": false, "default": "inbox" },
    { "key": "api_note", "label": "API note", "type": "secret", "required": false }
  ] } }
```

Field `type`: `text | secret | textarea | url | select | number | boolean | group`.
Read values at runtime with `ctx.config.get(keys?)`; **secret fields never appear there** —
read them with `ctx.secrets.get(key)`. A `group` field nests `fields`. Options may be
static (`options`) or resolved by the host (`optionsFrom`, e.g. an add-on route). React to
changes with `notifications['config.changed']`.

## view

```json
{ "id": "main", "family": "view",
  "descriptor": { "id": "main", "title": "Overview", "sections": [
    { "type": "status" },
    { "type": "config" },
    { "type": "table", "title": "Bookmarks", "source": { "route": "/items" },
      "columns": [{ "key": "title", "label": "Title", "format": "text" }] }
  ] } }
```

At most one `view` per add-on. Section types: `status`, `capabilities`, `permissions`,
`config`, `connections`, `automations`, `jobs`, `table`, `form`, `actions`, `markdown`,
`frame`. `table.source`, `form.submit`, `actions.route` and `frame.route` reference your
own routes. When no `view` is declared the card renders the default set
(`status`, `capabilities`, `permissions`, `connections`, `config`, `automations`, `jobs`).

## viewer

```json
{ "id": "editor", "family": "viewer",
  "descriptor": { "id": "editor", "title": "Example diagram", "extensions": [".example"],
                  "route": "/viewer", "mode": "edit", "create": true,
                  "createLabel": "New Example diagram", "icon": "assets/icon.svg" } }
```

Declares file extensions your add-on can open from the sources tree. `route` is a GET
route serving the HTML document; one extension has one owner (a second claim gets
`viewer_extension_conflict`). `create: true` adds a "create file" entry to the sources
tree menus: `createLabel` is its full label rendered verbatim (omit it and the host
falls back to `New <title>`), and the new file gets the first extension from
`extensions`. `icon` (a lucide name or an `assets/*.svg` path) is shown for those
extensions in the sources tree and in the create entries.

Next: [Build and package](build-and-package.md).
