# Issue and board tool reference

Issue work runs through two flat action-based tools:

- `issue` — card operations (read, create, update, move, assign, dispatch, comment, verdict, dependencies, attachments).
- `issue_board` — board setup and administration (boards, columns, rules, flow audit, watchdogs, labels, sources).

Both schemas keep only types, enums, limits and required fields; this file carries field meanings,
defaults, batch shapes and result notes. Load this skill before board work. The standalone legacy
tools (`issue_*`, `board`, `board_status`, `board_rule_*`, `board_flow_get`, `board_watchdog_set`,
`issue_board_list`, `source_list`, `label`) remain supported for backward compatibility but are
deprecated in favor of the unified actions below.

## `issue` actions

| Action | Side effect | Fields |
| --- | --- | --- |
| `get` | read | `issueId`, optional `statusKey`, `include[]` |
| `list` | read | filters `boardId`, `statusKey`, `assigneeActorId`, `assigneeKind`, `assigneeAgentId` (deprecated alias), `labelId`, `priority`, `type`, `query`; `includeArchived`, `compact`, `sort`, `dir`, `offset`, `limit` |
| `create` | write | `boardId`, `title`, optional `description`, `statusKey`, `priority`, `type`, `labels`, `assigneeActorId`, `assigneeAgentId` (deprecated), `parentIssueId`, `startDate`, `dueDate`, `dependencies`, `sourcePath`, `workspaceSubpath`, `branch`, `worktreeOnStatus`, `clientKey`, `compact`, or `issues[]` batch |
| `update` | write | `issueId` plus optional `boardId`, `title`, `description`, `priority`, `type`, `labels`, `assigneeActorId` (`"unassign"` clears), `assigneeAgentId` (deprecated), `parentIssueId` (`"clear"` detaches), `startDate`/`dueDate` (`"clear"`), `sourcePath`/`workspaceSubpath`/`branch`/`worktreeOnStatus` (`"clear"`), or `updates[]` batch |
| `move` | write | `issueId`, `to` (target status key), optional `assigneeActorId`/`assigneeAgentId`, `comment`; or `moves[]` batch; or single-issue `preview: true` |
| `assign` | write | `issueId`, `target` (`{kind:"actor",actorId}` / `{kind:"department-lead",departmentId}` / `{kind:"assignee-department-lead"}`), optional `note`, `stopActiveRun` |
| `escalate` | read unless `confirm: true` | `issueId`, optional `fire`, `confirm`, `advance`, `event` |
| `archive` | write | `issueId` or `issueIds[]` (same as legacy `archived: true`) |
| `unarchive` | write | `issueId` or `issueIds[]` (same as legacy `archived: false`) |
| `nudge` | write | `issueId` or `issueIds[]` |
| `redispatch` | write | `issueId`, optional `agentId` |
| `comment` | write | `issueId`, `body`, or `comments[]` batch |
| `verdict` | write | `issueId`, `verdict`, optional `note` |
| `dependency_add` | write | `issueId`, `dependsOnIssueId`, optional `dependencyType`, or `links[]` |
| `dependency_remove` | write | `issueId`, `dependsOnIssueId`, or `links[]` |
| `attachment_add` | write | `issueId`, `filePath`, optional `sourceRoot`, `name`, or `attachments[]` batch |

Notes:

- `verdict` needs the caller's active run context (one call per run; a later call replaces it; a settled run is final). It records the business result (`approved`, `rejected`, `won`, `lost` or another lowercase token) and never moves the card — a `run_settled` edge filtered with `verdicts` moves it on settle.
- `escalate` previews by default; firing requires `confirm: true` (`fire: true` without confirm is refused; `advance: true` requires confirm).
- `dependencyType` is the dependency kind (`blocks`, `relates`, `duplicate`, default `blocks`); the top-level `type` field belongs to issue type (`task`, `bug`, …). Batch `links[]` entries are `{issueId, dependsOnIssueId, dependencyType?}`.
- `archive`/`unarchive` accept only `issueId` or `issueIds`; the legacy `archived` flag is represented by the action choice.
- Batch calls and returns: `create` `issues[]` → `{ created, duplicates, issues, failed, warning? }` (top-level fields are defaults); `update` `updates[]` → `{ updated, failed }`; `move` `moves[]` → `{ moved, failed, suppressed, moves }`; `comment` `comments[]` → `{ commented, failed }`; `nudge` `issueIds[]` → `{ fired, deferred, failed, results, errors }`; `archive`/`unarchive` `issueIds[]` → `{ updated, failed }`; dependency `links[]` → `{ linked, failed }`; attachment `attachments[]` → `{ attached, failed }`. Entries apply in order; a failed entry never blocks the others. Single and batch forms are mutually exclusive in one call.
- Links: board and columns come from `issue_board action "list"`; sources from `issue_board action "source_list"`; labels from `issue_board action "label_list"`; actor ids from `org_directory`; rules from `issue_board action "flow_get"` / `get` (`rules` include).
- Detailed creation fields and validation: [issue-create.md](issue-create.md). Dispatch lifecycle, standing-card reasons, nudge/move/escalation behavior: [dispatch-lifecycle.md](dispatch-lifecycle.md). Verdicts and edges: [board-rules-verdicts.md](board-rules-verdicts.md).

## `issue_board` actions

| Action | Side effect | Fields |
| --- | --- | --- |
| `list` | read | none — returns all boards with columns, per-column `attempts`, caps, owning unit and rules |
| `source_list` | read | none — sources an issue can bind to (`sourcePath`) |
| `create` | write | `name`, `template` (`dev`/`simple`/`crm`/`blank`), optional `description`, `color`, `icon`, `maxRunsPerStatus`, `maxConcurrentRuns` |
| `update` | write | `boardId` plus optional `name`, `description`, `color`, `icon`, `maxRunsPerStatus`, `maxConcurrentRuns` (board fields only; columns and rules have their own actions) |
| `archive` | write | `boardId`, optional `archived` (`true` default; `false` restores) |
| `delete` | destructive | `boardId`, `confirm: true` (deletes the board and its issues) |
| `unit_set` | write | `boardId`, `departmentId` (existing unit id, `null` clears the owning unit) |
| `status_add` | write | `boardId`, `key`, `label`, optional `category`, `order`, `color`, `isEntry`, `maxRunsPerStatus`, `maxConcurrentRuns` |
| `status_update` | write | `boardId`, `statusKey`, optional `label`, `category`, `order`, `color`, `isEntry`, `maxRunsPerStatus`, `maxConcurrentRuns` |
| `status_remove` | destructive | `boardId`, `statusKey`, `confirm: true` (empty columns only) |
| `status_reorder` | write | `boardId`, `order` (all current status keys first to last, at least two) |
| `rule_save` | write | `boardId`, optional `ruleId`, `name`, `trigger`, `conditions`, `guards`, `actions`, `position`, `enabled`, `preview`, `issueId` |
| `rule_delete` | destructive | `boardId`, `ruleId`, `confirm: true` |
| `flow_get` | read | `boardId`, optional `include[]` (`nodes`, `edges`, `scripts`, `workflows`, `maxConcurrentRuns`) |
| `watchdog_set` | write | `boardId`, `statuses[]`, `steps[]`, optional `policyId`, `name`, `enabled` |
| `label_list` | read | none |
| `label_create` | write | `title`, optional `color`, or `labels[]` batch (`{title, color?}`) |
| `label_delete` | destructive | `labelId` or `labelIds[]`, `confirm: true` |

Board and column notes:

- Board columns use `key` permanently on `add`; `update` addresses the column by `statusKey` and cannot rename the key. Categories: `backlog`, `started` (fires agents on entry), `finished` and `cancelled` (stop the active run). Only one column is `isEntry`; setting it clears the previous entry column. A board keeps at least two columns. `maxRunsPerStatus: null` / `maxConcurrentRuns: null` fall back to board/organization defaults.
- `archive` (board) hides the board without deleting issues, columns or rules; `delete` is irreversible and needs `confirm: true`. `unit_set` sets the escalation start unit; resolve ids via `org_directory`.
- `flow_get` is a read-only projection of the board's declared flow; `mode` is `flow` when an enabled `run_settled` rule carries `set_status`, else `manual`. It returns `boardId`, `maxConcurrentRuns`, `mode`, `nodes`, `edges`, `scripts`, `workflows` and `warnings`; pass `include[]` to keep only selected sections (boardId, mode and warnings always stay). Unknown or archived board ids are refused.
- `rule_save` creates or updates a board automation rule (trigger → ANDed conditions → actions; guards, `run_script` and `run_workflow` steps). Omit `ruleId` to append a new rule (`trigger` and `actions` required); pass `ruleId` to update and keep omitted fields. `preview: true` with `issueId` evaluates the payload with the real fire engine and writes nothing. A save returns `{ board, flow }`; `rule_delete` returns `{ deleted: true, board, flow }`. `flow` is `{ mode, warnings }` after the change — in `flow` mode the pipeline is ready only when `warnings` is empty. Full field contract, verdict filters, script/workflow semantics, preview fields and warning fixes: [board-rule-save.md](board-rule-save.md).
- `watchdog_set` creates (omit `policyId`) or updates a board-scope `issue.status_aged` escalation policy. `statuses` is the watched column set (1–N, no overlap with another watchdog in scope); each step fires `afterMinutes` after entry with a `notify` / `assign` / `set_status` action. Unit- and org-scope policies stay org-admin surface.
- `label_create` takes one label (`title`, optional `color` hex or palette name) or a `labels[]` batch; `label_delete` removes a label from all issues and rules irreversibly (`confirm: true`, one `labelId` or `labelIds[]` batch).

## Legacy tool map

The standalone tools stay callable and return the same result shapes, but their descriptions are
marked deprecated and point here. Prefer the unified actions in new work:

| Legacy tool | Unified call |
| --- | --- |
| `issue_get` | `issue` action `get` |
| `issue_list` | `issue` action `list` |
| `issue_create` | `issue` action `create` |
| `issue_update` | `issue` action `update` |
| `issue_move` | `issue` action `move` |
| `issue_assign` | `issue` action `assign` |
| `issue_escalate` | `issue` action `escalate` |
| `issue_archive` | `issue` action `archive` / `unarchive` |
| `issue_nudge` | `issue` action `nudge` |
| `issue_redispatch` | `issue` action `redispatch` |
| `issue_comment` | `issue` action `comment` |
| `issue_verdict` | `issue` action `verdict` |
| `issue_dependency` | `issue` action `dependency_add` / `dependency_remove` |
| `issue_attachment_add` | `issue` action `attachment_add` |
| `issue_board_list` | `issue_board` action `list` |
| `source_list` | `issue_board` action `source_list` |
| `board` | `issue_board` action `create` / `update` / `archive` / `delete` / `unit_set` |
| `board_status` | `issue_board` action `status_add` / `status_update` / `status_remove` / `status_reorder` |
| `board_rule_save` | `issue_board` action `rule_save` |
| `board_rule_delete` | `issue_board` action `rule_delete` |
| `board_flow_get` | `issue_board` action `flow_get` |
| `board_watchdog_set` | `issue_board` action `watchdog_set` |
| `label` | `issue_board` action `label_list` / `label_create` / `label_delete` |

## Validation, gates and errors

The host validates the flat schema before execution: unknown top-level fields are rejected,
`action` must be one of the declared enum values, and `additionalProperties` is `false`. The tool
also rejects fields that do not belong to the chosen action and names the valid fields for that
action. Missing required action fields and legacy validation errors are returned as `{ error }`.

Default gates: `issue` is `write` at maximum — read actions and `escalate` preview derive `allow`;
writes derive `ask`. `issue_board` is `destructive` at maximum — read actions derive `allow`, writes
`ask`, and `delete`/`status_remove`/`rule_delete`/`label_delete` are destructive (`ask`). Per-action
policy keys are `tool:issue:<action>` and `tool:issue_board:<action>`; a blanket `tool:issue: allow`
also lets a write run without an approval prompt, so keep destructive actions at `ask` (or unset)
when confirmation is required.
