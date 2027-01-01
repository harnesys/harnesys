---
title: "Events and lifecycle hooks"
order: 3
description: "Run journal events, the platform event bus catalog, agent hook lifecycle events, add-on event contributions, and event subscriptions."
---

# Events and lifecycle hooks

Harnesys has three event systems that are easy to confuse:

1. **Run journal events** (`run.started`, `tool.completed`, …) written to a thread and streamed to clients as a run executes.
2. **Host event bus / event catalog** (`platform:*` and `<addonId>:*:*`) used by automations, event subscriptions, and the catalog endpoint.
3. **Agent hook events** (`PreToolUse`, `Stop`, …) delivered to configured hook handlers during a run.

## Domain events

### Run journal events

The engine emits the event types in `packages/harnesys/src/constants.ts` (`EVENT_TYPES`) into each run's journal:

- Lifecycle: `run.started`, `run.completed`, `run.failed`, `run.needs_input`, `run.cancelled`, `run.timed_out`, `run.budget_exceeded`, `run.dead_lettered`.
- Graph/state: `node.scheduled`, `node.started`, `node.completed`, `node.failed`, `graph.trace`, `state.committed`, `user.message`, `context.event`, `hook.stop_exhausted`.
- Model: `model.requested`, `model.retry`, `model.throttle`, `model.delta`, `model.reasoning`, `model.reasoning-start`, `model.reasoning-end`, `model.tool-input-start`, `model.tool-input-delta`, `model.tool-input-end`, `model.tool-call`, `model.source`, `model.file`, `model.chunk`, `model.completed`, `model.failed`.
- Tools/control: `tool.requested`, `tool.completed`, `tool.failed`, `control.approval`, `control.policy`, `control.budget`, `control.cancellation`, `control.repair`.
- Content guard: `guard` — one event per screened item (fields below).
- Delegation: `agent.spawned`, `agent.handoff`, `agent.completed`, `agent.failed`.
- Aggregation: `map.started`, `map.item.started`, `map.item.completed`, `map.item.failed`, `map.completed`, `wait.started`, `wait.resumed`, `interrupt.triggered`, `work.issued`, `work.completed`, `work.failed`.

Terminal event types are `run.completed`, `run.failed`, and `run.cancelled`; non-terminal run statuses are `queued`, `running`, `needs_input`, `waiting`. Their transport and thread persistence are covered in [Realtime](/api/realtime/) and [Runs](/threads/runs/).

A `guard` event carries `seam` (`tool_output`, `external_event`, `trigger_event`, `memory_fact`, `skill`), `action` (`pass`, `tag`, `quarantine`, `block`), `score`, `label`, `signals`, `threshold`, and `mode` (`dry_run` or `enforce`), plus optional `findingId`, `tool`, `origin`, `skipped` (skip reason on a passed-through scan), and `plannedAction` (dry run only, when the verdict is flagged; inbound messages and trigger events plan `block`). It also includes `excerpt` (secrets redacted and clipped to 1,500 characters), `contentChars`, and `excerptTruncated: true` when clipped; excerpt fields are omitted for empty content. Heuristic matches are recorded as `hits` entries `{ id, label, line, match }` and omitted when no rule matched. [Security: Content guard](/security/guard/) describes the screening flow and finding record.

### Platform event bus

The host event catalog (`HOST_EVENT_CATALOG`, `apps/server/src/app/domain/events/host-event-catalog.ts`) publishes these events on the organization event bus (version 1 each):

| Event | Payload summary | Dedup |
| --- | --- | --- |
| `platform:threads:created` | `orgId`, `threadId`, `title`, `kind`, `agentId`, `createdAt` | `threadId` |
| `platform:runs:started` | `orgId`, `threadId`, `runId`, `agentId`, `trigger { kind, id }` | `runId` |
| `platform:runs:finished` | `orgId`, `threadId`, `runId`, `status: completed\|cancelled`, optional `reason` | `runId` |
| `platform:runs:failed` | `orgId`, `threadId`, `runId`, `message`, `at` | `runId` |
| `platform:runs:parked` | `orgId`, `threadId`, `runId`, `source` | `runId` |
| `platform:runs:cleared` | `orgId`, `threadId`, `runId` | `runId` |
| `platform:apps:created` / `updated` / `deleted` | account payload (`type`, `orgId`, `appId`, `accountId`, `kind`, `status`) | `appId` |
| `platform:accounts:connected` / `updated` / `status-changed` / `removed` | account payload | `accountId` |
| `platform:addons:state-changed` | `orgId`, `addonId`, `at`, `state: stopped\|running\|failed\|quarantined`, optional `lastError` | `addonId` |
| `platform:addons:progress` | `orgId`, `addonId`, `token`, `value` | by occurrence |
| `platform:addons:update-available` | `orgId`, `addonId`, `at`, `currentVersion`, `availableVersion` | `addonId`, `availableVersion` |
| `platform:addons:consent-required` | `orgId`, `addonId`, `at`, `currentVersion`, `pendingVersion`, `addedPermissions[]` | `addonId`, `pendingVersion` |
| `platform:config:changed` | `orgId`, `addonId`, `keys[]` | by occurrence |
| `platform:permissions:changed` | `orgId`, `addonId`, `grants[]`, `revoked[]` | by occurrence |
| `platform:dashboards:changed` | `dashboardId`, `reason` | by occurrence |
| `platform:feeds:changed` | `orgId`, `reason`, `feedId`, `entryId` | by occurrence |
| `platform:issues:changed` | `orgId`, `issueId`, `boardId`, `change`, issue snapshot, `comment` | `issueId`, `change`, `issue.updatedAt` |
| `platform:issues:deleted` | `orgId`, `issueId`, `boardId` | `issueId` |
| `platform:issues:execution-settled` | `orgId`, `issueId`, `runId`, `agentId`, `outcome`, `verdict`, `message`, `code`, `report`, timestamps, `budgetExhaustion` | `issueId`, `runId` |
| `platform:approvals:requested` / `decided` / `cancelled` | `orgId`, `approvalId`, `runId`, `agentId`, `threadId`, `kind`, `question`, `status`, `decidedBy`, `decidedAt`, `createdAt` | `approvalId`, `status` |
| `platform:workflows:run-started` | `orgId`, `runId`, `workflowId`, `versionId`, `workflowName?`, `origin`, `startedAt` | `runId` |
| `platform:workflows:run-settled` | `orgId`, `runId`, `workflowId`, `versionId`, `status`, `outcome`, `verdict`, `stopReason`, `errorCode`, `parentRunId`, `parentStepPath`, `settledAt` | `runId` |
| `platform:workflows:human-requested` | `orgId`, `runId`, `workflowId`, `taskId`, `stepId`, `pathKey?`, `kind`, `deadlineAt`, `createdAt` | `taskId` |
| `platform:workflows:human-responded` | `orgId`, `runId`, `workflowId`, `taskId`, `kind`, `actorId`, `answeredAt` | `taskId` |
| `platform:sources:changed` | `orgId`, `sourceId`, `kind: fs\|git\|registry`, `fileKind: change\|create\|delete\|null`, `changedPath` | by occurrence |

Event names match `^[a-z][a-z0-9.-]*:[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$` (`<namespace>:<domain>:<name>`). The `platform` namespace is reserved for host events; `matchesEventPattern` treats `*` as a glob over the whole name and exact names otherwise. The `platform:sources:changed` description documents subscription filters such as `{ "kind": "fs", "changedPath": { "glob": "runs/*/manifest.json" } }`.

## Agent hook events

Agent hooks (`AgentHook`, max 50 per agent) match one of 19 native lifecycle events. Hook payloads include `event`, `session_id`, `run_id`, `agent_id`, `thread_id`, `cwd`, `permission_mode`, plus event-specific fields (`tool_name`, `tool_input`, `tool_output`, `failure_reason`, `source`, `trigger`, `model`, `usage`, `node`, `notification`, `reason`, `message`, `stop_attempt` on `Stop`/`SubagentStop`). Handlers are `command` (bash/powershell), `http`, `mcp_tool`, `prompt`, or `agent`; `matcher` matches the subject via exact terms separated by `|`/`,` or a regex (unless empty/`*`).

| Event | Phase | Matcher subject | Description | Effects |
| --- | --- | --- | --- | --- |
| `SessionStart` | session | session source (`startup`, `resume`, `clear`, `compact`, `fork`) | Runs once when a run session opens, before the first model call | context |
| `SessionEnd` | session | session end reason | Runs when the run session closes | — |
| `UserPromptSubmit` | prompt | — | Runs when the user prompt is sent | context |
| `PreToolUse` | tool | tool name | Runs before a tool executes | block, ask |
| `PostToolUse` | tool | tool name | Runs after a tool succeeded | output rewrite |
| `PostToolUseFailure` | tool | tool name | Runs after a tool failed | replace error |
| `PostToolBatch` | tool | tool name | Runs after a batch of tool calls | — |
| `PermissionRequest` | tool | tool name | Runs when a tool asks for permission | block |
| `PermissionDenied` | tool | tool name | Runs when a tool call was denied | — |
| `Stop` | session | — | Runs when the agent tries to finish | block, stop |
| `SubagentStart` | agent | subagent type | Runs when this agent spawns a subagent | context |
| `SubagentStop` | agent | subagent type | Runs when a spawned subagent finished | block, stop |
| `PreCompact` | compact | compaction trigger (`manual`, `auto`) | Runs before thread history is compacted | — |
| `PostCompact` | compact | compaction trigger (`manual`, `auto`) | Runs after compaction | — |
| `Notification` | session | notification type | Runs when the agent emits a notification | — |
| `PreModelCall` | model | model name | Runs before the model call | block |
| `PostModelCall` | model | model name | Runs after the model answered | — |
| `NodeStart` | session | node type | Runs when a graph node starts | — |
| `NodeEnd` | session | node type | Runs when a graph node finishes | — |

Hook handler output effects (`HookEffect`): `block { reason }`, `context { text }`, `update_input { input }`, `update_output { output }`, `ask { reason }`, `stop { reason? }`, `remind { text }`. Run statuses are `ok`, `blocked`, `failed`, `timeout`, `skipped`, `denied`. Default timeouts: command/http/mcp_tool 600 s (30 s for `UserPromptSubmit`), prompt 30 s, agent 120 s, overridable per handler or hook with `timeoutS`. Plugin-supplied Claude hooks can declare extra event names; unsupported ones are listed in `UNSUPPORTED_HOOK_EVENTS` and are not executable in this runtime. Configuration and examples are in [Agent hooks](/agents/hooks/).

## Add-on events

Add-ons contribute cataloged events through `event`-family contributions in `addon.json`:

```json
{
  "id": "events",
  "family": "event",
  "descriptor": {
    "domain": "schedules",
    "name": "missed",
    "title": "Missed schedule",
    "dedup": { "fields": ["instanceId", "scheduledFor"] }
  }
}
```

- `domain` and `name` must each match `^[a-z][a-z0-9-]*$`; descriptor version is `1`. Built-in `harnesys.scheduler` declares the example above, producing `harnesys.scheduler:schedules:missed`.
- The event name in the bus and catalog is `<addonId>:<domain>:<name>`.
- The catalog entry source is `{ addonId, available }`; `available` is true when the add-on is enabled for the organization. Add-on events appear only after the package is installed; `EventCatalogAdapter.accepts` rejects names whose namespace is not a known package or whose descriptor is not declared.
- An add-on emits with the `events.emit` host service (`ctx.events.emit(name, payload)`). The name must start with `<addonId>:` and not the reserved `platform:` namespace, and the JSON payload is capped at 64 KiB; the service has a 5 s timeout. `events.emit.own` is a baseline permission describing this capability; `events.subscribe` is the scoped permission (`patterns`) for event subscriptions.

Trigger descriptors (`trigger` family) can declare `source: { pattern }` or `{ patternField }` to subscribe a trigger kind to bus event patterns. Add-on trigger instances and scripts are covered in [Automations](/automation/) and [Rule scripts](/reference/formats/#rule-scripts).

## Event catalog

`GET /api/orgs/:orgId/events` (org-access guarded) returns `{ items: EventCatalogEntry[] }`. Each entry has `name`, optional `title`, `description`, `source` (`"platform"` or `{ addonId, available }`), optional `dedup` (`fields?: string[]`, `byOccurrence?: boolean`), and for platform events `payload` as a JSON Schema generated from the Zod payload schema. Use it to discover valid patterns and payload shapes.

**Platform subscription trigger.** The platform-owned trigger kind `subscription` (`source: "platform"`, `PLATFORM_TRIGGER_OWNER = "platform"`) creates event-driven automations:

| Config field | Required | Description |
| --- | --- | --- |
| `events` | yes | Comma-separated event name patterns (`platform:issues:*, platform:runs:failed`); `*` matches inside a namespace, domain, or event segment |
| `filters` | no | JSON object of dot-path matchers: equality, value list, or `{ "glob": pattern }`; malformed or double-encoded JSON is rejected on save |

Validation (`assertSubscriptionConfig`) rejects empty pattern lists and any pattern that matches no catalog event with `Event pattern matches no catalog event: <pattern> (nearest: <names>)`. The subscription trigger has limits `perDay: 200` and `throttleSec: 1`, and can wake a thread, run pre/post scripts without an agent, or send a notification.

**Event streams.** `GET /api/orgs/:orgId/addons/events` streams `platform:addons:*` events as Server-Sent Events (`event: <type>`, `data: <event JSON>`, retry 3000 ms). It buffers up to 256 events, flushes every 250 ms, sends `: keep-alive` every 15 seconds, and drops the oldest queued event when full. The main organization watch stream (desk/inbox/presence) lives at `/api/events/watch` with sequence cursors and keep-alive frames; see [Realtime](/api/realtime/).
