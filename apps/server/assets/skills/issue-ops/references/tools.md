# Issue and board tool reference

Issue work runs through seven flat action-based tools, all forwarding to the same
handlers as the deprecated standalone tools:

| Tool | Role | Actions |
| --- | --- | --- |
| `issue` | Frequent card reads and reports | `get`, `list`, `comment`, `verdict` |
| `issue_write` | Create cards | `create` |
| `issue_edit` | Edit and move cards | `update`, `move`, `archive`, `unarchive` |
| `issue_dispatch` | Assignment, escalation, re-fire | `assign`, `escalate`, `nudge`, `redispatch` |
| `issue_links` | Dependencies and attachments | `dependency_add`, `dependency_remove`, `attachment_add` |
| `issue_board` | Board, column, label and source setup/reads | `list`, `source_list`, `flow_get`, `label_list`, `create`, `update`, `archive`, `delete`, `unit_set`, `status_add`, `status_update`, `status_remove`, `status_reorder`, `label_create`, `label_delete` |
| `issue_board_rules` | Rules and watchdog | `rule_save`, `rule_delete`, `watchdog_set` |

Their schemas keep only types, enums, limits and required fields; this file carries field
meanings, defaults, batch shapes and result notes. Load this skill before board work. The
standalone legacy tools (`issue_*`, `board`, `board_status`, `board_rule_*`, `board_flow_get`,
`board_watchdog_set`, `issue_board_list`, `source_list`, `label`) remain supported and return the
same results, but their descriptions mark them deprecated and point at the actions below.

## `issue` actions

| Action | Side effect | Fields |
| --- | --- | --- |
| `get` | read | `issueId`, optional `statusKey`, `include[]` (`comments`, `subtasks`, `dependencies`, `dependents`, `attachments`, `rules`, `escalation`, `lastEscalation`, `scriptRuns`, `workflowRuns`, `next`, `dispatch`; omit for full detail) |
| `list` | read | filters `boardId`, `statusKey`, `assigneeActorId`, `assigneeKind`, `assigneeAgentId` (deprecated alias), `labelId`, `priority`, `type`, `query`; `includeArchived`, `compact`, `sort`, `dir`, `offset`, `limit` |
| `comment` | write | `issueId`, `body`, or `comments[]` batch (`{issueId, body}`) |
| `verdict` | write | `issueId`, `verdict`, optional `note` |

- `get` returns the full card: comments, subtasks, dependencies/dependents, attachments, rules, recent `scriptRuns`/`workflowRuns`, `assignee {id, kind, displayName}`, `dispatch` (agent state may be `handoff`), `next.onSettle`/`onStatusEntry`/`watchdog`/`cap`, `lastRun`, `blockedReason`, `reason`, `escalation`, `fireTrail`. `include[]` projects only the selected top-level sections and keeps `next`/`dispatch` inside `issue` only when listed; empty `include` returns the core issue.
- `list` returns a budgeted page `{filters, count, total, offset, items, nextOffset?, note?}`; unknown board/status/assignee errors; `compact:true` returns `{id, title, statusKey, assignee, updatedAt}` rows.
- `verdict` needs the caller's active run context (one call per run; a later call replaces it; a settled run is final). It records the business result (`approved`, `rejected`, `won`, `lost` or another lowercase token) and never moves the card — a `run_settled` edge filtered with `verdicts` moves it on settle.
- Batch `comments[]` returns `{commented, failed}`; entries apply in order and a failed entry never blocks the others. Single and batch forms are mutually exclusive in one call.

## `issue_write` action

`create` (write): `boardId`, `title`, optional `description`, `statusKey`, `priority` 1–4, `type`
(`initiative`/`epic`/`story`/`task`/`bug`/`research`/`feature`/`improvement`/`review`), `labels`
(ids or exact titles), `assigneeActorId` (canonical; `assigneeAgentId` deprecated), `parentIssueId`,
`startDate`, `dueDate`, `dependencies` (`{dependsOnIssueId, type?}`), `sourcePath`,
`workspaceSubpath`, `branch`, `worktreeOnStatus`, `clientKey` (unique per board, retry-safe),
`compact`, or an `issues[]` batch (top-level fields are entry defaults).

- Open blockers suppress firing (`fireSuppressed`); a person assignee never starts a run; `clientKey` repeat returns the existing card with `created:false` and fires nothing.
- Omitted `sourcePath` binds the organization default source and may return a `warning` naming connected repositories.
- Batch returns `{created, duplicates, issues, failed, warning?}`. Full field contract and validation: [issue-create.md](issue-create.md).

## `issue_edit` actions

| Action | Fields |
| --- | --- |
| `update` | `issueId` plus optional `boardId`, `title`, `description`, `priority`, `type`, `labels`, `assigneeActorId` (`"unassign"` clears), `assigneeAgentId` (deprecated), `parentIssueId` (`"clear"` detaches), `startDate`/`dueDate` (`"clear"`), `sourcePath`/`workspaceSubpath`/`branch`/`worktreeOnStatus` (`"clear"`), or `updates[]` batch |
| `move` | `issueId`, `to` (target status key), optional `assigneeActorId`/`assigneeAgentId`, `comment`; or `moves[]` batch; or single-issue `preview: true` |
| `archive` | `issueId` or `issueIds[]` (same as legacy `archived: true`) |
| `unarchive` | `issueId` or `issueIds[]` (same as legacy `archived: false`) |

- `update`: parent cycles are rejected; dates accept ISO 8601 with offset/Z or `YYYY-MM-DD` all-day in org timezone; location edits are allowed for the card's own active run; reassigning in a started column may start a run unless a running/unhandled script gate blocks it with `blockedReason`. Batch returns `{updated, failed}`.
- `move` is free between columns; when `issue` action `get` `next.onSettle` names a non-null `targetStatusKey`, the platform moves the card on settle — do not call `move`. A move by the card's own active run is a self-handoff (`dispatch.state = "handoff"`, `runId: null`; next run starts after settle); no `stopActiveRun` parameter. Moving into finished/cancelled stops the active run (own-run finished move is exempt; cancelled always stops); moving out of a gate-waiting column cancels the gate. Result carries `ruleTrace`; batch returns `{moved, failed, suppressed, moves}`; `preview` writes nothing.
- `archive`: cancels active scripts for the card (`script cancelled: issue archived`) and returns the snapshot after cancellation; `unarchive` never replays old script results. Batch returns `{updated, failed}`.

## `issue_dispatch` actions

| Action | Side effect | Fields |
| --- | --- | --- |
| `assign` | write | `issueId`, `target` (`{kind:"actor",actorId}` / `{kind:"department-lead",departmentId}` / `{kind:"assignee-department-lead"}`), optional `note`, `stopActiveRun` |
| `escalate` | read unless `confirm: true` | `issueId`, optional `fire`, `confirm`, `advance`, `event` |
| `nudge` | write | `issueId` or `issueIds[]` |
| `redispatch` | write | `issueId`, optional `agentId` |

- `assign` resolves the assignee and dispatch state; a person never starts a run; an agent in a started column starts a run. Explicit assign lifts the run cap once and may bypass a settled failed script gate; a running/unhandled gate blocks with `blockedReason`. Reassigning over an active run fails unless `stopActiveRun: true`. Departed/inactive targets fail with an actionable error.
- `escalate` previews by default; firing requires `confirm: true` (`fire: true` without confirm is refused; `fire: false` + confirm conflicts; `advance: true` requires confirm and skips unresolved earlier steps as `manual-skip`, never claimed/in-flight ones). A claimed step returns retryable `ESCALATION_STEP_IN_FLIGHT`; no-pending-step returns `{reason, options}`.
- `nudge` re-fires on a started-status card; guard-blocked returns failed with reason; running/unhandled script gate returns failed with `blockedReason`; a settled failed gate may be bypassed. Batch returns `{fired, deferred, failed, results, errors}`; outcomes `fired`/`queued`/`thread-busy`/`waiting`/`failed`, `thread-busy` auto-retries at `retryAt`.
- `redispatch` forces a fresh dispatch attempt, lifts the run cap once, and may bypass a settled failed gate; running/unhandled gate returns failed with `blockedReason`; `thread-busy`/`queued` retry automatically. Returns `{issue, outcome, retryAt, message}`.

## `issue_links` actions

| Action | Fields |
| --- | --- |
| `dependency_add` | `issueId`, `dependsOnIssueId`, optional `dependencyType` (`blocks` default / `relates` / `duplicate`), or `links[]` batch |
| `dependency_remove` | `issueId`, `dependsOnIssueId`, or `links[]` batch |
| `attachment_add` | `issueId`, `filePath`, optional `sourceRoot`, `name`, or `attachments[]` batch |

- `dependencyType` is the dependency kind; top-level `type` belongs to issue type. Batch `links[]` entries are `{issueId, dependsOnIssueId, dependencyType?}`. Open `blocks` dependencies suppress agent firing when the card enters a started column (the move itself is allowed). Batch returns `{linked, failed}`.
- `attachment_add`: with `sourceRoot` (absolute source root from `source_list`) + relative `filePath` the attachment is a live pointer; omit `sourceRoot` to snapshot `filePath` from the run root (the thread directory; requires a thread-bound run). Batch returns `{attached, failed}`.

## `issue_board` actions

| Action | Side effect | Fields |
| --- | --- | --- |
| `list` | read | optional `boardId` (one board), `compact` (omit `rules`, add `ruleCount`; default true through `issue_board` action, legacy `issue_board_list` default full), `limit` 1..200 (default 50), `offset`; returns `{items, count, total, offset, limit, nextOffset?}` |
| `source_list` | read | none — sources an issue can bind to (`sourcePath`) |
| `flow_get` | read | `boardId`, optional `include[]` (`nodes`, `edges`, `scripts`, `workflows`, `maxConcurrentRuns`) |
| `label_list` | read | none |
| `create` | write | `name`, `template` (`dev`/`simple`/`crm`/`blank`), optional `description`, `color`, `icon`, `maxRunsPerStatus`, `maxConcurrentRuns` |
| `update` | write | `boardId` plus optional `name`, `description`, `color`, `icon`, `maxRunsPerStatus`, `maxConcurrentRuns` (board fields only) |
| `archive` | write | `boardId`, optional `archived` (`true` default; `false` restores) |
| `delete` | destructive | `boardId`, `confirm: true` (deletes board and its issues) |
| `unit_set` | write | `boardId`, `departmentId` (existing unit id, `null` clears the owning unit) |
| `status_add` | write | `boardId`, `key`, `label`, optional `category`, `order`, `color`, `isEntry`, `maxRunsPerStatus`, `maxConcurrentRuns` |
| `status_update` | write | `boardId`, `statusKey`, optional same fields as `status_add` except `key` |
| `status_remove` | destructive | `boardId`, `statusKey`, `confirm: true` (empty columns only) |
| `status_reorder` | write | `boardId`, `order` (all current status keys first to last, at least two) |
| `label_create` | write | `title`, optional `color`, or `labels[]` batch (`{title, color?}`) |
| `label_delete` | destructive | `labelId` or `labelIds[]`, `confirm: true` |

- Columns use permanent `key` on `add`; `update` addresses by `statusKey` and cannot rename the key. Categories: `backlog`, `started` (fires agents on entry), `finished`/`cancelled` (stop active run). One `isEntry` column; a board keeps at least two columns. `maxRunsPerStatus: null` / `maxConcurrentRuns: null` fall back to defaults.
- `list` returns boards with columns, per-column `attempts`, caps, owning unit and rules; use `boardId` for one board and `compact:true` for an overview without rule payloads.
- `flow_get` is a read-only flow projection: `boardId`, `maxConcurrentRuns`, `mode` (`flow` when an enabled `run_settled` rule carries `set_status`, else `manual`), `nodes`, `edges`, `scripts`, `workflows`, `warnings`. `include[]` keeps `boardId`, `mode` and `warnings` plus selected sections; unknown/archived board ids are refused.
- `archive` hides the board without deleting; `delete` and `status_remove` are irreversible (`confirm: true`). `unit_set` sets the escalation start unit (resolve via `org_directory`). Labels: `create` takes one label or a `labels[]` batch; `delete` removes from all issues and rules irreversibly.

## `issue_board_rules` actions

| Action | Side effect | Fields |
| --- | --- | --- |
| `rule_save` | write | `boardId`, optional `ruleId`, `name`, `trigger`, `conditions`, `guards`, `actions`, `position`, `enabled`, `preview`, `issueId` |
| `rule_delete` | destructive | `boardId`, `ruleId`, `confirm: true` |
| `watchdog_set` | write | `boardId`, `statuses[]`, `steps[]`, optional `policyId`, `name`, `enabled` |

- `rule_save` creates or updates a board automation rule (trigger → ANDed conditions → actions; guards, `run_script` and `run_workflow` steps). Omit `ruleId` to append (`trigger` and `actions` required); pass `ruleId` to update and keep omitted fields. `preview: true` with `issueId` evaluates with the real fire engine and writes nothing. Returns `{board, flow}` where `flow` is `{mode, warnings}`; `rule_delete` returns `{deleted: true, board, flow}`. In `flow` mode the pipeline is ready only when `warnings` is empty. The nested `trigger`/`conditions`/`guards`/`actions` schemas are intentionally loose objects in the tool schema; the host validates them against the full contract: [board-rule-save.md](board-rule-save.md).
- `watchdog_set` creates (omit `policyId`) or updates a board-scope `issue.status_aged` escalation policy: watched `statuses[]` (non-overlapping), ordered `steps[]` with `afterMinutes`, `target` and `action` (`notify`/`assign`/`set_status`). Unit/org policies stay org-admin surface.
- Link ids: boards and columns from `issue_board` action `list`, sources from `issue_board` action `source_list`, labels from `issue_board` action `label_list`, actor ids from `org_directory`.

## Legacy tool map

The standalone tools stay callable with the same result shapes, but their descriptions are
marked deprecated and point here. Prefer the unified actions in new work:

| Legacy tool | Unified call |
| --- | --- |
| `issue_get` | `issue` action `get` |
| `issue_list` | `issue` action `list` |
| `issue_comment` | `issue` action `comment` |
| `issue_verdict` | `issue` action `verdict` |
| `issue_create` | `issue_write` action `create` |
| `issue_update` | `issue_edit` action `update` |
| `issue_move` | `issue_edit` action `move` |
| `issue_archive` | `issue_edit` action `archive` / `unarchive` |
| `issue_assign` | `issue_dispatch` action `assign` |
| `issue_escalate` | `issue_dispatch` action `escalate` |
| `issue_nudge` | `issue_dispatch` action `nudge` |
| `issue_redispatch` | `issue_dispatch` action `redispatch` |
| `issue_dependency` | `issue_links` action `dependency_add` / `dependency_remove` |
| `issue_attachment_add` | `issue_links` action `attachment_add` |
| `issue_board_list` | `issue_board` action `list` |
| `source_list` | `issue_board` action `source_list` |
| `board_flow_get` | `issue_board` action `flow_get` |
| `board` | `issue_board` action `create` / `update` / `archive` / `delete` / `unit_set` |
| `board_status` | `issue_board` action `status_add` / `status_update` / `status_remove` / `status_reorder` |
| `label` | `issue_board` action `label_list` / `label_create` / `label_delete` |
| `board_rule_save` | `issue_board_rules` action `rule_save` |
| `board_rule_delete` | `issue_board_rules` action `rule_delete` |
| `board_watchdog_set` | `issue_board_rules` action `watchdog_set` |

## Validation, gates and errors

The host validates the flat schema before execution: unknown top-level fields are rejected,
`action` must be one of the declared enum values, and `additionalProperties` is `false`. The tool
also rejects fields that do not belong to the chosen action and names the valid fields for that
action. Missing required action fields and legacy validation errors are returned as `{ error }`.

Default gates: `issue` derives `get`/`list` `allow` and `comment`/`verdict` `ask`; `issue_write`,
`issue_edit`, `issue_links` writes derive `ask`; `issue_dispatch` `escalate` preview derives `allow`
and `confirm: true` derives `ask`, other actions `ask`; `issue_board` reads derive `allow`, writes
`ask`, `delete`/`status_remove`/`label_delete` destructive (`ask`); `issue_board_rules` `rule_delete`
is destructive (`ask`), writes `ask`. Per-action policy keys are
`tool:<toolName>:<action>` (for example `tool:issue:get`, `tool:issue_board_rules:rule_save`).
A blanket `tool:<toolName>: allow` also lets a write run without an approval prompt, so keep
destructive actions at `ask` (or unset) when confirmation is required.
