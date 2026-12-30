---
title: "Audit, notifications, events API"
order: 15
description: "REST endpoints for health, audit logs, event catalog and watch stream, notifications and push, inbox, dashboards, and evaluation benches, suites, variants, and scorecards."
---

# Audit, notifications, events API

Paths are relative to the API base (`/api` by default). Unless marked **Public**, routes require a session (`Authorization: Bearer <token>`). Org-scoped routes use `/orgs/:orgId/...`; `OrgAccessGuard` checks membership in the path org and rejects a conflicting `X-Org-Id` header. Many routes combine `OrgAccessGuard` with `DeskReadGuard` (`desk.read`) or `DeskWriteGuard` (`desk.write`). Audit additionally requires `member.read`; notification and inbox use cases check `desk.read`. See [Authentication](/api/auth/) and [Errors](/api/errors/).

## Health

| Method | Path | Access | Response |
| --- | --- | --- | --- |
| GET | `/health` | **Public** | `{ status: "ok", storage: { storageMode: "sqlite" \| "postgres", groups: [{ id, title, status: "available" \| "unsupported", detail }] } }` |

Storage groups report availability and storage location for org registry/nodes, identity, machine settings, and org data. See [Updates](/install/updates/) and [Troubleshooting diagnostics](/troubleshooting/diagnostics/).

## Audit

| Method | Path | Access | Query | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/audit` | `member.read` (use case) | `limit` (1–200, default 50), `offset` (≥0, default 0), `from?`, `to?` (ISO datetimes), `action?`, `actorKind?`, `result?`, `actorId?`, `q?` | `{ items: OrgAuditRow[], total }` |

Each row has `id`, `at`, `actorKind`, `actorId`, optional `viaNodeId`, `action`, `resource`, and `result`. Audit records are append-only and written by privileged actions across the server (for example host deletion, member changes, add-on changes, workflow artifact reads). The UI view is in [Audit](/security/audit/).

## Events catalog and stream

| Method | Path | Access | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/events` | `OrgAccessGuard` | `{ items: EventCatalogEntry[] }`; entries have `name`, optional `title`/`description`, `source` (`"platform"` trigger owner string, or `{ addonId, available }`), optional `dedup: { fields?, byOccurrence? }`, and optional `payload` field map |
| GET | `/events/watch` | `OrgAccessGuard` + session; org from `X-Org-Id` | SSE stream (`text/event-stream`, `Cache-Control: no-cache, no-transform`, keep-alive `:\n\n`) |

The watch stream sends frames in the form below and sends keep-alive comments every 4 seconds:

```
id: <seq>
event: <topic>
data: <json>
```

Resume with `Last-Event-ID` header or `fromSeq` query (non-negative integer). The hub is org-scoped and actor-aware; actor-scoped frames are hidden when the caller's actor cannot be resolved. Topics cover desk/thread/issue/approval/plan/automation updates, notifications, workflows and workflow runs, feeds, source registry/changes, materialization, host jobs, fleet, git summary/file status, knowledge index state, skills, memory facts, releases, and terminals. Frames that cannot be delivered from the ring buffer produce a resynchronization frame. See the [Realtime API](/api/realtime/) and [Events reference](/reference/events/).

## Notifications and notification channels

`NotificationsController` and `NotificationChannelsController` use `OrgAccessGuard` + `DeskReadGuard`.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/notifications` | `OrgAccessGuard` + `DeskReadGuard` | Query `unread?` (`true`/`false`), `archived?` (`true`/`false`), `limit?` (1–500) | `{ items: NotificationRecord[], unread }`; record fields: `id`, `orgId`, `channel`, `title`, `text`, `fields[]` (`label`, `value`, `href?`), `readAt`, `createdAt`, `instanceId`, `recipientActorId`, `kind` (`system`/`assignment`/`mention`/`escalation`/`structure`/`agent`/`approval`/`workflow`/`feed`), `sourceKind`, `sourceId`, `deliveredAt`, `archivedAt` |
| POST | `/orgs/:orgId/notifications/:id/read` | same | — | `204` |
| GET | `/orgs/:orgId/notification-channels` | same | — | `{ items: NotificationChannel[] }` (`kind`, `title`, `description?`, icon/color, `configFields[]`, `connection: { required, connected, label? }`) |

### Notification settings and push

`NotificationSettingsController` uses `OrgAccessGuard`; use cases check `desk.read`.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/notifications/settings` | `OrgAccessGuard` | — | `{ channels: UserNotificationChannel[], push: { vapidPublicKey, devices: PushDevice[] } }`; channel fields: `kind`, `title`, `description?`, `icon?`, `color?`, `source` (`core`/`addon`), `addonId`, `configFields[]`, `connection`, `enabledKinds[]`, `config`, `hasPreference`; device fields: `id`, `endpoint`, `deviceLabel`, `createdAt`, `updatedAt` |
| PUT | `/orgs/:orgId/notifications/settings/channels/:kind` | `OrgAccessGuard` | `{ enabledKinds: NotificationKind[], config?: Record<string, string \| number \| boolean> }` | `UserNotificationChannel` |
| POST | `/orgs/:orgId/notifications/push/subscriptions` | `OrgAccessGuard` | `{ subscription: { endpoint, expirationTime, keys: { p256dh, auth } }, deviceLabel? }` | `RegisterPushSubscriptionResponse`: `{ device, rotateToken }` |
| DELETE | `/orgs/:orgId/notifications/push/subscriptions` | `OrgAccessGuard` | `{ endpoint }` | `204` |
| POST | `/orgs/:orgId/notifications/push/test` | `OrgAccessGuard` | `{ endpoint? }` | `200` `{ sent, failed }` |
| POST | `/orgs/:orgId/notifications/push/rotate` | **Public** (rotate token in body) | `{ token (≤256), subscription }` | `200` `{ rotateToken }`; used by the push service to rotate a subscription without a session; invalid tokens fail |

## Inbox

`InboxController` uses `OrgAccessGuard`; use cases check `desk.read`. Inbox items combine notifications and `memory_promotion` items.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/inbox` | Query `kind?` (notification kinds or `memory_promotion`), `status?` (`unread` default, `history`), `archived?` (`true`/`false`), `cursor?`, `limit?` (1–200, default 50) | `{ items: InboxItem[], unread, notificationUnread, nextCursor }`; item fields: `id`, `kind`, `title`, `text`, `fields[]`, `sourceKind`, `sourceId`, `actorId`, `readAt`, `deliveredAt`, `createdAt`, `archivedAt`, `readOnly` |
| POST | `/orgs/:orgId/inbox/notifications/:id/read` | — | `204` |
| POST | `/orgs/:orgId/inbox/read-all` | — | `{ updated }` |
| DELETE | `/orgs/:orgId/inbox/notifications/:id` | — | `204` |
| POST | `/orgs/:orgId/inbox/notifications/:id/archive` | — | `204` |
| POST | `/orgs/:orgId/inbox/notifications/:id/unarchive` | — | `204` |
| POST | `/orgs/:orgId/inbox/approvals/:id/archive` | — | `204` |
| POST | `/orgs/:orgId/inbox/approvals/:id/unarchive` | — | `204` |

See [Inbox](/desk/inbox/) and [Notifications](/desk/notifications/).

## Feeds

Feeds routes live under `/api/orgs/:orgId/feeds`, guarded by `OrgAccessGuard` + `DeskReadGuard`; feed change frames publish the `feeds-changed` events-watch topic. The full endpoint table, query limits, entry shapes, and permission model are documented in [Automations API](/api/rest/automations/#feeds). See [Feeds](/automation/feeds/) for the UI.

## Dashboards

`DashboardsController` uses `OrgAccessGuard`. A dashboard has `id`, `orgId`, `name` (≤120), `color`, `icon` (≤64), `widgets[]`, `archivedAt`, timestamps. A widget has `rect` and a strict widget `doc`; `list` supports `includeArchived=true`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/dashboards` | Query `includeArchived?` (`true`/`false`) | `{ items: DashboardSummary[] }` |
| POST | `/orgs/:orgId/dashboards` | `{ name, color?, icon? }` | `201` `{ id }` |
| GET | `/orgs/:orgId/dashboards/catalog` | — | `DashboardsCatalogResponse` (core entries plus entries contributed by enabled add-ons, id `<addonId>:<entryId>`) |
| GET | `/orgs/:orgId/dashboards/templates` | — | `DashboardTemplatesResponse` (core templates plus enabled add-on templates, id `<addonId>:<templateId>`) |
| POST | `/orgs/:orgId/dashboards/source-test` | `{ source: WidgetSource }` | `WidgetInvokeOutcome` (`{ ok, status?, json?, fetchedAt?, cacheHit?, error? }`) |
| GET | `/orgs/:orgId/dashboards/:dashboardId` | — | `DashboardDetail` |
| PATCH | `/orgs/:orgId/dashboards/:dashboardId` | Any of `name`, `color`, `icon` | `DashboardDetail` |
| PATCH | `/orgs/:orgId/dashboards/:dashboardId/archive` | — | `DashboardDetail` |
| PATCH | `/orgs/:orgId/dashboards/:dashboardId/unarchive` | — | `DashboardDetail` |
| DELETE | `/orgs/:orgId/dashboards/:dashboardId` | — | `{ ok: true }` |
| POST | `/orgs/:orgId/dashboards/:dashboardId/widgets` | Query `draft?` (`true` makes the widget draft); body `{ rect, doc, createdByAgent? }` | `201` `{ widgetId }` |
| PATCH | `/orgs/:orgId/dashboards/:dashboardId/widgets/:widgetId` | `{ rect?, doc?, baseUpdatedAt? }` (at least one change; optimistic timestamp check when supplied) | `DashboardWidget` |
| DELETE | `/orgs/:orgId/dashboards/:dashboardId/widgets/:widgetId` | — | `{ ok: true }` |
| PUT | `/orgs/:orgId/dashboards/:dashboardId/layout` | `{ items: [{ widgetId, rect }] }` (1–100) | `{ ok: true }` |
| POST | `/orgs/:orgId/dashboards/:dashboardId/widgets/:widgetId/activate` | — | `DashboardWidget` |
| GET | `/orgs/:orgId/dashboards/:dashboardId/widgets/:widgetId/state` | — | `WidgetStateSnapshot` |
| PUT | `/orgs/:orgId/dashboards/:dashboardId/widgets/:widgetId/state` | `{ state }` | `WidgetStateSnapshot` |
| POST | `/orgs/:orgId/dashboards/:dashboardId/widgets/:widgetId/invoke` | `{ sourceId, params? }` (scalar params substituted into source query/body; secrets resolved server-side; responses cached by TTL) | `WidgetInvokeOutcome` |

Dashboard and widget doc formats are described in [Dashboards](/workspace/dashboards/) and the widget contract in `@harnesys/contracts`.

## Evaluation benches (Eval)

All eval routes are under `/orgs/:orgId/evals` with `OrgAccessGuard` + `DeskReadGuard`; mutating routes add `DeskWriteGuard`. Suites, variants, benches, and scorecards share eval id formats.

### Suites and variants

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/evals/suites/presets` | — | `EvalPresetsResponse` |
| GET | `/orgs/:orgId/evals/suites/presets/:presetKey` | — | `EvalPresetView` |
| GET | `/orgs/:orgId/evals/suites` | — | `EvalSuitesResponse` (`items` summaries) |
| POST | `/orgs/:orgId/evals/suites` | `{ name, description?, definition: EvalSuiteDefinition }` | `201` `EvalSuiteView` |
| POST | `/orgs/:orgId/evals/suites/from-preset` | `{ presetKey, name }` | `201` `EvalSuiteView` (forked preset) |
| POST | `/orgs/:orgId/evals/suites/import` | `EvalSuiteArtifact` (`schemaVersion: 1`, `kind: "harnesys.eval-suite"`, `source`, `definition`) | `201` `EvalSuiteView` |
| POST | `/orgs/:orgId/evals/suites/:suiteId/duplicate` | `{ name }` | `201` `EvalSuiteView` |
| GET | `/orgs/:orgId/evals/suites/:suiteId` | — | `{ suite, versions[] }` |
| GET | `/orgs/:orgId/evals/suites/:suiteId/versions` | — | `{ suite, versions[] }` |
| GET | `/orgs/:orgId/evals/suites/:suiteId/versions/:version` | — | `{ suite, versions[] }` for that version |
| POST | `/orgs/:orgId/evals/suites/:suiteId/versions` | `{ baseVersion, definition }` | `201` `EvalSuiteVersion` |
| GET | `/orgs/:orgId/evals/suites/:suiteId/export` | Query `version?` (positive int) | `EvalSuiteArtifact` |
| DELETE | `/orgs/:orgId/evals/suites/:suiteId` | — | `{ ok: true }` |
| GET | `/orgs/:orgId/evals/variants` | Query `sourceAgentId?` (uuid) | `{ items: EvalVariantView[] }` |
| POST | `/orgs/:orgId/evals/variants` | `{ name, source: EvalVariantSourceRef, patch?: EvalVariantPatch }` | `201` `EvalVariantView` |
| GET | `/orgs/:orgId/evals/variants/:variantId` | — | `EvalVariantView` |
| GET | `/orgs/:orgId/evals/variants/:variantId/diff` | — | `EvalVariantDiff` (`variantId`, `base`, `changes[]` added/removed/changed) |
| GET | `/orgs/:orgId/evals/variants/:variantId/promotions` | — | `{ items: EvalPromotionView[] }` |
| DELETE | `/orgs/:orgId/evals/variants/:variantId` | — | `{ ok: true }` |
| POST | `/orgs/:orgId/evals/variants/:variantId/promote` | `{ target: { kind: "existing", agentId } \| { kind: "new", name, role?, level?, departmentId? }, confirm: true }` | `{ variantId, agentId, promotionId }`; checks `desk.write` and `agent.manage` |

`EvalSuiteDefinition` requires `schemaVersion: 1`, `name`, `description`, `tags[]`, `defaultRepeats`, `scoring`, `requirements`, optional `memory` isolation, and 1..`EVAL_MAX_CASES_PER_SUITE` unique-id cases. Variant patches reject forbidden config keys and oversized patches.

### Benches, runs, scores, reports

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/evals` | Query `includeArchived?` | `EvalBenchListResponse` (`items: EvalBenchSummary[]`) |
| POST | `/orgs/:orgId/evals` | `{ title (≤120), prompt, repeatCount?, options? { seed?, temperature? (0–2), concurrency? }, budget? { maxTrials?, maxDurationMs?, maxCostUsd? } }` | `201` `EvalBenchSnapshot` |
| POST | `/orgs/:orgId/evals/experiments` | `{ title, suite: { presetKey, version? } \| { suiteId, version? }, variants? or participants? (at least one total), repeatCount?, options?, budget?, iterationOfBenchId? }` | `201` `EvalBenchSnapshot` |
| GET | `/orgs/:orgId/evals/runners` | — | `{ runners: [{ id, label, available, unavailableReason?, minimumVersion?, installedVersion? }] }` (`binary_missing`/`auth_missing`/`version_unsupported`) |
| GET | `/orgs/:orgId/evals/runners/:runnerId/models` | — | `{ runnerId, supported, models[], reason? }` |
| GET | `/orgs/:orgId/evals/:benchId` | — | `EvalBenchSnapshot` |
| PATCH | `/orgs/:orgId/evals/:benchId` | At least one of `title`, `prompt` | `EvalBenchSnapshot` |
| POST | `/orgs/:orgId/evals/:benchId/start` | — | `EvalBenchSnapshot` |
| POST | `/orgs/:orgId/evals/:benchId/rerun` | — | `EvalBenchSnapshot` (starts rerun) |
| POST | `/orgs/:orgId/evals/:benchId/cancel` | — | `EvalBenchSnapshot` |
| POST | `/orgs/:orgId/evals/:benchId/reset` | — | `EvalBenchSnapshot` |
| POST | `/orgs/:orgId/evals/:benchId/duplicate` | — | `201` `EvalBenchSnapshot` |
| PATCH | `/orgs/:orgId/evals/:benchId/archive` | — | `EvalBenchSnapshot` |
| PATCH | `/orgs/:orgId/evals/:benchId/unarchive` | — | `EvalBenchSnapshot` |
| DELETE | `/orgs/:orgId/evals/:benchId` | — | `{ ok: true }` |
| POST | `/orgs/:orgId/evals/:benchId/participants` | `{ target: agent \| external \| variant, label? }`; target is `{ kind: "agent", agentId }`, `{ kind: "external", runnerId, model?, effort?, variant? }`, or `{ kind: "variant", variantId }` | `201` `EvalBenchSnapshot` |
| PATCH | `/orgs/:orgId/evals/:benchId/participants/:participantId` | `{ target, label? }` | `EvalBenchSnapshot` |
| DELETE | `/orgs/:orgId/evals/:benchId/participants/:participantId` | — | `EvalBenchSnapshot` |
| POST | `/orgs/:orgId/evals/:benchId/participants/:participantId/run` | — | `EvalBenchSnapshot` |
| POST | `/orgs/:orgId/evals/:benchId/participants/:participantId/cancel` | — | `EvalBenchSnapshot` |
| POST | `/orgs/:orgId/evals/:benchId/trials/:trialId/run` | — | `EvalBenchSnapshot` (retries a trial) |
| POST | `/orgs/:orgId/evals/:benchId/grade` | `{ trialId }` | `GradeEvalTrialResponse` (`benchId`, `gradedCount`, `skippedCount`, `results[]` with skipped reasons `auto_scores_exist`, `run_not_completed`, `no_criteria`, `judge_unavailable`, `no_scores`) |
| GET | `/orgs/:orgId/evals/:benchId/scores` | — | `{ benchId, trials[] }` each with trial/participant/case/repeat/run ids, `scores[]`, and summary |
| POST | `/orgs/:orgId/evals/:benchId/trials/:trialId/scores` | `{ criterionKey (≤64), passed?, score? (0–1), notes }` (human score; at least one of `passed` or `score` required) | `EvalTrialScoresResponse` |
| PUT | `/orgs/:orgId/evals/:benchId/verdict` | `{ outcome: "pending" \| "winner" \| "tie" \| "inconclusive", winnerParticipantId?, notes }`; winner requires `winnerParticipantId`; other outcomes must omit it | `EvalBenchSnapshot` |
| GET | `/orgs/:orgId/evals/:benchId/events` | Query `fromSeq?`, optional `Last-Event-ID` header | SSE stream with `event: eval.event` frames (`id: <seq>`, `EvalEventFrame`) and `event: eval.change` bench-change frames; keep-alives |
| GET | `/orgs/:orgId/evals/:benchId/compare` | Query `participantIds?` (comma-separated or repeated) | `EvalCompareVariantsResponse` |
| GET | `/orgs/:orgId/evals/:benchId/result` | — | `EvalBenchResult` export |
| GET | `/orgs/:orgId/evals/:benchId/report` | — | `EvalExperimentReport` |
| GET | `/orgs/:orgId/evals/:benchId/trials/:trialId/trace` | Query `fromSeq?`, `limit` (≤ `EVAL_MAX_TRACE_EVENTS`, default `EVAL_TRACE_DEFAULT_EVENTS`) | `EvalTrialTrace` |
| POST | `/orgs/:orgId/evals/:benchId/publish` | `{ participantId?, variantId, label? }` (required `variantId`) | `201` `EvalScorecard` |
| GET | `/orgs/:orgId/evals/scorecards` | Query `agentId?`, `variantHash?`, `suiteKey?` | `{ items: EvalScorecardSummary[] }` |
| GET | `/orgs/:orgId/evals/scorecards/:scorecardId` | — | `EvalScorecard` |

Eval bench flow and UI details are in [Eval](/workspace/eval/). Validation errors return structured validation failures; unknown bench/suite/variant/scorecard ids return `404`. SSE streams close on completion or abort and emit keep-alive comments while idle.
