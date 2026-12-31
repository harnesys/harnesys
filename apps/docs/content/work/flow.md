---
title: "Board flow"
order: 3
description: "How columns, settle edges, executors, verdicts, warnings, run caps, concurrency, and cascades define and execute a board flow."
---

# Board flow

## Nodes and edges

`GET /api/orgs/:orgId/boards/:boardId/flow` and `board_flow_get` return a read-only projection derived on each call from the board; nothing extra is stored. Its shape is `{ boardId, maxConcurrentRuns, mode, nodes, edges, scripts, workflows, warnings }`.

- **`mode`** is `flow` when at least one enabled `run_settled` rule carries a `set_status` action; otherwise it is `manual`. A manual board carries no graph warnings (script and workflow warnings still apply) and cards move only by hand or explicit action.
- **`nodes`** are columns sorted by board order: `statusKey`, `label`, `category`, `entry`, `maxRunsPerStatus` (per-column override or null), `maxConcurrentRuns`, `assignTarget` (from the first enabled `status_entered` rule with an `assign` action), `gates` (enabled `status_entered` `run_script`/`run_workflow` gate actions pinned to the column as `{ kind: "script" | "workflow", step, ruleId }`), and `outcomes` — one coverage entry per settled outcome (`completed`, `failed`, `budget-exhausted`, `cancelled`) with the enabled edges covering it (`ruleIds`), `unfiltered` (an edge with any verdict), `noVerdict` (an edge for runs with no verdict), and the union of `verdicts`. Columns that cannot start a run carry empty coverage. A gate column (non-empty `gates`) waits on its gate instead of an agent run, so `missing-executor`, `dead-end` and `missing-outcome` are not reported for it even when it also has an `assign`.
- **`edges`** come from `run_settled` rules. A rule with one or more `set_status` actions produces one edge per target (`toStatusKey`, `retry: false`); a multi-target rule raises an `ambiguous-edge` warning. A rule with no `set_status` but an `assign` action produces an assign-only retry edge with `toStatusKey: null` and `retry: true` — the card runs again in place. A rule with neither produces no edge. Edge fields: `kind: "run_settled"`, `fromStatusKey` (the trigger's pinned source column, or null for a global legacy edge), `outcomes`, `verdicts` (null = no token filter), `noVerdict`, `assignTarget`, `conditions`, `ruleId`, `enabled`, `retry`.
- **`scripts`** and **`workflows`** list `run_script` and `run_workflow` rules with their phase, command/workflow, verdict tokens, pinned column, and matching `script_settled`/`workflow_settled` branches.
- **`warnings`** are the flow audit described below.

In the WebUI, the **Automation flow** view draws this projection on a canvas. The legend distinguishes completed edges (green), failure edges (red), mixed outcomes (orange), retry-in-place edges (short dashes), and disabled edges. Edge labels show outcomes, verdict branch, attempts bounds, and retry. Click a column to edit it in **Column settings** and its entry/settle rules; click an edge to edit that rule in **Transition settings**; **Dry run on a card** simulates a column entry or a run settle (with outcome and optional verdict) and highlights the matched rules. The side panel header shows `flow` or `manual`, column/edge counts, and warning counts. **Board rules and scripts** editing inside the flow panel works the same as the board rules editor.

Flow warnings:

| Warning | Meaning and fix |
| --- | --- |
| `global-edge` | A settle edge has no source column and applies anywhere. Pin it to a source column. |
| `ambiguous-edge` | One source/outcome can reach multiple targets through an unfiltered edge, a no-verdict branch, or overlapping verdict branches; or one rule declares multiple `set_status` targets. Disjoint `verdicts`, complementary `attempts` bounds on one scope, and complementary `has_label`/`has_not_label` conditions on the same label are not ambiguous. Keep one target per source/outcome/verdict branch. |
| `dead-end` | A started column has an executor but no settle edge at all. Add a `run_settled` edge or an assign-only retry rule. Gate columns (`gates` non-empty) are exempt. |
| `missing-executor` | A started column has no enabled `status_entered` rule with an assign action. Add one. Gate columns (`gates` non-empty) are exempt. |
| `missing-outcome` | A started column has no settle edge for one or more outcomes. Cover them or add a retry rule that handles the outcome in place. Gate columns are exempt. |
| `dead-ref` | An enabled settle rule references a missing source or target column. Update the rule or re-add the column. |
| `conflicting-assign` | More than one unconditional `status_entered` assign rule exists for one column; only the first by position decides the executor/owner. Remove extras or add conditions. |
| `unbounded-cycle` | Enabled pinned settle edges form a cycle with no exit carrying an `attempts` condition; a card can loop until the column run cap blocks it. Bound the exit with `attempts`. |
| `script-dead-ref` / `script-duplicate-step` / `script-missing-branch` | A `script_settled` rule names a step no `run_script` declares; two enabled rules declare the same step; or a gate step has no enabled `script_settled` branch. |
| `workflow-dead-ref` / `workflow-duplicate-step` / `workflow-missing-branch` | The same three checks for `run_workflow`/`workflow_settled` steps. |

Warnings are advisory except that a pipeline is considered complete only when the graph warnings are empty. Save and delete rule calls return `flow` so the client can check the audit after each change; the WebUI offers one-click fixes for **No executor**, **Uncovered outcome**, and **Dead end**.

## Column executors

A **column executor** is the assignee chosen by the first matching `status_entered` rule when a card enters a started column. Assign targets are `actor` (a person or agent actor id), `department-lead` (unit lead), or `assignee-department-lead` (the current assignee's unit lead); an assign action may also set an `executionProfileId`. Rules are evaluated in ascending `position` (then creation time and id). The first assignment in a fire wins; a later matching rule's assign is skipped as `assignment-taken`, but its other actions still run. The assigned execution profile is resolved against the agent profile and org default at dispatch.

What an executor does depends on the assignee kind and column category:

- An **agent** assigned in a `started` column starts a run, unless a guard blocks or skips it, open blockers exist, the per-column run cap is reached, a script/workflow gate is waiting/running/awaiting a branch, another execution is active, or the reconciler already fired this agent in this occupancy (`same-assignee`).
- A **person** assigned in any column owns the card; no run starts. A person moving a card out of a started column is the normal waiting-on-a-person exit.
- In `backlog`, only ownership changes; the card waits. In `finished`/`cancelled`, the card closes and any active run stops.

Columns surface their rules in the board footer (`No rule — nothing fires here` or the assign list), and clicking the footer opens **Rules — <column>**. The board rules editor **Test on an issue** picker runs the same engine on an existing card and shows assignee, moves, label changes, scripts, workflows, notifications, skipped rules, and dispatch outlook. Self-handoff from an active run to another column is accepted; the target column resolves its next owner and the next run starts after the current run settles.

## Verdicts and outcomes

Settled run **outcomes** are exactly four:

| Outcome | Meaning |
| --- | --- |
| `completed` | The run ended normally, regardless of the business result. There is no `success` outcome. |
| `failed` | The run crashed or failed. A rejected review is not `failed`; it is `completed` with a `rejected` verdict. |
| `budget-exhausted` | The run spent its budget (a final report may still be present). |
| `cancelled` | The run was cancelled; rules match it only when `cancelled` is listed explicitly. |

A **verdict** is the business result recorded by the active run with `issue_verdict` (one lowercase token of 1–39 characters: letters, digits, `_`, `-`). One call per run; a later call in the same run replaces the earlier one; a settled run is final. The optional `note` becomes a normal agent comment. The card does not move when a verdict is recorded. `script_settled` and `workflow_settled` outcomes are `completed`, `failed`, `timeout`, `cancelled` and can likewise carry verdict tokens (`script` reads a JSON `verdict` field; `workflow` requires a top-level `verdict` when verdicts are declared).

Trigger filters combine with AND: `outcomes` is required and lists the settled outcomes the rule reacts to; `statusKey` pins the rule to the source column (a pinned rule fires only while the card still sits in that column); `verdicts` lists tokens the run must have recorded; `noVerdict: true` matches a run that recorded none. `verdicts` and `noVerdict` are mutually exclusive. No verdict filter matches any verdict including none. Thus a run which recorded `approved` and then ended `budget-exhausted` matches only rules that list `budget-exhausted` and an unfiltered or `approved` branch; a branch listing only `completed` strands it.

```mermaid
flowchart TD
  Run["Run settles"] --> Outcome{"Outcome listed in rule outcomes?"}
  Outcome -->|"no"| NoMatch["Rule does not match"]
  Outcome -->|"yes"| Source{"Pinned source statusKey matches current column?"}
  Source -->|"no"| NoMatch
  Source -->|"yes"| Verdict{"Verdict filter matches?"}
  Verdict -->|"no"| NoMatch
  Verdict -->|"yes"| Conditions{"All conditions match?"}
  Conditions -->|"no"| NoMatch
  Conditions -->|"yes"| Action{"Rule has set_status or assign?"}
  Action -->|"set_status"| Move["Move card; target column status_entered rules run in the same fire"]
  Action -->|"assign only"| Retry["Retry in place with an assign-only edge"]
  Action -->|"neither"| NoEdge["No flow edge"]
```

A typical review column uses two `completed` edges from the same source column: one with `verdicts: ["approved"]` to Done, one with `verdicts: ["rejected"]` back to the work column (plus a no-verdict branch if runs may finish without a verdict). A crash or budget failure routes to a retry/blocked column or an assign-only retry edge bounded by an `attempts` condition. When no enabled rule matches a settle in the current column (and the run did not move the card), the host posts a `Host notice` comment naming the outcome, column, and fix.

## Declared vs performed

The flow projection is the **declared** model: columns, executors, edges, verdict branches, scripts, workflows, and warnings derived from the board's rules. It does not prove what happened on a particular card. **Performed** behavior is recorded separately:

- The execution journal stores each run with its requested status, agent, rule, outcome, verdict, stop reason, and timestamps. The **Dependency graph** view's card detail **Route** section shows executed runs only (statuses entered without a run are not listed), repeats (`×N`), returns to earlier board order, outcomes, durations, and — with org cost capability — run cost. **Last run** summarizes the most recent settled execution and its verdict.
- `fireTrail` records dispatch attempts on the card (`agentId`, `statusKey`, `ruleId`, `reason: rule|override`, `outcome: fired|queued|thread-busy|failed|suppressed`, optional `reasonCode`, `runId`, `error`, `retryAt`, `at`), including suppressed and queued attempts that never ran. The issue drawer lists entries under **Fires** and offers **Re-run** on the latest failed entry.
- `issue_get` `next.onSettle` lists the settle rules matching the card's current column per outcome (`targetStatusKey` null for assign-only retry), and `next.onStatusEntry` lists rules that would fire on entering the current or chosen status. `scriptRuns` and `workflowRuns` record step outcomes and handling; `ruleTrace` on a move records matched and skipped rules.

Use the dry run and previews to compare declared intent with a card's state: the flow panel's **Dry run on a card**, `issue_move` with `preview=true` (single card, writes nothing), and `board_rule_save` with `preview=true` and an `issueId`. A settled run whose card left the source column during the run (self-handoff) applies no `run_settled` actions; a recorded verdict is kept and the current column's next executor runs.

## Run cap and concurrency

Each board has a default per-column run cap, `maxRunsPerStatus` (default `10`), editable as **Column run cap** in Board settings, and a column may override it (`null`/absent falls back to the board default; a positive integer sets the override) in Column settings **Run cap**. The cap counts terminal agent executions and settled workflow step/gate runs in that column, including cancelled runs; automatic dispatch is suppressed at the cap (`cap-reached`) and explicit actions lift it once. Four concurrency limits — organization, board, column, and agent `maxConcurrentRuns` — queue starts instead of refusing them, ordered by issue priority then arrival with one priority step of aging every 30 minutes. The flow node shows the effective cap (`board default` or `<n> runs per card`), and `issue_get.next.cap` reports `{ maxRunsPerStatus, attempts, reached }`. Full cap and concurrency semantics, including `blockedReason`, capacity details, and overrides, are in [Dispatch and escalation](/work/dispatch/#run-limits).

## Cascade rules

`set_status` actions cascade within one fire: the engine appends a synthetic `status_entered` event for the target column, after which all active rules run against that column's trigger. The cascade stops after **5 transitions** (`cascade-cap`) or when a `set_status` would revisit a status already visited in the fire (`status-repeat`). `stop` halts evaluation of remaining actions and rules for the fire; `issue_get` / previews show `stopped: true`.

When a settle edge moves a card to a started column, that target column's `status_entered` rules run in the same fire, so its executor is chosen immediately and a run can start. A rule's conditions are evaluated before its actions; action side effects apply in array order. An `assign` after an earlier assign in the same fire is `assignment-taken`, and a `set_status` to a missing column is `dead-ref` and skipped. The move itself still persists even when dispatch is blocked by a guard, open blocker, run cap, or gate: those suppress the *run*, not the destination. Moving out of a column cancels an active gate, and archiving/deleting a card cancels gates for that card; interrupted scripts settle failed after restart and unhandled settlements replay through `script_settled` branches. See [Board rules and scripts](/work/rules/) for the rule field contract and [Dispatch and escalation](/work/dispatch/) for what happens after a card lands.
