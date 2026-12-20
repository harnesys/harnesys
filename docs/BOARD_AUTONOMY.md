# Board autonomy and pipeline reliability

Platform mechanisms added on top of the existing board rules, escalation policies and run pipeline. Client business terms (waves, nodes) are not part of the core vocabulary.

## Run outcomes on `run_settled` rules

- Rules list terminal outcomes explicitly: `completed | failed | budget-exhausted | cancelled` (required, non-empty).
- `cancelled` matches only when a rule lists it. Rules that existed before the upgrade were migrated with `[completed, failed, budget-exhausted]`, so cancellations never resurrect old automations.
- `stopReason` is stored in the execution journal and delivered in the `issue-execution-settled` payload. "Run interrupted" and "card cancelled" are distinguishable without changing the outcome contract.
- `assign` is allowed on `run_settled`: a different assignee in a started column starts a run; the same assignee is a no-op. For an explicit repeat of the same executor use `redispatch`.

## Attempts and run cap

- Condition `attempts { scope: status | assignee | rule, op: gte | eq | lt, value }` counts terminal runs from the execution journal (in-flight runs do not count, `cancelled` does). `rule` counts runs that a given rule started; the source is `issue_executions`, never the dispatch journal.
- Effective cap = status override ?? board default (10). Automatic dispatch at cap is suppressed: the status does not change, `blockedReason` reads `run cap reached: <n> runs in <status>`, a `suppressed` entry is written to the fire trail.
- Explicit human or agent actions lift the cap once: `issue_redispatch`, `issue_assign`, the rule `redispatch` action, a status move. Automatic rule assignment never bypasses it.
- `issue_get` returns `attemptsByStatus`, `attemptsByAssignee`, `lastRun`, `cap`; `issue_list` rows carry the reason code; `issue_board_list` shows per-status effective limits and attempts of the cards currently in that status.

## Occupancy reconciler

For cards with `status_entered_at`, "already done" no longer relies on the dispatch journal:

1. active execution → running;
2. guard blocks → blocked;
3. last execution belongs to the current occupancy → settled (failed/budget runs wait for a rule or a human, no auto-retry);
4. no execution in the current occupancy → dispatch once guards lift;
5. a rule changed the assignee → dispatch for the new agent under the cap;
6. cards without `status_entered_at` (pre-upgrade) keep the previous correlation logic until their first transition.

`status_entered_at` is written by a single repository writer on every status transition; creation sets it, comments and edits never touch it.

## Status SLA (`issue.status_aged`)

- Escalation policies can watch a set of statuses (`statuses`, 1..N) with one SLA per policy. Sets must not overlap within one scope (board/unit/org); overlap and board+unit stacking are configuration errors.
- Anchor is `issues.status_entered_at`; `NULL` never ages. Comments and edits do not reset the SLA. A card with an open `blocks` dependency is not a subject: it is waiting, not stuck, and its anchor restarts at the last blocker close (`closed_at` or `archived_at`) when that is later than the status entry.
- Board authors create and edit board-scope policies through `board_watchdog_set` without org-admin rights (statuses, steps, notify/assign/set_status; assign starts a run in a started column).
- Selection: among policies covering the card's current status, board → nearest unit → org. `issue_get.escalation` and `issue_escalate` preview use the same winner as the sweep.
- No default policy is shipped. A blocked-SLA is a policy the board author creates, e.g. `statuses: ['blocked']`, `afterMinutes: 240`, notify or assign the owner.

## Why a card is standing

Closed dictionary `issue_get.reason` (also on `issue_list` rows and in the UI):

`running`, `done`, `completed-awaiting-transition`, `failed-no-rule`, `blocked-by-guard`, `waiting-blockers`, `cap-reached`, `no-rule-matched`, `same-assignee`, `assignee-is-human`, `status-not-started`.

Priority: `done` → `running` → `status-not-started` → `cap-reached` → `waiting-blockers` → `blocked-by-guard` → `assignee-is-human` → `completed-awaiting-transition` → `failed-no-rule` → `no-rule-matched` → `same-assignee`. `done` only for terminal status or archive; a finished run in a working status is `completed-awaiting-transition` (never green). `blockedReason` stays a human-readable detail, not a second code.

`issue_get.next` projects the current state: `onSettle` (which run-settled rules match and whom they assign), `onStatusEntry` (what fires on entering a chosen status), `watchdog`, `cap`, `reason`.

## Rule preview

`board_rule_save` with `preview: true` and `issueId` evaluates the unsaved rule against the card through the same fire engine as a real move: matched/skipped, final status, cascade, assignee, guards, notifications, cap suppression. Nothing is written.

## Issue creation idempotency

`issue_create` accepts `clientKey` (unique per board). A repeated key returns the existing card with `created: false` and no rules, dispatch, comments or events; batch replies carry `{ created, duplicates, issues, failed }`. Protection is the unique index, not the pre-check.

## Shell deny contract

`shell-cmd` rules match command segments split by operators (quote-aware) and every argv suffix of each segment, so `sudo node script.js --publish`, `env FOO=1 node ...`, `command node ...` are caught without a wrapper list. Nested payloads (`sh -c`, `bash -lc`, `eval`, `xargs`, `$()`, backticks) are extracted; dynamic commands without a deny verdict go to `ask`. `shell_check` returns segments and verdict without spawning anything. Shell rules are available at agent and organization scope.

## Cost, export and the board diagram

- `usage_report` groups by `issue` or `run`; run rows carry `statusKey`, `nodeId`, `outcome`, `stopReason`.
- `issue_export` takes `boardId`, `from`/`to` (card creation window), optional `statusKey`, paginated in SQL.
- The board has a third projection, Diagram: one canvas of the board's cards as nodes — status color and label, title, assignee, a badge for warning/attention reasons (`cap-reached`, `blocked-by-guard`, `waiting-blockers`, …), a subtle running marker and a red blocked marker — with dependency edges between cards. Solid arrows are `blocks` (blocker → blocked card, laid out left to right), dashed edges are `relates`, dotted edges are `duplicate`. The graph is board-scoped: a `blocks` row pointing at a card outside the board is not drawn and never marks the card blocked, and a blocker counts as open unless its status category is finished or cancelled or the card is closed or archived. Clicking a card opens its reason, next step, cap and the executed-run route with time and cost; a footer counts cards, blocked cards and links, and finished or cancelled cards without links are hidden so the canvas shows current work. A card whose latest settled run ended `failed` or `budget-exhausted` is highlighted, with the stop reason in the tooltip, on the board and in the graph, so a broken run is visible without opening the card. Event rules and watchdog policies stay in the side panel, dispatch rules stay on status columns in board settings. It reads the same stores as Board and List and keeps no state of its own.

## Workflow adapter (`run_workflow` / `workflow_settled`)

- Rules can run a published workflow from a card (`run_workflow` with `step`, `workflowId`,
  optional `workflowVersion`/`args`/`verdicts`, `phase: gate|effect`, `comment`) and branch on the
  durable workflow result through `workflow_settled` (`step`, `outcomes: completed|failed|timeout|cancelled`,
  optional `statusKey`, `verdicts` or `noVerdict`). Workflow definitions, versions, runs, steps and
  events remain a separate entity; boards get only the action, trigger, `issue_workflow_runs` rows
  and a thin `WorkflowIssueOperations` adapter over existing issue use-cases.
- Gate semantics match `run_script`: a running/unhandled gate blocks every dispatch path with a
  `workflow gate ...` `blockedReason`; an explicit override may bypass a settled failed gate but not
  a running or unhandled one. A completed gate with no branch re-reconciles the card; failure,
  timeout or cancellation without a branch blocks it. Moving the card out of the column cancels the
  active gate and drops stale results; archive/delete cancels active workflows for the card.
- Workflows are durable: graceful shutdown and restart keep the run alive, pending rows are not
  lost, and running rows are reconciled with the workflow runtime. Settlement is idempotent and
  records `matchedRuleId`/`handledAt`. `issue_get` exposes `workflowRuns` (limit 20) at top level;
  `issue_list` and `IssuePublic` are unchanged.
- Rule validation checks published workflow/version existence through the workflow lookup port,
  workflow step uniqueness, action verdicts vs `outputSchema` and the existing comment modes. The
  flow projection/UI and preview gain workflow branches, actions, `workflows` section and the three
  new warning kinds only for new constructs; old boards keep their warnings and behavior.
- Card `Run workflow` and rule-started workflows send `{ issue, args }` inputs (card starts merge
  user inputs plus `issue`) and go through `WorkflowIssueOperations` with the initiator identity;
  `issueOp` creates and notifications carry idempotency keys. Transfer exports v1 for boards without
  workflow constructs and v2 with embedded published workflow snapshots when workflows are present;
  v1/v2 import remap workflow references and report missing snapshots/mappings as diagnostics.

## Behavior changes to note on upgrade

- `run_settled` rules must list outcomes; the UI editor exposes the selector.
- `cancelled` now reaches rules (only rules that list it act); stopped and closed cards do not get assignment, status changes or dispatches from rules.
- `issue_nudge` respects the run cap (it is not in the explicit cap-lifting set).
- Legacy board rules were backfilled with the previous outcome set; nothing fires retroactively.
