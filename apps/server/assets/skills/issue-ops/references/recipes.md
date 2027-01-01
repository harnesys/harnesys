# Issue board recipes

> New work uses the unified action tools (`issue`, `issue_write`, `issue_edit`, `issue_dispatch`, `issue_links`, `issue_board`, `issue_board_rules`) in [tools.md](tools.md); the legacy
> tool names in this file remain supported aliases with the same results.

## Recipe: build a flow

Goal: a card travels the board without an agent remembering to move it. Do the steps in order; step 4
is not optional.

1. **Read the board, then add missing columns.** `issue_board_list` returns every column key, category,
   `isEntry` and every rule. Add a column with `board_status` (action `add`):

   ```json
   { "action": "add", "boardId": "<boardId>", "key": "in_review", "label": "In Review", "category": "started" }
   ```

   A column where an agent works is `category: "started"`. `backlog` only holds cards, `finished` and
   `cancelled` close them. One column is `isEntry: true` (the creation column); setting it clears the
   previous one. `board_status` with action `update` changes a column without renaming its key.

2. **Give every started column its executor.** One `status_entered` rule with an `assign` action per
   column that has an executor; resolve `actorId` with `org_directory`:

   ```json
   {
     "boardId": "<boardId>",
     "name": "Coder on In Progress",
     "trigger": { "type": "status_entered", "statusKey": "in_progress" },
     "conditions": [],
     "actions": [{ "type": "assign", "target": { "kind": "actor", "actorId": "<coderActorId>" } }]
   }
   ```

   An agent assignee starts a run on entry; a person assignee only owns the card.

3. **Leave every source column through rules.** One `run_settled` rule per outcome — or per group of
   outcomes that share one target — per source column: `statusKey` = the source column, `outcomes` =
   the outcomes this edge handles, one `set_status` action to the target. One edge is one rule; never
   put two targets in one rule.
   Outcomes that lead to the same target may share a rule (`["failed", "budget-exhausted"]`). One
   target per source column and outcome: two enabled edges that map one outcome to different targets
   produce `ambiguous-edge`, and so does one rule with two `set_status` actions. A global edge (no
   `statusKey`) and a pinned edge on the same outcome are compared as well — a run in the pinned
   column matches both, so differing targets raise the warning. Two edges whose `verdicts` lists are
   disjoint never overlap and stay unambiguous, and so do two edges whose `attempts` conditions are
   complementary on the same scope (`lt N` against `gte N`, or an `eq` value outside the other
   bound) — that pair is how a bounded loop stays warning-free. Every other condition does not clear
   it — the projection reads declared targets, not runtime conditions. An assign-only retry edge is
   exempt: it re-runs the card in place.
   A settle loop (a verdict that returns the card to an earlier stage and brings it back) is
   intended, but it must be bounded: an edge that leaves the loop carries `attempts` (`gte N`, same
   scope as the retry's `lt N`) and moves the card to triage. A loop without such an exit is
   `unbounded-cycle`: the run cap stops it only as `blocked`.
   When the run records a verdict, declare one edge per verdict: `completed` + `verdicts:
   ["approved"]` to one target, `completed` + `verdicts: ["rejected"]` to another. Verdict tokens
   are board data; there is no warning for an undeclared token.

   ```json
   {
     "boardId": "<boardId>",
     "name": "In Progress -> In Review",
     "trigger": { "type": "run_settled", "statusKey": "in_progress", "outcomes": ["completed"] },
     "conditions": [],
     "actions": [{ "type": "set_status", "statusKey": "in_review" }]
   }
   ```

   - `cancelled` fires only when listed; `completed` covers every normal end, whether the recorded
     verdict is positive or negative. `failed`/`budget-exhausted` mean the run crashed or exhausted
     its budget; the verdict is separate and is kept.
   - Retry in place: a `run_settled` rule with the source column's `statusKey` and an `assign`
     action, no `set_status`, an assign-only edge the projection shows as a retry self-loop. It
     starts a run even for the agent that just settled, so the same agent can be retried; the column
     run cap still applies, so bound a repeating retry with an `attempts` condition. A `redispatch`
     action also starts a run for the current or given agent, and lifts the cap once.

4. **Check the graph.** `board_flow_get({ "boardId": "<boardId>" })`. `mode: "flow"` means at least
   one enabled `run_settled` rule carries `set_status`; a board with only an assign-only retry rule,
   or no settle rule, is `manual` and carries no graph warnings (script warnings still apply). `nodes` are the columns, `edges` are the
   settle rules (disabled rules stay listed with `enabled: false`; `toStatusKey` is `null` on a retry
   edge; `verdicts` is `null` when the edge has no verdict filter), `warnings` are the gaps. Fix the
   warnings in this order: `dead-ref`, `global-edge`, `dead-end`, `missing-executor`,
   `missing-outcome`, `ambiguous-edge`, `conflicting-assign`, `unbounded-cycle`.

   | Warning | Meaning | Fix |
   |---|---|---|
   | `dead-ref` | The edge's source column (`fromStatusKey`) or target column (`toStatusKey`) no longer exists on the board, so the engine skips the rule at fire time. | Re-save the rule with existing keys (`board_rule_save` with `ruleId`: `trigger.statusKey` for the source, the `set_status` action for the target), or delete it (`board_rule_delete({ boardId, ruleId, confirm: true })`). |
   | `global-edge` | An enabled edge has no source column (`fromStatusKey: null`), so it applies in every column where the card stayed. Message: `settle rule <ruleId> has no source column (global): it applies to a card in any column — pin it with statusKey to make the transition column-specific`. | Re-save that rule with `trigger.statusKey` = its source column: `board_rule_save({ boardId, ruleId, trigger: { type: "run_settled", statusKey: "<source>", outcomes: [...] } })`. Actions and conditions are kept. |
   | `dead-end` | A started column has an executor but no enabled settle edge of its own and no enabled global edge. Message: `started column <key> assigns an executor but declares no settle edge; when its run finishes the card stays there — add a run_settled rule with set_status or an assign-only retry rule`. A gate column (`gates` non-empty in `board_flow_get`) waits on its gate instead of a run and is exempt. | Add the edge for its outcome (`board_rule_save`, step 3), or make the column `backlog`/`finished` if no run should leave it (`board_status` with action `update`). A person-owned exit is an edge into a `backlog` column assigned to that person: it removes the warning and no run starts there. A `started` column whose exit is a human move keeps the warning. |
   | `missing-executor` | A started column has no enabled `status_entered` assign rule, so a card moved there starts no run. Reported instead of the `dead-end`/`missing-outcome` checks for that column. Message: `started column <key> has no assign rule; a card moved here will not start a run — add a status_entered assign rule`. A gate column (`gates` non-empty) is exempt. | Save the executor rule from step 2 for that column, or make the column `backlog` with `board_status` (action `update`). |
   | `missing-outcome` | The column has an executor and at least one enabled settle edge, but no edge lists some of the four outcomes (`completed`, `failed`, `budget-exhausted`, `cancelled`). Message names the missing outcomes. | Add one rule per missing outcome (`board_rule_save`, step 3), or an edge into a `backlog` column assigned to the person who handles it. An enabled global edge covers every column. A verdict-filtered edge covers an outcome only for runs that recorded one of its verdicts, so the audit can be clear while a verdict-less run strands. A `noVerdict` branch covers it only for runs that recorded no verdict, so a run that recorded one can still strand; pair it with an unfiltered or a verdict branch when both must move. |
   | `ambiguous-edge` | One enabled rule declares several `set_status` targets, or two enabled non-retry edges map one source column and outcome to different targets — a global edge and a pinned edge on the same outcome count, because a run in the pinned column matches both. Two edges whose `verdicts` lists are disjoint never overlap, a `noVerdict` branch overlaps only an unfiltered edge or another no-verdict branch, two edges with complementary `attempts` on the same scope (`lt N` against `gte N`, or an `eq` outside the other bound) never match together, and `has_label` against `has_not_label` on the same `labelId` never match together. The multi-target message ends `keep one set_status per rule`; the competing-targets message ends with the verdict/no-verdict/condition fix guidance. Every other condition does not clear it. | Keep one `set_status` per rule and one target per source and outcome: narrow one edge's `outcomes` (`board_rule_save` with that `ruleId`), add mutually exclusive conditions (`has_label`/`has_not_label` on one label, complementary `attempts`, or disjoint `verdicts`), or delete the extra rule (`board_rule_delete({ boardId, ruleId, confirm: true })`). |
   | `conflicting-assign` | Two or more enabled unconditional `status_entered` assign rules in one column; only the first by `position` decides the executor. Message: `column <key> has <n> unconditional status_entered assign rules; only the first by position decides the executor — remove the extra rules or add conditions`. | Delete the extra rules (`board_rule_delete({ boardId, ruleId, confirm: true })`) or add a condition that separates them (`has_label`, `has_priority`, `attempts`). |
   | `unbounded-cycle` | The `set_status` edges of enabled settle rules form a cycle and no edge leaving it carries an `attempts` condition. The card repeats the loop on every settle until the column run cap suppresses the next run and leaves it `blocked` with `run cap reached`; a gate that rejects for the same reason every time never drains. Message names the cycle and its internal rule ids. | Bound the loop where the same work repeats: keep the loop edge with `attempts` `lt N` and add a second edge on the same trigger and verdict with `attempts` `gte N` to triage; the two are complementary on one scope, so they do not raise `ambiguous-edge`. |

5. **Test with one card.** `issue_create` in the entry column, or move one card in. The card must move
   without any `issue_move` from the agent: a verdict-owning run records `issue_verdict`, comments the
   result, and the platform performs the move. If it does not move, `issue_get` names the gap —
   `next.onSettle` empty for the outcome means no edge, `targetStatusKey: null` on the entry means an
   assign-only retry that keeps the card in place, `reason: completed-awaiting-transition` means no
   `set_status` edge matched (including a verdict filter), `reason: failed-no-rule` means the failure
   outcome is unhandled. You cannot force a crash: an edge for `failed`/`cancelled` is verified through
   the same route with a run that exhausts its budget, or by cancelling a run on purpose, so state which
   outcomes you observed live and which you only declared.

Compact flows (rules not shown are the column executors from step 2):

| Flow | Columns | Edges |
|---|---|---|
| Review loop | `in_progress` (started, Coder), `in_review` (started, Reviewer), `done` (finished) | `completed` `in_progress` -> `in_review`; `completed`+`budget-exhausted`+`verdicts ["rejected"]` `in_review` -> `in_progress`; `completed`+`budget-exhausted`+`verdicts ["approved"]` `in_review` -> `done` (or a merge-gate column) |
| Failure retry | `in_progress` (started, Coder), `blocked` (backlog), `done` | `completed` `in_progress` -> `done`; `failed`+`budget-exhausted` with `attempts status lt 2` -> assign Fixer in `in_progress`, `stop`; the same outcomes with `attempts status gte 2` -> `set_status` `blocked` |
| CRM | `lead` (started, qualification agent), `qualified` (started, closing agent), `won` (finished), `retry` (backlog), `lost` (cancelled) | `completed` `lead` -> `qualified`; `completed`+`budget-exhausted`+`verdicts ["won"]` `qualified` -> `won`; `completed`+`budget-exhausted`+`verdicts ["lost"]` `qualified` -> `lost`; `failed`+`budget-exhausted` `lead` -> `retry` |
| Linear-like | `backlog`, `todo`, `in_progress` (started, Coder), `in_review` (started, Reviewer), `done`, `cancelled` | `completed` `in_progress` -> `in_review`; `cancelled` `in_progress` -> `backlog`; `completed`+`budget-exhausted`+`verdicts ["rejected"]` `in_review` -> `in_progress`; `completed`+`budget-exhausted`+`verdicts ["approved"]` `in_review` -> `done` |
| Human queue | any `backlog` column assigned to a person (an exception, review or triage column), plus a `run_settled` rule with a `notify` action on the outcomes routed there | the edge that routes a card to a person also pushes it: add `notify` (owner, role or unit) to that rule, otherwise the card is only visible on the board |

- Review loop: the reviewer records `rejected` or `approved` and ends; the platform moves the card on
  settle through the matching verdict edge and starts the Coder or lands it in `done`. The reviewer
  does not call `issue_move` when the board declares that edge; with no verdict edge it moves the
  card itself and says why. `failed` is a crash/budget path, not "rejected".
- Failure retry: the retry edge assigns a different agent in the same column, so that agent starts
  immediately; `attempts` counts terminal runs in the current status, so the second failure falls
  through to `blocked`, where a person fixes the cause and moves the card back.
- CRM: `lead` -> `qualified` is the platform's move. The closing run records `won` or `lost`; the
  matching verdict edge moves the card to the won or lost column. Loss is the verdict `lost`, not a
  manual move. `failed`/`budget-exhausted` are run failures, not "deal lost".
- Linear-like: entering `in_progress` or `in_review` assigns the executor and starts the run; the
  reviewer's verdict decides the next column. `todo`/`backlog` never start one, a person or an agent
  moves the card out.

A started column's exit is declarative: `dead-end` and `missing-outcome` report a missing declared
edge on that column, and each settle the gap names posts a notice. A person-owned exit is an edge
into a `backlog` column assigned to that person, which clears the warning and starts no run; a
`started` column whose exit is a human move keeps the warning. A board that never routes `cancelled`
misses that outcome. A verdict edge counts only for the runs that recorded a listed verdict.

## Recipe: dev loop

Stage labels: `dev`, `qa`, `review`.

| Rule | Trigger | Condition | Action |
|---|---|---|---|
| Dispatch Coder | `status_entered` (`in_progress`) | `has_label: dev` | `assign` → Coder actor |
| Coder done → review | `run_settled` (`in_progress`, `completed`) | — | `set_status` → `in_review` |
| Coder crashed → blocked | `run_settled` (`in_progress`, `failed`, `budget-exhausted`) | — | `set_status` → `blocked` (a backlog column) |
| Dispatch QA | `status_entered` (`in_review`) | `has_label: qa` | `assign` → QA actor |
| Review rejected → work | `run_settled` (`in_review`, `completed`, `verdicts: ["rejected"]`) | — | `set_status` → `in_progress` |
| Review approved → done | `run_settled` (`in_review`, `completed`, `verdicts: ["approved"]`) | — | `set_status` → `done` (or the merge-gate column) |
| Notify owner | `status_entered` (`in_review`) | `has_label: review` | `notify` → org-role owner |

Flow: create issues with the matching stage label (one `issues` batch) → move them into the work
column once (one `moves` batch) → the rule assigns and the agent fires → the agent comments the
result → on settle the edge moves the card and the target column's dispatcher starts the next
agent. A Coder run that fails or hits budget lands in `blocked`, a backlog column where no run
starts; a person fixes the cause and moves the card back, which re-enters `in_progress` and
dispatches the Coder.

The reviewer records a verdict and ends: `rejected` sends the card back to `in_progress` and starts
the Coder, `approved` moves it to `done` or to the merge-gate column. The reviewer does not move the
card when those edges exist; with no verdict edge it moves the card itself and says why. A
`run_settled (in_review, failed)` rule is still a crash/budget path, never the review verdict: a
reviewer that comments blocking findings and ends produces `completed` with verdict `rejected`.

## Recipe: setting up automation

1. `label` with action `create` for the stage labels (`dev`, `qa`, `review`).
2. `board_rule_save` per column executor: `status_entered` trigger + condition + `assign`.
3. `board_rule_save` per board edge: `run_settled` trigger with `statusKey` (source column),
   `outcomes`, optional `verdicts`, and a `set_status` action (see Board edges).
4. Verify with `board_flow_get` (mode, edges, warnings) and `issue_get.next.onSettle` on a card
   in each source column before relying on them.

## Recipe: blocked-SLA (status SLA)

Goal: a card parked in `blocked` for more than 4 hours reaches its owner. The platform creates
no default `issue.status_aged` policy — the SLA exists only after you configure it.

Board scope (board author, no org-admin needed):

1. `issue_board_list` — resolve the board id and the exact `blocked` status key; keys are
   board-specific.
2. `board_watchdog_set` `{boardId, statuses: ['blocked'], steps: [{afterMinutes: 240,
   target: {kind: 'assignee'}, action: {kind: 'notify'}}]}`. To hand the card over instead of
   notifying, use `action: {kind: 'assign'}` — in a started column the agent's run starts.
   For a fixed person, target `{kind: 'actor', actorId}`.
3. Verify on a card already sitting in `blocked`: `issue_get` shows `escalation` with the
   policy, `inStatusSince` and the next step time; `issue_escalate` previews the same firing.

Variants:

- Escalate in stages: add a second step, e.g. 240 min notify the assignee, then 480 min
  `assign` the unit lead (`target: {kind: 'assignee-department-lead'}`) — steps fire in order
  while the card stays in `blocked`.
- Several columns share one SLA: put all their keys in one `statuses` set instead of one
  policy per column; the sets of two watchdogs on the same board must not overlap.
- Unit or org scope: the same policy shape lives in org-admin configuration (`issue.status_aged`
  with a `statuses` set); a board watchdog wins over unit and org policies for its board.

## Recipe: await a dispatched run (legacy wait signal is deprecated)

A coordinator that hands work to another agent should not park on it. End the turn after
dispatching and create an automation event subscription on
`platform:issues:execution-settled` with `filters: '{"issueId": "<issueId>"}'` targeted
at this thread: the settlement fire wakes a new run with the full thread history (see the
`automations` skill). The event payload carries the run's `verdict` (the recorded business
result, `null` when the run recorded none) next to `outcome`. The `wait` signal mode below
is deprecated and exists only for runs that already park; it holds the thread and its
queued messages, so new work must not use it.

Legacy `wait({ signal: 'issue:<issueId>' })` semantics:

1. Dispatch as usual (rule fires or explicit assignee) — the executor's run starts.
2. `wait` with `signal: 'issue:<issueId>'` and an optional `timeoutMs` (default 30 min).
   The run parks immediately — no graph edits needed, the `wait` tool is core on a
   top-level run. A sandboxed delegate has no `wait` and cannot park: it must finish
   the turn, and the issue settlement wakes the parent thread.
   The waiting run must not be the issue's own executor: `wait` refuses to park on the
   execution this run owns (it would settle only when the run ends) — finish the turn instead.
3. The run resumes within ~1 s of the executor's run settling (completed, failed or
   cancelled). On timeout it resumes with `timedOut: true`.
4. Read the tool result `{ resumed: true, timedOut, cause }`: `cause: 'signal'` → report the
   issue outcome (`issue_get`); `timedOut: true` with `cause: 'timer'` → the executor is still
   working, report the timeout.

Semantics: "settled" means the issue's latest execution is no longer active
(`reserved`/`active`/`handoff`). A re-dispatch keeps the wait pending; a question the executor
asks (`needs_input`) does not settle; an issue that was never dispatched waits for the timeout.
A board rule with `run_settled` → `wake_agent` resumes parked runs without an explicit wait.

Park only when this run must continue with its own state. When nothing remains until
settlement, end the turn instead: `automation_create` without `addonId`/`kind` — a
subscription on `platform:issues:execution-settled` with `filters: '{"issueId": "<issueId>"}'`
targeted at this thread wakes a new run on settlement (see the `automations` skill).

`issue_get` shows the execution only while it is active — `null` can also mean the run
already finished; check `fireTrail` or the executor thread to distinguish that from
"never dispatched".

Free-form signals are deprecated too: instead of agreeing on a key and parking with
`wait({ signal: key })`, subscribe to the event that actually signals completion (an
add-on trigger, a webhook trigger, or a platform event subscription) and end the turn —
the fire wakes a new run.
