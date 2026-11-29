# Event Engine — Release Plan (v2, namespace model)

Goal: a first-class event engine on the platform. Events are globally namespaced strings `namespace:domain:event` on the central host bus: `platform:*` events live in the core catalog, add-ons extend the catalog with events they declare in their manifests (namespace = full addonId). Subscriptions are ONE generic platform entity (event patterns + payload filters + thread/notify target) running on the existing trigger machinery. Adds `threads_wake`/`threads_inbox` tools (landed), a fire journal, an `inbox` notification channel plus telegram/webhook/email channels, and a notifications settings surface. Source of the request: `inner-docs/WSO_IMPR.md` cards A7/b3606fe7 plus the user's escalation and the namespace-model decision (v2 rewrite).

Status: v2 model locked by user decisions:
- Event name = `неймспейс:домен:название`: `platform:issues:changed`, `harnesys.scheduler:schedules:missed`.
- Add-on namespace = full addonId (no separate namespace entity).
- Existing bus events are fully renamed to the new scheme in this one release.
- A manifest `event` declaration is the ONLY way an add-on's events enter the system; undeclared emits are dropped with a warn. Users/agents can only subscribe to catalog-listed events.
- Subscription kinds for core events are platform-owned (no showcase add-on); `harnesys.events` is deleted; per-domain kind presets are deleted.
- Platform add-ons are the same as third-party: no add-on references another add-on's namespace; disabling/removing any add-on degrades only its own events/kinds/channels (R16).

Landed on `feat/event-engine` (v1 dot-name model, kept for history): WP0 seams `ecea6988`, WP1 spine `95f332be`, WP3 add-ons `304daa5c`, WP4 wake tools `4bcfdd29`. WP-N1..N3 below are redo passes over that code. WP4 is final (no redo).

## Verified ground truth

- The thread inbox already exists: `thread_message_queue` (`apps/server/src/app/infra/org-sqlite/schema/thread-message-queue.ts:15-47`), FIFO drainer with busy/pending_ask handling and dead-run guard (`apps/server/src/app/infra/runtime/org-runtime-queue.ts:101-180`), drained on run completion, enqueue, and startup sweep (`infra/runtime/org-runtime.ts:128-130,191-192,271,293-297`). Queue-only producer pattern: `createBackgroundReportFn` (`infra/runtime/org-runtime-run-control.ts:269-282`). Store dedup: history-wide `clientEventId` SELECT in `enqueueSingle` (`infra/org-sqlite/thread-message-queue.store.ts:73-118`), returns `duplicate: true`. Landed (WP4): `threads_wake`/`threads_inbox` tools, `OrgThreadsPort.wake/queue`, `LocalExecutorPort.listThreadQueue` → `listQueuedThreadMessages` (`thread-message-queue.store.ts:167`).
- The bus: `EventBusPort` (`domain/events/event-bus.port.ts`), envelope `{name, version, orgId, occurredAt, payload}`; `InProcessEventBus` (`infra/events/host-event-bus.adapter.ts`) validates against the closed `HOST_EVENT_CATALOG` (`domain/events/host-event-catalog.ts`), consults `DynamicEventCatalogPort` (landed WP1), delivers synchronously, pattern matching = exact or trailing `.*`; per-subscriber try/catch isolation landed (WP1, D3).
- Catalog today (dot names, to be renamed): `thread.created, run.started/finished/failed/parked/cleared, app.*, account.*, addon.state_changed, config.changed, permissions.changed, dashboards.changed` + WP1 additions `issue.changed/deleted/execution_settled, approval.requested/decided/cancelled, source.changed`. `run.*` bridged from `ThreadEventsPort` (`infra/events/thread-run-events-bridge.ts`); issue/approval/source bridges landed in WP1 (`infra/events/issue-events-bridge.ts`, `approval-events-bridge.ts`, `infra/source/source-watch-bus-bridge.ts`), wired in `EventsModule` (`infra/events/events.module.ts`, exports `DynamicEventCatalogPort`).
- Approvals/issues domain events: `IssueEventsPort` carries `{type:'issue', issue, change?, comment?}` (change discriminator landed WP1), `issue-deleted`, `issue-execution-settled`; `ApprovalEventsPort` carries `{type, approval: ApprovalRecord}`. `IssueRecord` has no revision/seq; `updatedAt` is the only change marker.
- Add-on event publishing: `ctx.events.emit` (SDK `packages/sdk/src/addon-context.ts`, host `infra/addons/services/events/events-service.ts` with `${addonId}.` namespace gate and 64 KiB cap) → bus. WP1 landed `EventFamilyModule` (`infra/addons/families/event/event.family.ts`, registered in `infra/addons/families/families.module.ts`) feeding `InMemoryDynamicEventCatalog`.
- Trigger kinds are add-on manifest contributions (family `trigger`). **Kind resolution is addon-coupled**: `manage-instance.use-case.ts:66-71` requires `orgAddons.find(orgId, addonId)` enabled + `requirePackage(catalog, addonId, version)` + `triggerDescriptorOf(pkg.manifest, triggerId)`; lifecycle `trigger.start/stop` RPC into add-on code (`manage-instance.use-case.ts:184-222`); `emitChanged` frames kind `${addonId}.${triggerId}`. Catalog contributor `AddonTriggerCatalogContributor` (`infra/addons/families/trigger/trigger.family.ts:44-130`) keyed by `OwnerKey {orgId, addonId}`, `items()` requires `catalog.find(entry.owner.addonId)` and `orgAddons.find` for connection state. `register(owner, d)` (`:191-198`) is the engine hook point.
- Trigger pipeline: `FireTriggerUseCase` (`application/addons/triggers/fire-trigger.use-case.ts:72-113`): disabled → dedup (`recordFire`, `addon_trigger_fires` PK `(instance_id, run_key)`, `INSERT OR IGNORE`, TTL 7 days) → no_target → workspace → pre-script → limits → dispatch; busy → queue with `clientEventId: trigger-fire:<instanceId>:<runKey>`. Fire outcome union includes `'notified'` (WP0). Target union `TriggerTargetUnionSchema` landed (WP0): `{kind:'thread',...} | {kind:'notify', channel, recipient}` with `kind` defaulting to `'thread'` via preprocess.
- Add-ons: 17+ in `add-ons/` (WP3 added `harnesys.events` — TO BE DELETED — and `harnesys.notify-webhook`), auto-discovered from the directory via `BuiltinAddonSourceAdapter.scanPackages()`. Manifest contributions validated by `validateManifest` (duplicate contribution ids = error, `packages/sdk/src/manifest/validate.ts:105-113`). Channel contributions landed (WP3): telegram (`harnesys.telegram-bot` 1.4.0, `notificationChannels.telegram`), email (`harnesys.google-gmail` 1.3.0, `src/send.ts` shared), webhook (`harnesys.notify-webhook` 1.0.0). Scheduler 1.5.0: event contribution `missed` + trigger contribution `missed-subscription` (TO BE DELETED in WP-N3) + miss-path emit in `src/tick.ts`.
- Source watching: FS watcher with snapshot-diff and 200 ms debounce (`infra/files-watcher/`), events on `SourceWatchEventsPort` `{kind, fileKind?, changedPath?}`; watchers only run while an SSE consumer holds the org (`SourceWatchGatePort.acquire` refcount, `api/rest/events-watch.controller.ts:64-65`). No mtime.
- WebUI: trigger dialog renders descriptor `configFields` via `FieldsRenderer` with `optionsFrom`; settings category `notifications` exists; inbox page `o/:orgId/inbox` with pending/history tabs; SSE topics via events-watch hub; `INTEGRATION_UI_REGISTRY` empty.
- Foreign parallel workstream (memory/semantic agent) is active in the tree: memory/semantic/`org-semantic*`/`const.ts`/`delete-thread.use-case.ts`/webui memory files are NOT ours — never stage, never fix their errors.

## Decisions

### D1 — Event identity: `namespace:domain:event` (user model)

Event names are three-segment strings: `namespace:domain:event`, grammar `^[a-z][a-z0-9.-]*:[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$` (namespace segment may contain dots because it is an addonId). `platform` is a reserved namespace, publishable only by the host. Add-on events carry their addonId as namespace: `harnesys.scheduler:schedules:missed`. Bus pattern matching is glob full-match over the whole name (`platform:issues:*`, `harnesys.scheduler:*`, exact strings). The whole existing host catalog is renamed in this release (map 1:1, domains plural kebab: `platform:threads:created`, `platform:runs:finished`, `platform:apps:installed`, `platform:accounts:connected`, `platform:addons:state-changed`, `platform:config:changed`, `platform:permissions:changed`, `platform:dashboards:changed`, `platform:issues:changed|deleted|execution-settled`, `platform:approvals:requested|decided|cancelled`, `platform:sources:changed`).

### D2 — Declaration is the only door into the catalog (user rule)

An add-on's events enter the system exclusively via manifest `event` contributions: `{id, family: 'event', descriptor: {domain, name, title?, description?, dedup?}}` → full name `${addonId}:${domain}:${name}`. The catalog lists exactly: static platform events + declared events of installed add-ons, each with `available: boolean` (org-enabled state) — a disabled add-on's events stay listed but marked unavailable (misconfiguration never masquerades as emptiness). Undeclared emits are dropped by the bus with a warn (closed by default). A subscription pattern must glob-match at least one catalog entry at creation time — otherwise a 422-style error with the nearest catalog names; unavailable entries count as matches (a subscription can be created while its add-on is disabled). The `events.emit` host gate changes from `${addonId}.` prefix to `${addonId}:` prefix and additionally rejects `platform:`-prefixed names from add-ons.

### D3 — Bus subscriber isolation (landed)

`InProcessEventBus.publish` wraps each handler in try/catch with a warn. A throwing subscriber never breaks the publisher.

### D4 — Issue change discriminator on the domain event (landed)

`IssueDomainEvent` `{type:'issue'}` carries optional `change?: IssueChangeKind` and `comment?: {id, text, authorAgentId?}`; emit sites set them; the bridge maps to `platform:issues:changed` payload `{change, issue snapshot, comment, updatedAt}`.

### D5 — Trigger target discriminated union (landed types)

`{kind:'thread', threadId, agentId, modeId?, workspace?, scripts?} | {kind:'notify', channel, recipient: Record<string,string>}`; absent `kind` = thread (back-compat). Notify targets reject scripts. Notify fires deliver via `NotificationDispatchPort` → outcome `'notified'`.

### D6 — Channels: `inbox` core; telegram/webhook/email add-on contributions (landed)

Manifest `notification` family (`{kind, title, configFields, connection?}`); duplicate channel kinds fail registration. Delivery to add-on channels = host→addon RPC `notification.deliver` (`notificationChannels` handler map, 10 s timeout, `supervisor.ensureRunning`). Connection state surfaces in the channel catalog.

### D7 — Fire journal = `addon_trigger_fires` + outcome/reason/run_id (columns landed)

`completeFire` updates the row after the outcome is known; `listFires` reads; 7-day TTL prune = journal horizon. Exceptions: no `completeFire` for suppressed reasons `disabled` (no row) and `dedup` (an earlier attempt owns the row).

### D8 — `threads_wake` (landed, final)

Queue-only producer, origin `'agent'`, `dedupKey` → history-wide `clientEventId` dedup = permanent idempotency (at most one enqueue per key per thread, ever). Result: `delivered | queued(active_run|pending_ask) | coalesced`. Group threads rejected. A thread parked in `wait` delivers after the wait resolves.

### D9 — Source watch gate is pattern-driven

No descriptor flag. The engine acquires `SourceWatchGatePort` for the org while any enabled subscription has an active pattern matching `platform:sources:*`, and releases when none. Watchers then run headless.

### D10 — Subscriptions are generic: patterns + filters, no kind presets

The platform subscription kind `subscription` (bare name, platform-owned) has config: `events` (text, required, comma-separated glob patterns), `filters` (optional JSON textarea `{"dot.path": value | [values] | {"glob": pattern}}` — equality, membership, glob; invalid JSON at fire time = warn + no match, config-time regex catches most). Per-domain presets (run/issue/approval/source/schedule-missed/custom kinds) and the `harnesys.events` add-on are deleted. Add-on kinds with a `source` block remain a third-party extension path (SDK schema landed; zero system presets) — the engine resolves descriptor patterns the same way as instance patterns.

### D11 — Dedup identity is declared on the event, not the subscription

Event declarations (static catalog entries and manifest descriptors) carry `dedup: {fields?: string[] (dot-paths into payload), byOccurrence?: boolean}`. Engine runKey = `${name}` + (byOccurrence or no hints → `:${occurredAt}`; else `:${field values}`). Static entries: runs `['runId']`; threads `['threadId']`; issues changed `['issueId','change','issue.updatedAt']`, deleted `['issueId']`, execution-settled `['issueId','runId']`; approvals `['approvalId','status']`; sources byOccurrence `['sourceId','changedPath','fileKind']`; config/permissions/dashboards byOccurrence; apps/accounts per payload id; `harnesys.scheduler:schedules:missed` `['instanceId','scheduledFor']`.

### D12 — Non-goals (unchanged)

No event→wakeKey bridge; no event log/outbox/replay (in-process bus; durability = queue + fires journal + TTL dedup); no events-watch 16-port bridge migration; no `assertDailyBudget` on queue-drain; no channels beyond inbox/telegram/webhook/email; no payload-field descriptors for UI filter autocomplete (freeform filters v1); no digest/aggregation beyond limits.

### D13 — Platform subscription kind: sentinel owner, no fake add-on

One platform-owned trigger kind, `PLATFORM_TRIGGER_OWNER = 'platform'` (domain constant, one owner): instances store `addon_id = 'platform'`; `manage-instance` skips `orgAddons.find`/`requirePackage` and resolves the descriptor from a domain constant (kind `subscription`, configFields per D10, default limits `{perDay: 200, throttleSec: 1}`); lifecycle `trigger.start/stop` RPC is skipped (nothing to call); contributor entries with owner `'platform'` skip `catalog.find` and connection checks and render a BARE kind name (`subscription`) — addon kinds keep the `${addonId}.${kind}` prefix; bare vs dotted is the reserved rule. `automation_create` takes `addonId` optional (absent = platform kind). Automation-event frames for platform instances use kind `platform.subscription`.

## Work packages

### WP-N1 — Seams redo: naming, event descriptors, catalog port, platform kind types

Zone: `packages/sdk/src/**`, `packages/contracts/src/**`, `apps/server/src/app/domain/**`. No behavior beyond pure helpers; everything compiles.

1. SDK `families/event.ts`: `EventDescriptorSchema = z.object({ domain: z.string().regex(/^[a-z][a-z0-9-]*$/), name: z.string().regex(/^[a-z][a-z0-9-]*$/), title: L10nSchema.optional(), description: L10nSchema.optional(), dedup: z.object({ fields: z.array(z.string()).default([]), byOccurrence: z.boolean().optional() }).optional() })`.
2. Domain `events/event-name.ts` (new, pure): `EVENT_NAME_PATTERN` regex, `matchesEventPattern(pattern, name): boolean` (glob full-match; the ONE owner used by bus, engine, and creation validation), `namespaceOf(name)`, `PLATFORM_NAMESPACE = 'platform'`, `addonEventName(addonId, domain, name)`.
3. Domain `events/host-event-catalog.ts`: rename every entry per D1 map; each entry gains optional `dedup` per D11. Payload schemas unchanged.
4. Domain `events/event-catalog.port.ts` (new): `EventCatalogEntry {name, title?, description?, source: 'platform' | {addonId: string, available: boolean}, dedup?}`, `abstract class EventCatalogPort { abstract list(orgId: string): EventCatalogEntry[]; abstract accepts(orgId: string, name: string): boolean }` — one owner for the menu and the publish gate. Rework the landed `DynamicEventCatalogPort` into this (or keep both with the adapter implementing both — implementer's choice, reported).
5. Domain `addons/platform-trigger.ts` (new): `PLATFORM_TRIGGER_OWNER`, `PlatformSubscriptionDescriptor` (kind `subscription`, configFields `events`/`filters` per D10, limits `{perDay: 200, throttleSec: 1}`), `PlatformSubscriptionConfig` interface.
6. Contracts: `automations.ts` `AutomationItem` stays (targetKind/channel landed); new `events-catalog.ts`: `EventCatalogEntrySchema`, `EventCatalogListResponse`. Remove nothing.
7. `globalTriggerKind` (where the landed helper lives): platform owner → bare kind; else prefixed (edit `infra/addons/families/trigger/trigger.family.ts:36-38` helper export location if it lives in domain — keep one owner).

Gates: typecheck, lint, `bun test`, boot on port 47011 + temp home.

### WP-N2 — Spine redo: glob bus, renamed bridges, honest dynamic catalog

Zone: `apps/server/src/app/infra/events/**`, `apps/server/src/app/infra/source/source-watch-bus-bridge.ts`, `apps/server/src/app/infra/addons/families/event/**`, `apps/server/src/app/infra/addons/services/events/events-service.ts` (gate prefix). Emit-site edits in `application/issues/**` are DONE (WP1) — do not touch.

1. `host-event-bus.adapter.ts`: pattern matching → `matchesEventPattern` (replace exact/trailing-`.*`); definition resolution = static catalog OR `EventCatalogPort.accepts(orgId, name)` (declared + org-enabled addon); dynamic payload check stays permissive `z.record`.
2. `EventCatalogAdapter` (rework of `dynamic-event-catalog.adapter.ts`): `list(orgId)` = static entries (source `platform`) + event contributions of all packages installed for the org (package store scan — find the port `BuiltinAddonSourceAdapter`/package catalog uses) with `available = orgAddons.find(orgId, addonId)?.enabled === true`; `accepts(orgId, name)` = declared && available; `EventFamilyModule.register` no longer feeds acceptance (activation ≠ listing) — rework or remove its catalog wiring; `EventsModule` provides the port.
3. `events-service.ts`: namespace gate `${addonId}:` + reject `platform:` prefix from add-ons.
4. Bridges publish renamed events: ThreadRunEventsBridge (`platform:runs:*`), issue bridge (`platform:issues:changed|deleted|execution-settled`), approval bridge (`platform:approvals:*`), source bridge (`platform:sources:changed`).
5. R17 sweep: grep consumers of every old dot-name (tests, hub topics, hook-family patterns, webui) — update in-zone; out-of-zone findings reported to the orchestrator. Update landed specs (bus, bridges) to new names/grammar; no spec deletion.
6. Specs: glob matching (exact/prefix-star/mid-star/non-match); declaration-only acceptance (undeclared dropped, declared+disabled rejected at publish but listed as unavailable); renamed bridge mapping table.

Gates: typecheck, lint, `bun test`, boot on port 47011 + temp home.

### WP-N3 — Add-ons redo: delete showcase, scheduler ownership

Zone: `add-ons/**`. No server code.

1. DELETE `add-ons/harnesys.events/` entirely (manifest, src, dist; root `package.json` typecheck entry removal is the orchestrator's — report it).
2. `add-ons/harnesys.scheduler/`: event contribution → `{id: 'missed', family: 'event', descriptor: {domain: 'schedules', name: 'missed', title: 'Missed schedule', dedup: {fields: ['instanceId','scheduledFor']}}}`; DELETE the `missed-subscription` trigger contribution and the noop pair in `src/index.ts`; `src/tick.ts` emits `'harnesys.scheduler:schedules:missed'` (payload unchanged); keep R10 `'notified'` handling; version bump → 1.6.0; update `tick.spec.ts` name.
3. Channels stay as landed (telegram 1.4.0, gmail 1.3.0, notify-webhook 1.0.0) — verify no old event-name references; bump only if files change.
4. Rebuild dists; `validateManifest` + `scanPackages()` verification.

Gates: per-package typecheck, `bunx biome check add-ons`, `bun test add-ons`, scan/validate evidence.

### WP-N4 — Subscription engine (platform kind + addon source-kinds)

Zone: `apps/server/src/app/application/addons/triggers/manage-instance.use-case.ts` (platform branch), `apps/server/src/app/infra/addons/families/trigger/**` (engine + contributor platform entries), `apps/server/src/app/infra/addons/wiring/addons-wiring.module.ts`, `apps/server/src/app/domain/**` (types landed in WP-N1). `FireTriggerUseCase` NOT edited (consumed as-is).

1. `EventTriggerEngine` (`infra/addons/families/trigger/event-trigger.engine.ts`, `@Injectable()`, `ModuleInitHook`): per-org index `Map<pattern, SubscriptionEntry[]>`; `rescan(orgId)` lists instances: platform instances → patterns = comma-split `config.events` (validated); addon instances → descriptor `source` block (pattern/patternField, third-party path). Group by pattern; diff-subscribe the bus; `platform:sources:*`-matching patterns acquire `SourceWatchGatePort` (D9). Triggered by `AutomationEventsPort` frames + boot scan (`HostFsLayoutPort`, issue-reconciler precedent). Creation-time pattern validation (D2): every pattern must match ≥1 `EventCatalogPort.list(orgId)` entry — enforced in `manage-instance` create/update (422 with nearest names).
2. `onEvent(orgId, envelope)` (never throws): entries under matching patterns → applyFilters (`config.filters` JSON: equality/membership/glob per D10) → runKey per D11 (event declaration dedup, fallback occurrence) → `title = envelope.name`, `text = JSON.stringify(payload)` clipped 4000, `fields = flattenPayload` (≤12, depth ≤2, values clipped 200), `payload` passthrough → `FireTriggerUseCase.execute(...)` in `void` + `.catch(warn)`.
3. `manage-instance.use-case.ts` platform branch per D13: owner sentinel skips orgAddons/requirePackage/lifecycle RPC; descriptor = `PlatformSubscriptionDescriptor`; `emitChanged` kind `platform.subscription`; instance rows store `addon_id: 'platform'`. `stop()`/`start()` guards for platform owner.
4. Contributor: platform entries registered at boot (owner `{orgId, addonId: 'platform'}`), bare kind name, no connection checks.
5. Specs (pure, fakes): glob rescan diff-subscribe; filters (equality/membership/glob/invalid JSON skip); runKey identity vs occurrence vs no-hints; watch-gate acquire/release by pattern; platform lifecycle skip; creation validation (dead pattern 422, unavailable entry passes).

Gates: typecheck, lint, `bun test`, boot (DI chain long — mandatory) on port 47012 + temp home.

### WP-N5 — Surfaces: fire journal REST/tool, events REST/tool, automation_create platform path

Zone: `apps/server/src/app/infra/org-sqlite/addon-trigger-instance.store.ts` + repository adapter, `apps/server/src/app/application/addons/triggers/fire-trigger.use-case.ts` (completeFire call sites), `apps/server/src/app/api/rest/**` (fires + events endpoints), `packages/harnesys/src/packs/automations/**`.

1. Fire journal per D7 (store `completeFire`/`listFires`, use-case call sites with the disabled/dedup exceptions, REST `GET /orgs/:orgId/addons/:addonId/triggers/:instanceId/fires?limit=≤100 default 20` — platform instances addressed via `addons/platform/triggers/...` or a dedicated `/orgs/:orgId/subscriptions/:instanceId/fires` alias, implementer picks the controller convention and reports).
2. REST `GET /orgs/:orgId/events` → `EventCatalogListResponse` (from `EventCatalogPort`).
3. Tools: `automation_events` (list catalog: name/title/source/available — the subscription menu for agents); `automation_create` `addonId` optional (absent → platform `subscription`); `automation_fires` (journal, 7-day window in prose); descriptions updated to namespace/glob/filter semantics; pack meta entries.
4. `AutomationAdminPort` adapter: platform instances surface with bare kind `subscription`.
5. Specs: completeFire persistence; listFires ordering; tool mapping; platform create without addonId.

Gates: typecheck, lint, `bun test`, boot on port 47013 + temp home.

### WP-N6 — Notifications core (server)

Unchanged from v1: store + events adapter + `NotificationsInfraModule`; `NotificationDispatchAdapter` (inbox → append+emit → `'notified'`; add-on channels → registry + connection check + `notification.deliver` RPC → `'notified'|'failed'`); `fire-target.ts` union parse + notify branch (rewire `manage-instance.use-case.ts:271-304` and `triggers-service.ts:146-148` reads to `TriggerTargetUnionSchema`); `assertTarget` notify validation (channel catalog + `validateConfigFields` extraction + scripts rejection); `NotificationsController` REST (list/read/channels); events-watch bridge `notifications` topic; `api.module.ts` wiring; `AddonCallPort.notificationDeliver`; `automation-admin.adapter.ts` targetKind/channel defaults; `automation_create` notify input (channel/recipient mutually exclusive with threadId). Specs per v1 (back-compat, 422s, dispatch paths, journal records 'notified').

Zone: as v1 WP6 (domain/notifications, infra/notifications, application/notifications, fire-target/manage-instance shared-file order: WP-N4 lands first), families/notification, calls, events-watch bridge, rest controller, api.module, packs/automations tools. Gates incl. boot on port 47014 + temp home.

### WP-N7 — WebUI

1. Subscription dialog (Settings → Notifications → Subscriptions + automations surfaces): event picker from `GET /api/orgs/:orgId/events` (multi-select with search; unavailable entries shown with a badge + deep-link to the add-on), freeform filter rows (path/value, value list, glob), target = thread picker | notify channel + recipient fields (channel descriptor configFields via `FieldsRenderer`), save → `POST {addonBase}/triggers` with `{triggerId: 'subscription', config: {events, filters}, target}` (platform base path per WP-N5 route decision); `shared/api/notifications.ts` + events client.
2. Inbox 'Notifications' tab + bell count + SSE invalidation (v1 WP7.2).
3. 'Recent fires' block in the automation dialog (v1 WP7.3).
4. Automations rows: notify items render channel badge (v1 WP7.4).
5. `optionsFrom` issues/sources resolvers (v1 WP7.5) — for filter value autocomplete where trivial.

Zone: `apps/webui/src/**` only. English-only. No manual memoization.

### WP-N8 — Prose contracts + release

1. `skills/automations/SKILL.md` + `references/config-fields.md`: subscription recipe (`automation_events` → `automation_create` without addonId with patterns/filters → target; fires serialize through the thread queue; 7-day journal; invalid filters JSON behavior; unavailable add-on events).
2. `skills/harnesys-system/**` + `references/runtime.md` + `references/packs.md`: namespace event model (`platform:домен:событие`, addonId namespace), declaration rule, `threads_wake`/`threads_inbox` semantics, `automation_fires`, `automation_events`.
3. `skills/workspace-ops/SKILL.md`: subscriptions next to schedules; wake-a-colleague recipe.
4. `skills/addon-creator/references/contributions.md` + `docs/external-addons/contributions.md`: `event` family (domain/name/dedup), `notification` family, trigger `source` block (third-party path), `'notified'` outcome, notify-target rules, unsigned notify-webhook v1.
5. `bun run release <minor>`; release notes below.

## Regression ledger

| # | Regression | Fix |
|---|---|---|
| R1 | Throwing bus subscriber breaks a publisher | Per-subscriber try/catch (landed) |
| R2 | Issue-event consumers break on new fields | Additive only (landed) |
| R3 | Stored targetJson/REST bodies without `kind` fail | preprocess default `'thread'` (landed) |
| R4 | Notify branch changes thread fire path | Byte-identical thread path (WP-N6) |
| R5 | `addon_trigger_fires` ALTER breaks org DBs | Idempotent PRAGMA-guarded ALTER (landed); legacy rows NULL outcome |
| R6 | Engine leak/stale index after instance CRUD | AutomationEventsPort rescan + boot sweep (WP-N4) |
| R7 | Source watchers dead without SSE | Pattern-driven gate `platform:sources:*` (D9, WP-N4) |
| R8 | Duplicate channel kinds | Registry rejects at activation (WP-N6) |
| R9 | Channel add-on down/unconnected at fire | ensureRunning + connection check → `'failed'` + actionable warn (WP-N6) |
| R10 | `'notified'` breaks outcome switches | Landed parity (webhook 202, scheduler, gmail); telegram-account landed |
| R11 | Notify fires without runId break post-scripts | Scripts rejected on notify (D5) |
| R12 | Terminal auto-disable races final fire | DELETED with presets — no terminal block in v2; fire-then-disable semantics do not exist (no preset kinds) |
| R13 | Shared files across WPs | Order WP-N1 → N2/N3 → N4 → N5 → N6 → N7 → N8; each re-gates and boots |
| R14 | threads_wake bypasses daily budget | Pre-existing queue-drain semantics; documented |
| R15 | Group/no-agent thread wake | Actionable errors (landed) |
| R16 | Add-on removal/disable affects core/other add-ons | Declaration-only catalog with availability; engine skips unresolved patterns; channel registry miss → `'failed'` + warn; bus drops with warn; subscriber isolation |
| R17 | Old dot-name consumers break after rename | WP-N2 grep sweep, in-zone fixes, out-of-zone reported |
| R18 | Platform sentinel breaks addon-coupled paths | manage-instance skips orgAddons/package/lifecycle RPC; contributor skips catalog.find/connection; bare-name rule (WP-N4) |
| R19 | Dead subscriptions (pattern matches nothing) | Creation-time catalog validation with nearest-name 422 (D2, WP-N4) |

Known limitations shipped knowingly: in-process bus, no replay; journal 7 days; `FireWindowTracker` in-memory; filters JSON invalid = matches nothing (logged); notify-webhook unsigned; wait-parked threads deliver after wait resolves; scheduler missed events only while the add-on re-plans; subscription throttle is per instance — two changes of the same issue inside one second share the platform window (the second fire is `suppressed: limits`); `spawn_aborted` (user-initiated stop) is a cancellation, not a failure — background spawn failures publish `platform:runs:failed`, aborts do not.

## Test budget

Bus glob + isolation + declaration acceptance; catalog listing (declared-only, availability); renamed bridge mapping; engine (rescan, filters, runKey, watch gate, platform lifecycle skip); manage-instance platform branch + dead-pattern 422; target union back-compat + notify validation; notify dispatch (inbox/add-on/journal); fire journal persistence; scheduler emission (new name); tools (automation_events/automation_create platform/automation_fires); notifications store + REST; webui resolver mapping. Landed and kept: threads_wake/threads_inbox specs. No deletions expected; v1 specs updated for names (reported).

## Live verification prompts (dev stand)

A — event-driven wakeup (runs): "Call automation_events. Then automation_create WITHOUT addonId: kind 'subscription', label 'watch-failures', config {events: 'platform:runs:failed'}, thread target = THIS thread. Start a run on another thread and make it fail. End your turn. When woken, report the fire text."
Pass: new run here contains the platform:runs:failed fire text with runId; `automation_fires` shows outcome `fired` (or `queued`) with reason null. Fail: no wake; journal empty (no row for the instance); a second identical failure fires again with no journal row (dedup refusals never journal by design).

B — issue lifecycle: "issue_create, then automation_create without addonId: kind 'subscription', config {events: 'platform:issues:*', filters: '{\"issue.id\": \"<id>\"}'}, thread target = THIS thread. Move the issue, add a comment, close it, then delete it. End your turn. When woken, report each change."
Pass: separate wakes for status (new statusKey in text), comment (comment text), closed, deleted; filters held the scope to that issue. Fail: one coalesced run; fires for other issues.

C — threads_wake (landed, unchanged from v1): "List threads, wake an idle one; wake a busy one twice with dedupKey 'ping-1'; threads_inbox on it."
Pass: `delivered`+runId on idle; `queued active_run` on busy; second identical call `coalesced`; exactly one undelivered item. Fail: delivered while active; duplicate items; group thread accepted.

D — user notification (UI): Settings → Notifications → Subscriptions → New: events `platform:issues:*` (board-wide, no filters), channel `inbox`. Save. Move any issue. Check Inbox.
Pass: subscription row; Notifications tab gains an entry; bell increments; SSE refresh without reload. Fail: empty inbox with active subscription and no error; bell static.

E — webhook channel: "automation_create without addonId: kind 'subscription', config {events: 'platform:issues:*'}, channel 'webhook', recipient {url: '<request-bin>'}. Move an issue."
Pass: one POST with title/text/fields/event/instanceId; `automation_fires` outcome `notified`. Fail: `failed` with no warn; body missing event name.

F — scheduler missed + isolation: "Create a scheduler.cron automation (cron every minute, miss_policy 'skip') on a test thread, plus a subscription {events: 'harnesys.scheduler:schedules:missed'} targeting another thread. Disable the harnesys.scheduler add-on for the org for 2+ minutes, re-enable."
Pass: while disabled — no fires, no errors (R16); after re-enable — the subscriber wakes with the schedule label and `miss_stale`; journal records the fire. Fail: silent advance; engine subscription missing after restart.

## Release notes summary

- Events are namespaced platform-wide: `platform:domain:event` core events on the host bus (runs, threads, issues with change kinds and comments, approvals, sources, apps, accounts, config, permissions, dashboards, addons; background spawn failures publish `platform:runs:failed`, user-initiated aborts do not); add-ons declare their own events (`harnesys.scheduler:schedules:missed`) — declaration is the only door into the subscribable catalog; bus isolates subscriber errors; glob patterns.
- Subscriptions: one platform kind `subscription` (glob patterns + payload filters + thread or notify target) on the trigger machinery — N per thread, limits, dedup from event declarations, fire journal with outcome/reason/runId (7-day window). No showcase add-on, no kind presets.
- Notification targets: channels `inbox` (core), `telegram`, `email`, `webhook`; outcome `notified`; scripts rejected on notify targets.
- Agent tools: `automation_events` (catalog), `automation_create` without addonId (subscription), `automation_fires` (journal), `threads_wake`/`threads_inbox` (queue semantics, dedupKey idempotency).
- WebUI: subscription editor with event picker; Notifications tab in the inbox; recent-fires block.
- Known limitations: no replay, 7-day journal, in-memory rate windows, unsigned notify-webhook, wait-parked delivery delay.
