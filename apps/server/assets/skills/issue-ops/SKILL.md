---
name: issue-ops
description: Use when planning work on an issue board, dispatching agents through issues, recording a run verdict, declaring board edges, or configuring board automation rules
when_to_use: "For issue board workflows: reading the dispatch cycle, recording a business result with issue action verdict, declaring a board edge (a run_settled rule that moves the card), wiring column automation with issue_board action rule_save, and running issue-driven agent dispatch"
---

# Issue Board Operations

Reference for issue boards and board automation rules. All the work below runs through seven flat
action-based tools documented in [Tools and batch calls](references/tools.md): `issue`
(get/list/comment/verdict), `issue_write` (create), `issue_edit` (update/move/archive/unarchive),
`issue_dispatch` (assign/escalate/nudge/redispatch), `issue_links` (dependency/attachment),
`issue_board` (boards, columns, flow, labels, sources) and `issue_board_rules` (rules, watchdog).
The legacy standalone `board_*`, `issue_*`, `label` and `source_list` tools remain supported but
are deprecated; prefer the unified actions. If your tool grant lists only the legacy tools, call
them instead — every unified action forwards to the same handler and returns the same result; the
mapping is in [tools.md](references/tools.md#legacy-tool-map).

## How to use this skill

This file is the router: keep the high-value rules below in mind and load a reference with
`load_skill` `{ "name": "issue-ops", "file": "references/<name>.md" }` only when the task needs it:

| File | Contents | Load when |
|---|---|---|
| `references/dispatch-lifecycle.md` | Assignee fields, dispatch cycle rules table, reconciler, run lifecycle and capacity queue, run cap and attempts, why a card is standing, nudge outcomes, move preview, escalation, watchdog/status SLA, worktree binding | Dispatching or troubleshooting a run, reading `issue` action `get` `dispatch`/`reason`/`next`, nudging or redispatching a card, or configuring escalation/watchdogs |
| `references/board-rules-verdicts.md` | Board edges and the edge model, verdicts vs outcomes, script steps, workflow steps, business-workflow-to-board-flow translation | Declaring or fixing `run_settled`/`script_settled`/`workflow_settled` rules, recording `issue` action `verdict`, or mapping a business process to columns |
| `references/board-rule-save.md` | Field-level contract of `issue_board_rules` action `rule_save`: arguments, triggers, conditions, guards, actions, scripts, workflows, preview projection, save/delete flow warnings | Writing or editing a rule with `issue_board_rules` action `rule_save`, checking a field/type/validation error, or reading the preview and save shapes |
| `references/issue-create.md` | Field-level contract of `issue_write` action `create`: single and batch create, JSON dependencies, dates, source/branch/worktree binding, `clientKey` idempotency, results and validation errors | Creating or batch-creating issues, checking a field/JSON/validation error, or reasoning about source binding and retry-safe creates |
| `references/recipes.md` | Recipes: build a flow (warning table, compact flows), dev loop, setting up automation, blocked-SLA, awaiting a dispatched run and its deprecated legacy wait signal | Building a board flow end to end, wiring stage automation or a status SLA, or awaiting a dispatched run |
| `references/tools.md` | The `issue` and `issue_board` action reference: fields, batch call shapes, `rule_save` defaults and the legacy tool map | Choosing an issue action, batching mutations, or checking a tool's fields and result shape |
| `references/unattended-pipeline.md` | Unattended pipelines from a business process: model rules, stage kinds, corrected patterns, acceptance checklist, misfits and translation worksheet | Turning an unattended business process into stages, gates, failure roads and timers |

## Executor handoff

A dispatched run ends by reporting on the card: comment the result, or comment the blocker. Moving
the card is not a required step — on a board that declares a transition, the platform moves it.

- A business result is a verdict, not a card move: call
  `issue { action: "verdict", issueId, verdict, note? }`
  after the work and end the run. The card does not move; a `run_settled` edge filtered with
  `verdicts` moves it on settle. One call per run; a later call in the same run replaces the earlier
  one, and a settled run is final. See [Verdicts](references/board-rules-verdicts.md#verdicts).
- Before the final message, read `issue` action `get` `next.onSettle`. An entry for your outcome means
  a settle rule handles that outcome. `onSettle[].targetStatusKey` is the edge's first `set_status`
  target: when it is not `null` the platform moves the card there on settle and starts the next
  executor, so do not call `issue_edit` action `move`; `null` means the rule only re-assigns and the card
  stays in place. `onSettle[].verdicts` is the rule's verdict filter (`null` = no token filter) and
  `noVerdict` is `true` on the branch for a run that recorded none; an entry whose `verdicts` list
  does not include your run's verdict does not fire, and a `noVerdict` entry fires only when your run
  recorded none. Read the rule from `issue_board` action `list` for its conditions and other actions.
- No settle rule for your outcome (or no rule whose `verdicts` include your verdict): the card stays
  where it is. Comment the result and move it yourself (manual fallback), or escalate. A thread-only
  message is not board-visible: the host posts a `Host notice: Run <runId> ...` comment when the run
  ends without a board-visible handoff.
- A blocker that a person must resolve: comment it. To route failures to another column or a retry,
  declare an edge (see [Board edges](references/board-rules-verdicts.md#board-edges-platform-owned-transitions)) instead of moving
  the card from inside the run.
- Self-handoff while your own run is active: `issue_edit` action `move` to another column is accepted. The
  target column's `status_entered` rules resolve the next owner, the current execution is marked
  `handoff` and the response reports `dispatch.state = "handoff"` with `dispatch.runId = null`.
  The next executor starts only after your run settles: end the turn, do not retry, do not wait.
  `issue_edit` action `move` has no `stopActiveRun` parameter.
- A move that would dispatch another agent while a run is active still returns the active-execution
  conflict. To stop a run on purpose, `issue_dispatch` action `assign` with `stopActiveRun: true` (or move the
  card into a finished/cancelled column, which stops it).
- Moving into a finished or cancelled column keeps its stop behavior: the active run is stopped and
  a `Run stopped` comment is posted; a run moving its own card into a finished column is exempt.

A follow-up issue is not a handoff by itself: name it in a comment on the current card.

## Definition of a ready pipeline

A flow board is ready when each check passes, in this order. Every step names the call and the
condition that closes it.

1. **Columns exist and are categorized.** `issue_board` action `list` reads the keys, categories and
   the entry flag; `issue_board` action `status_add` / `status_update` creates and fixes columns.
   Pass: every column the route needs exists, only columns where an agent works are `started`,
   `backlog`/`finished`/`cancelled` columns hold or close cards, and exactly one column is `isEntry`.
2. **One settle edge per source column and outcome.** `issue_board_rules` action `rule_save` with a
   `run_settled` trigger: `statusKey` = the source column, `outcomes` = the outcomes the edge
   handles, one `set_status` action with one target. Pass: each source column × outcome pair has
   exactly one target and `flow.warnings` shows no `ambiguous-edge`.
3. **Every started column has an executor.** `issue_board_rules` action `rule_save` with a `status_entered`
   trigger on the column and an `assign` action. Pass: `flow.warnings` shows no `missing-executor`.
4. **Every outcome is covered or decided in place.** For each started column, all four outcomes
   appear in an edge, or an assign-only retry edge re-runs the card in that column for the outcome.
   A verdict-filtered edge covers an outcome only for runs that recorded one of its verdicts.
   Pass: `flow.warnings` shows no `missing-outcome` and no `dead-end`, and because a preview of a
   verdict-filtered payload projects only its declared tokens, one preview without `verdicts` shows
   where a run that recorded none lands.
5. **Read `flow.warnings` from every save and delete.** `issue_board_rules` action `rule_save` without
   preview and `issue_board_rules` action `rule_delete` return `{ board, flow: { mode, warnings } }`
   (delete also `deleted: true`); `flow` is the settle graph after the change. Pass: `warnings` is
   empty, or every remaining warning is one no edge can remove, named with its reason.
6. **`issue_board` action `flow_get` agrees.** `issue_board { action: "flow_get", boardId }` returns
   the same audit plus `nodes` and `edges`. Pass: same `mode` and the same warnings, and `edges`
   shows the target and `verdicts` you meant to declare.
7. **Preview on a real card.** `issue_board_rules` action `rule_save` with `preview=true` and an `issueId`
   sitting in the source column. Pass: `matchedRuleIds` includes the rule, `finalStatusKey` is the
   target column, `skippedRules` does not list the rule as disabled or dead-ref, and `dispatch` is
   the outlook you want (`fire` when the target is a started column with an agent executor).
8. **A watchdog or a settlement subscription.** `issue_board_rules` action `watchdog_set` over the columns
   where a card can stall, or `automation_create` without `addonId`/`kind` on
   `platform:issues:execution-settled` targeted at this thread. Pass: a stranded card becomes
   visible without anyone re-reading the board.

Hard rule: a pipeline is not done while any warning is non-empty. Fix the warnings until the list is
empty, and report the final warning list in the hand-off. A `missing-outcome` or `dead-end` warning
on a started column is never cosmetic: the settle it names posts a notice, because no rule moves the
card and no assign-only retry edge holds it. A person-owned exit is an edge into a `backlog` column
assigned to that person — no run starts there, the warning disappears and the person keeps the card;
a `started` column whose exit is a human move keeps the warning. Keep only a warning no edge can
remove, with the reason it is intentional. `mode: "manual"` carries no graph warnings, so the audit
says nothing about steps 2–4 there (script warnings still apply): a manual board moves cards only by
`issue_edit` action `move`.

An empty warning list proves no hole in the graph, not branch coverage. Read `issue_board` action
`flow_get` `nodes[].outcomes`: every started column needs a covering branch in `ruleIds` for each
outcome it can produce, and a gate whose edges are all `verdicts`-filtered needs an `unfiltered` or
`noVerdict` branch, or a run that records nothing or an unlisted token strands. Preview each branch
before calling the pipeline ready.

For the unattended case, where a business process becomes stages, gates, failure roads and timers, see [Unattended pipelines](references/unattended-pipeline.md).

## Common mistakes

| Mistake | Reality |
|---|---|
| Rule references a non-existent label or agent | Rule is skipped as `dead-ref`; a missing/departed assignment or notification target is skipped as `unresolved-target`/`departed-target` |
| Expecting a fire on `finished`/`cancelled` columns | Only the `started` category fires |
| Duplicate `assign` rules on one column | First by `position` wins, later assigns are reported as `assignment-taken` — the winning `ruleId` is recorded on the fireTrail entry and in `ruleTrace` |
| Expecting `position` to be fixed at creation | Order is evaluated at fire time: re-saving a rule with a new `position` changes the winner immediately |
| Re-entering the same status to refire | Engine blocks repeats within one cascade |
| Editing rules or columns with `issue_board` action `update` | It edits board fields only; columns go through `issue_board` actions `status_add`/`status_update`/`status_remove`/`status_reorder`, rules through `issue_board_rules` action `rule_save` |
| One call per issue for a round of moves/comments/updates | Use the batch field (`moves`, `comments`, `updates`, …): one call, per-entry `failed` still reported |
| Nudging again after `thread-busy` | The nudge already retries automatically at `retryAt`; another nudge adds nothing |
| Moving the card when `issue` action `get` `next.onSettle` names a target for the outcome | A non-null `targetStatusKey` is the column the platform moves the card to on settle; do not call `issue_edit` action `move` for it. `null` means an assign-only retry that keeps the card in place |
| Recording a verdict and then moving the card when a verdict edge exists | `issue` action `verdict` records the result; the platform moves the card on settle. Call `issue_edit` action `move` only when the board declares no matching verdict edge |
| Recording a verdict outside the run that owns the card, or after it settled | Typed error: no active run of the caller, another agent's run, or a settled run refuses it. A settled run is final |
| Encoding a rejection as `failed` | `failed` means the run crashed or ran out of budget; the review result is verdict `rejected` on a `completed` run |
| Passing `stopActiveRun` to `issue_edit` action `move` | No such parameter; stop a run with `issue_dispatch` action `assign` (`stopActiveRun: true`) when that is the intent |
| Waiting or retrying after a self-handoff | End the turn: the execution is `handoff`, and the next executor starts only after your run settles |
| Repeating `issue_edit` action `move` after a conflict while another agent's run is active | The conflict is by design; `issue_dispatch` action `assign` with `stopActiveRun` stops the run if that is the intent |
| Declaring a new `run_settled` edge without `statusKey` | It is a global rule and can fire from any column where the card did not move; pin the source column |
| Expecting `issue_edit` action `move` with `preview=true` to move the card | Preview writes nothing; drop `preview` to apply the move |
| Saving a rule and moving on without reading `flow.warnings` | Every save and delete returns the board's settle graph as `flow`; in `flow` mode the pipeline is ready only when `warnings` is empty. Fix the warnings, then say so |
| Shipping a rule that was never previewed | `issue_board_rules` action `rule_save` with `preview=true` and a real card in the source column shows the matched rule, the final column, skipped rules and the dispatch outlook, and writes nothing |
| Writing only a `completed` edge on a column | A crashed or budget-exhausted run then matches nothing, the card stays and a `Host notice` names the uncovered outcome; cover the other outcomes, or add an assign-only retry edge that handles the outcome in place — a `started` column with no rule for an outcome posts the notice on every such settle |
| Leaving a waiting column without a watchdog | A card parked for a person is invisible until someone opens the board; `issue_board_rules` action `watchdog_set` or an `execution-settled` subscription is what makes the wait visible |
| Restating the workflow in both the issue description and the agent instructions | The card carries the work and its acceptance criteria, the agent's instructions carry its role, and the board carries the transitions. Two prose copies of the flow drift, and an agent then follows the stale one |
