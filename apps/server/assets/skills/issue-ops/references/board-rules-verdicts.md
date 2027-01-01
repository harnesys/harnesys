# Board rules, verdicts and steps

> New work uses the unified action tools (`issue`, `issue_write`, `issue_edit`, `issue_dispatch`, `issue_links`, `issue_board`, `issue_board_rules`) in [tools.md](tools.md); the legacy
> tool names in this file remain supported aliases with the same results.

Field-level contract for `board_rule_save` (arguments, triggers, conditions, guards, actions,
scripts, workflows, preview): [board-rule-save.md](board-rule-save.md).

## Board edges (platform-owned transitions)

A board edge is a `run_settled` rule pinned to its source column with a `set_status` action,
optionally filtered by `verdicts`. Declare it once; the platform performs the move on settle and
runs the target column's `status_entered` rules in the same fire. Nodes are columns, edges are
rules — no extra table, no second writer.

Declare one edge:

1. `issue_board_list` — read the exact column keys and existing rules; `issue_get` on a card in the
   source column — read `next.onSettle`.
2. `board_rule_save`:

   ```json
   {
     "boardId": "<boardId>",
     "name": "In review approved -> Done",
     "trigger": {
       "type": "run_settled",
       "statusKey": "in_review",
       "outcomes": ["completed", "budget-exhausted"],
       "verdicts": ["approved"]
     },
     "conditions": [],
     "actions": [{ "type": "set_status", "statusKey": "done" }]
   }
   ```

3. Give the target column its executor: a `status_entered` rule on `done` (or whatever the target
   is) with an `assign` action. The target column's rule runs inside the settle fire; a new agent
   in a started column starts a run. A person assignee lands the card without a run.
4. Verify with `board_flow_get` (`mode: "flow"`, the edge in `edges`, no warnings about that column),
   `board_rule_save preview=true` with an `issueId` sitting in the source column, or
   `issue_get.next.onSettle` on the card.

Rules of the model:

- `statusKey` on the trigger pins the rule to its source column. Omit it and the rule is global: it
  matches in any column where the card did not move during the run (legacy behavior). Pin every new
  edge.
- `verdicts` narrows a settle edge to runs that recorded a listed verdict. Omit it and the edge
  matches any verdict. Outcomes and verdicts are ANDed; a run without a verdict never matches a
  verdict-filtered edge.
- `noVerdict: true` is the branch that catches a run which ended without recording a verdict, the
  silent completion a `verdicts` edge can never move. It does not replace an unfiltered edge, and at
  most one no-verdict branch can target a source column and outcome without ambiguity.
- `set_status` cascades up to 5 transitions and a repeat of an already visited status stops the
  cascade (`status-repeat`). A same-column retry uses an assign-only edge for another agent or a
  `redispatch` action for the same agent, never `set_status`.
- Conditions select which edge wins (`has_label`, `attempts`, …); rules run in ascending `position`
  and the first `assign` wins. Add `stop` when a retry edge must not also run the escalation edge.
- The run cap and open blockers apply to the dispatch the edge produces; the move itself still
  happens.
- Two limits read as a lost run after an edge fires: the reconciler keeps one automatic start per
  occupancy for that agent (`same-assignee` afterwards, so the repeat needs an explicit
  `issue_redispatch`; a settle-edge `assign` still starts a run for the same agent), and the run cap
  counts settled runs in the column for every agent. Both are spelled out in
  Run lifecycle (`references/dispatch-lifecycle.md`).
- Only `started` target columns start runs. A target in `backlog`/`finished`/`cancelled` moves the
  card and stops there.
- An outcome is not a verdict: `failed` means the run crashed or ran out of budget, and a run that
  ends normally is always `completed` whether the agent approved or not. The business result is the
  run's verdict (`issue_verdict`); filter the edge with `verdicts` to branch on it. A verdict is kept
  even when the run then ends `budget-exhausted` (a reviewer can record the verdict and still spend
  its last tokens on the closing report), so a verdict branch lists every outcome that can co-occur:
  `outcomes: ["completed", "budget-exhausted"]` plus `verdicts`. A branch that lists only
  `completed` strands such a run in its review column. A `failed` edge is a crash/budget retry path.
- A manual board (no `set_status` edge) behaves as before: the card moves only when a person or an
  agent calls `issue_move`.

## Verdicts

A verdict is the business result of a run, separate from the settle outcome.

- Record it from the run that owns the card: `issue_verdict { issueId, verdict, note? }`. `verdict`
  is a short lowercase token (`approved`, `rejected`, `won`, `lost`, …); use the token the board
  declares.
- One call per run: a later call in the same run replaces the earlier one, and a settled run cannot
  change. No active run of the caller, another agent's run, or an already settled run returns a
  typed error.
- `note` is optional and is posted as a normal comment. The card does not move.
- Declared tokens live on the board: `run_settled` edges carry `verdicts`. Read them with
  `board_flow_get` (`edges[].verdicts`, `edges[].noVerdict`) or `issue_get.next.onSettle[]`
  (`null` = the rule lists no token; `noVerdict` tells an any-verdict edge from a no-verdict branch);
  after settlement, `issue_get.lastRun.verdict` shows what the last run recorded.
- A `run_settled` rule without a verdict filter matches any verdict, including none; with `verdicts`
  the run must have recorded one of the listed tokens; with `noVerdict: true` it must have recorded
  none. Outcomes and the verdict filter are ANDed. `verdicts` and `noVerdict` are mutually exclusive:
  a rule cannot require a recorded verdict and its absence. `board_flow_get` reports `noVerdict` on
  every edge, and `issue_get.next.onSettle` lists the branch with `noVerdict` even before any run
  recorded anything. A no-verdict branch is disjoint from every verdict branch, and overlaps only an
  unfiltered edge or another no-verdict branch for the same source column and outcome, which is what
  `ambiguous-edge` follows.
- No matching edge: the card stays where it is and `issue_get.reason` explains
  (`completed-awaiting-transition` for a completed run that left the card in place, `failed-no-rule`
  for a failed run nobody handled). Move the card by hand or declare the edge.
- A verdict is not an outcome: a run that fails or is cancelled after recording a verdict keeps it,
  and `failed` never means "rejected".

## Outcomes vs verdicts

`outcomes` are the run's terminal states, and there are exactly four: `completed`, `failed`,
`budget-exhausted`, `cancelled`. A run that ends normally is `completed` whether the agent approved,
rejected or produced nothing; there is no `success` outcome and a board cannot declare one.
`failed` and `budget-exhausted` mean the run crashed or spent its budget, `cancelled` matches only
when a rule lists it.

`verdicts` are business judgements. Only the run that owns the card records one, with
`issue_verdict { issueId, verdict, note? }`; the token is a short lowercase string the board
declares (`approved`, `rejected`, `won`, `lost`, …). A verdict never moves the card: a
`run_settled` edge filtered with `verdicts` moves it on settle, and matches only a run that recorded
one of its tokens. Outcomes and verdicts are ANDed, so `completed` + `verdicts: ["approved"]` means
"ended normally with an approval", and a run that failed after recording `approved` matches the
`failed` edge, not the approved one.

A run that records no verdict never matches a `verdicts` edge, is matched by `noVerdict: true`, and
is matched by an edge with no verdict filter. A rule lists one of the two, never both.

Rule: every started column covers all four outcomes, or states in the same sentence which outcome
it leaves in place and why. A column that covers only `completed` strands every crashed run there.

## Script steps

A `run_script` action runs a command in the card workspace; a `script_settled` trigger branches on
its settle. The controls match the run model, with `timeout` as a distinct script outcome:

- `step` is a lowercase slug (`a-z`, `0-9`, `_`, `-`, max 49 chars) shared by the action and its
  `script_settled` triggers.
- `script` takes `command` (required), `args`, `shell` (`bash` default, `zsh`, `sh`, `powershell`),
  `timeoutS` (1..3600, default 30) and `env` (keys `^[A-Z_][A-Z0-9_]*$`).
- stdin is the board-script JSON document (`kind`, `step`, `phase`, org/board/issue context, issue
  snapshot, `workspace`, `firedAt`); it does not repeat the script's `command` or `args`. With
  declared `verdicts`, stdout must be one JSON object whose `verdict` is one of them; invalid or
  missing output on exit 0 settles `failed`. Exit 0 settles `completed`, non-zero `failed`, timeout
  `timeout`, and a cancelled script `cancelled`. `issue_get.scriptRuns` lists recent step runs with
  status, outcome, verdict, exit code, duration, summary, diagnostics, output tails, `cwd`,
  `matchedRuleId` and `handledAt`, including silent `on_failure` successes; the issue drawer shows
  the same rows. A running gate or unhandled settlement blocks every dispatch path (rule fire,
  reconcile, redispatch/nudge/assign/edit) and records a `blockedReason`: `script gate <step> is
  waiting to run in <status>; wait for it to settle before dispatching` before start, `script gate
  <step> is still running in <status>; wait for it to settle before dispatching` while running,
  `script gate <step> <outcome> is awaiting its script_settled branch; wait for it to settle before
  dispatching` for an unhandled settlement, and `script gate <step> <outcome> has no matching
  script_settled branch; fix the rule or move the card` for a settled failure without a branch. An
  explicit override may bypass a settled failed gate but never a running or unhandled script.
- `phase: "gate"` (default) holds the next dispatch until the script settles; `phase: "effect"` is
  detached and never gates dispatch. `comment` defaults to `always`; `on_failure` comments on
  failed/timeout/cancelled and stays silent on `completed` (or use `never`). Moving the card out of
  the waiting column cancels an active gate; archiving/deleting cancels active scripts for the
  card; graceful shutdown cancels with `server shutdown`. After a restart, interrupted runs settle
  `failed` (`interrupted by a server restart`) and every interrupted or unhandled settlement is
  replayed through `script_settled` branches; stale results from moved/archived cards are ignored.
- `script_settled` accepts required `step` and `outcomes` plus optional `statusKey` (pin it to the
  column where the card waits), optional `verdicts` or `noVerdict: true` (mutually exclusive).
  Give reject, error and timeout branches their own rules; bound repair loops with `attempts`.
- `board_flow_get` lists `scripts` (`step`, `ruleId`, `phase`, `command`, `verdicts`, `statusKey`,
  `branches`) and warns `script-dead-ref` (trigger names a step no enabled `run_script` declares),
  `script-duplicate-step` (two or more enabled rules declare one step), and `script-missing-branch`
  (an enabled gate step has no enabled `script_settled` rule for that step; completion
  re-reconciles, while a failed, timed-out or cancelled gate blocks the card); all script warnings
  appear on `manual` boards too. `board_rule_save preview` may include `scripts`.

Example edges for a lint gate in `doing` that branches to `review` (pass), repairs in place
(`reject`, bounded by `attempts`) or `blocked` (error/timeout):

```json
{ "trigger": { "type": "run_settled", "statusKey": "doing", "outcomes": ["completed"] },
  "actions": [{ "type": "run_script", "step": "lint", "script": { "command": "bun", "args": ["run", "lint:json"] }, "verdicts": ["pass", "reject"], "phase": "gate" }] }
{ "trigger": { "type": "script_settled", "step": "lint", "statusKey": "doing", "outcomes": ["completed"], "verdicts": ["pass"] },
  "actions": [{ "type": "set_status", "statusKey": "review" }] }
{ "trigger": { "type": "script_settled", "step": "lint", "statusKey": "doing", "outcomes": ["completed"], "verdicts": ["reject"] },
  "conditions": [{ "type": "attempts", "scope": "status", "op": "lt", "value": 3 }],
  "actions": [{ "type": "assign", "target": { "kind": "actor", "actorId": "<coderActorId>" } }] }
{ "trigger": { "type": "script_settled", "step": "lint", "statusKey": "doing", "outcomes": ["failed", "timeout"] },
  "actions": [{ "type": "set_status", "statusKey": "blocked" }] }
```

## Workflow steps

A `run_workflow` action starts a published workflow from a card; a `workflow_settled` trigger branches
on its result. Use it to delegate a multi-step agent/script pipeline without moving board logic into
the workflow.

- `step` is a lowercase slug shared by the action and its `workflow_settled` triggers; a step is
  unique per rule (and cannot collide between `run_script` and `run_workflow`).
- `run_workflow { step, workflowId, workflowVersion?, args?, verdicts?, phase?, comment? }` requires a
  published workflow/version (validated on save). Inputs are always `{ issue, args }`: the issue
  snapshot plus the optional JSON `args` object. `workflow_settled` outcomes are `completed`,
  `failed`, `timeout`, `cancelled`; branch on `verdicts` or `noVerdict: true` (mutually exclusive)
  exactly like `script_settled`.
- With declared `verdicts`, the workflow result must have a top-level `verdict` in that list when
  the outcome is `completed`; otherwise the settlement is `failed` with a diagnostic. Keep the
  action verdicts aligned with the workflow `outputSchema`.
- Gates block dispatch with `workflow gate <step> ...` `blockedReason`; a completed gate without a
  branch re-reconciles the card, while failed/timeout/cancelled gates without a branch block it.
  Moving the card out of the column cancels an active gate and stale results are ignored; archiving
  or deleting cancels active workflow steps. Workflow runs are durable: shutdown/restart keeps them
  alive and reconciles unfinished rows.
- `issue_get` returns top-level `workflowRuns` (limit 20; `issue_list` and `IssuePublic` are not
  extended). `board_flow_get` lists `workflows` and adds only `workflow-dead-ref`,
  `workflow-duplicate-step`, `workflow-missing-branch` warnings for new constructs; old boards keep
  identical warnings. `board_rule_save preview` includes `workflows` and evaluates
  `workflow_settled` payloads with `workflowOutcome`/`workflowVerdict`/`workflowStep`.
- A card can also start a workflow directly: `Run workflow` in the issue drawer (or
  `POST /api/orgs/:orgId/issues/:issueId/workflow-runs`) picks a published workflow/version, passes
  JSON arguments plus the issue snapshot, and shows related runs/results on the card.
- Board export is v1 when the board has no workflow constructs and v2 (with embedded published
  workflow snapshots) when it does; import reads both and remaps workflow references via
  `mapping.workflows`, diagnosing missing snapshots/workflows/agents.

## Business workflow to board flow

Translate the process, not the tools: a column is a stage, an edge is the decision that leaves the
stage, a verdict is the judgement that decision reads, and a trigger is what starts work in the
stage.

**Approval or quality review.** Work column (`started`, executor agent) and review column
(`started`, reviewing agent). The work run ends `completed`; a `run_settled` edge pinned to the work
column with `outcomes: ["completed"]` moves the card to review. The reviewer records `approved` or
`rejected` with `issue_verdict` and ends the run; two `completed` edges from the review column, one
filtered `verdicts: ["approved"]` to the done or merge-gate column and one filtered
`verdicts: ["rejected"]` back to the work column, perform both moves. When a person owns the
decision, the review column has no executor and the person moves the card: only an active run can
record a verdict, so a human gate is a move. The reviewing agent does not call `issue_move` while
those edges exist.

**Staged delivery.** Design, build and verify as three `started` columns with one executor each and
one `completed` edge per column to the next; the last edge lands the card in a `finished` column. A
`failed` or `budget-exhausted` run from any stage goes to a backlog column where a person fixes the
cause, or takes an assign-only retry edge to another agent in the same column. Verification is a
stage; when the verifier's judgement decides the next column, it records the verdict and the edge
filters on it. The building agent does not move the card.

**CRM-like stages.** `lead` (`started`, qualification), `qualified` (`started`, closing), `won`
(`finished`), `lost` (`cancelled`), `retry` (`backlog`). The stage run records a stage verdict
(`won`, `lost`, …) and a `completed` edge filtered on it moves the card to the matching column. A
stage that records no verdict uses one unconditional `completed` edge to the next stage. A crashed
run is not a lost deal: `failed`/`budget-exhausted` go to `retry`. No stage agent moves the card
while the edges exist.

**Waiting on a person.** A column that holds a card for a person is `backlog`: no executor, no run,
no flow warning for it. Watch it with `board_watchdog_set` over its key and a `notify` step (the
assignee or the unit lead) so the wait becomes visible; a `set_status` step can move an overdue
card on. Do not give a waiting column an agent executor: the run would start in a column that is
supposed to wait.

For each shape the trigger starts the stage (`status_entered` + `assign`), the edge ends it
(`run_settled` + `set_status`), the verdict selects between edges, and the agent's board actions are
`issue_comment` plus `issue_verdict` when its role owns the judgement.
