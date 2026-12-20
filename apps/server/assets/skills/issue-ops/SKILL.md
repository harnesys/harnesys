---
name: issue-ops
description: Use when planning work on an issue board, dispatching agents through issues, recording a run verdict, declaring board edges, or configuring board automation rules
when_to_use: "For issue board workflows: reading the dispatch cycle, recording a business result with issue_verdict, declaring a board edge (a run_settled rule that moves the card), wiring column automation with board_rule_save, and running issue-driven agent dispatch"
---

# Issue Board Operations

Reference for issue boards and board automation rules. All the work below runs through the tools listed here.

## Assignee fields

`assigneeActorId` is the canonical assignee. People and agents share one actor id space; `assigneeKind`
is `user`, `agent` or `none`. `assigneeAgentId` is kept only as a transitional derived field for agent
assignees and as a deprecated input alias; it is `null` for a person. Read `assignee`/`assigneeKind`
from outputs and send `assigneeActorId`; do not invent agent ids for people. `org_directory` agent rows
carry both ids: use `id` (actor id) for assignment and escalation, and `agentId` for `agents_spawn`,
`agents_update` and `org_agent_owner_set`.

## Executor handoff

A dispatched run ends by reporting on the card: comment the result, or comment the blocker. Moving
the card is not a required step — on a board that declares a transition, the platform moves it.

- A business result is a verdict, not a card move: call `issue_verdict { issueId, verdict, note? }`
  after the work and end the run. The card does not move; a `run_settled` edge filtered with
  `verdicts` moves it on settle. One call per run; a later call in the same run replaces the earlier
  one, and a settled run is final. See [Verdicts](#verdicts).
- Before the final message, read `issue_get.next.onSettle`. An entry for your outcome means a settle
  rule handles that outcome. `onSettle[].targetStatusKey` is the edge's first `set_status` target:
  when it is not `null` the platform moves the card there on settle and starts the next executor, so
  do not call `issue_move`; `null` means the rule only re-assigns and the card stays in place.
  `onSettle[].verdicts` is the rule's verdict filter (`null` = no token filter) and `noVerdict` is
  `true` on the branch for a run that recorded none; an entry whose `verdicts` list does not include
  your run's verdict does not fire, and a `noVerdict` entry fires only when your run recorded none.
  Read the rule from `issue_board_list` for its conditions and other actions.
- No settle rule for your outcome (or no rule whose `verdicts` include your verdict): the card stays
  where it is. Comment the result and move it yourself (manual fallback), or escalate. A thread-only
  message is not board-visible: the host posts a `Host notice: Run <runId> ...` comment when the run
  ends without a board-visible handoff.
- A blocker that a person must resolve: comment it. To route failures to another column or a retry,
  declare an edge (see [Board edges](#board-edges-platform-owned-transitions)) instead of moving
  the card from inside the run.
- Self-handoff while your own run is active: `issue_move` to another column is accepted. The target
  column's `status_entered` rules resolve the next owner, the current execution is marked
  `handoff` and the response reports `dispatch.state = "handoff"` with `dispatch.runId = null`.
  The next executor starts only after your run settles: end the turn, do not retry, do not wait.
  `issue_move` has no `stopActiveRun` parameter.
- A move that would dispatch another agent while a run is active still returns the active-execution
  conflict. To stop a run on purpose, `issue_assign` with `stopActiveRun: true` (or move the card
  into a finished/cancelled column, which stops it).
- Moving into a finished or cancelled column keeps its stop behavior: the active run is stopped and
  a `Run stopped` comment is posted; a run moving its own card into a finished column is exempt.

A follow-up issue is not a handoff by itself: name it in a comment on the current card.

## Dispatch cycle

Rules evaluate on `issue_created`, `status_entered`, `run_settled`, `script_settled` and `workflow_settled` events, in ascending `position` order (ties by creation time, then id — never by creation order alone):

| Aspect | Behavior |
|---|---|
| Trigger | `issue_created`, `status_entered` with a `statusKey`, `run_settled` with required `outcomes` (`completed`/`failed`/`budget-exhausted`/`cancelled`, at least one), `script_settled` with required `step` (matching a `run_script` action step) and `outcomes` (`completed`/`failed`/`timeout`/`cancelled`, at least one), or `workflow_settled` with required `step` (matching a `run_workflow` action step) and the same `outcomes` set. All settled triggers accept optional `statusKey` (the source column for `run_settled`, or the column where the card waits for the script for `script_settled`) and optional `verdicts` (a list of lowercase tokens) or `noVerdict: true`, never both: without a verdict filter the rule matches any verdict, with `verdicts` the run or script must have recorded a listed verdict, with `noVerdict` it must have recorded none; outcomes, `statusKey` and the verdict filter are ANDed. A cancelled run or script matches only when `cancelled` is listed. A pinned settled rule fires only while the card still sits in its source column |
| Conditions | AND of `has_label` / `has_not_label` (labelId), `has_priority` (priority), `has_type` (issueType), `has_open_blockers` (value), `assignee_kind` (user/agent/none), `attempts` (`scope` status/assignee/rule + `op` gte/eq/lt + `value`); all must match |
| `assign` | Assigns `{target: {kind: "actor", actorId} \| {kind: "department-lead", departmentId} \| {kind: "assignee-department-lead"}}`. Allowed on every trigger. On `run_settled`: an `assign` in a started column starts a run immediately, including when it re-assigns the same agent (a retry in place); a rule that carries neither an `assign` nor a `redispatch` action starts no run; a non-started column only changes the owner. Bound a retry in place with an `attempts` condition on the rule. When several matching rules assign, the first one by `position` wins; a later matching rule is reported as `assignment-taken` but its other actions still run. A target that no longer resolves is skipped as `unresolved-target`, `departed-target` or `unsupported-target` and does not consume the assignment. |
| `redispatch` | Starts a run for the current or the given agent (`agentId` optional). As an explicit action it lifts the per-status run cap once; the entry is recorded in `fireTrail` |
| Winning rule | `fireTrail` entries and the active execution carry only the winning `ruleId`; `issue_get` also returns `launchPreview.ruleId` — the rule that assigns this issue in its current status (null only for an explicit assignee no matching rule assigns). Matched and suppressed competitors are not named there: read `ruleTrace` of `issue_move` for `matchedRuleIds` and `skippedRules` |
| `wake_agent` | Resume runs of that agent parked on this issue via `wait` with `signal: 'issue:<id>'`. Deprecated — prefer an event subscription on `platform:issues:execution-settled` |
| `set_status` | Cascades; cap 5 transitions, repeats blocked within one cascade |
| `notify` | Personal inbox notifications to `targets`: `{targetKind:"actor", actorId}`, `{targetKind:"department-lead"\|"department-members", departmentId}`, `{targetKind:"org-role", role:"owner"\|"admin"}`, `{targetKind:"assignee"}`, `{targetKind:"assignee-department-lead"}` or `{targetKind:"author"}`. A target that resolves to nobody is skipped with `unresolved-target`, `departed-target` or `unsupported-target`. |
| `add_label` / `remove_label` | Mutate the issue labels by `labelId` |
| `unassign` | Clear the assignee |
| `stop` | Stop evaluating the remaining rules for this fire |
| `run_workflow` | `{ step, workflowId, workflowVersion?, args?, verdicts?, phase?, comment? }` starts a published workflow with inputs `{ issue, args }`; when `verdicts` are declared the workflow result must expose a top-level matching `verdict` (otherwise settlement fails), `phase: "gate"` (default) suppresses dispatch until `workflow_settled`, `phase: "effect"` is detached, and `comment` is `always`/`on_failure`/`never`. Gate/effect cancellation, restart reconciliation, `blockedReason` (`workflow gate <step> ...`) and settlement idempotency mirror `run_script`; workflow runs are durable across restarts |
| `run_script` | `{ step, script: { command, args?, shell?, timeoutS?, env? }, verdicts?, phase?, comment? }` runs a command in the card workspace. stdin gets the board-script JSON document (card/board/issue context and workspace, not the script command or args); with declared `verdicts`, stdout must be one JSON object whose `verdict` matches one of them (invalid or missing output on exit 0 settles `failed`). Exit 0 = `completed`, non-zero = `failed`, timeout = `timeout`, cancellation = `cancelled`. `phase: "gate"` (default) suppresses the next dispatch until the script settles; `phase: "effect"` is a detached side effect and never gates dispatch. `comment` is `always` (default), `on_failure` (posts unless `completed`) or `never`. Branch on results with `script_settled`; declare `verdicts` and explicit reject/error/timeout branches, and bound repair loops with `attempts` |
| Fire condition | A run fires only when the entered status category is `started` |
| Blockers | Open blockers suppress agent firing on entry to started columns, including an explicit assignee; the move itself is allowed and the result carries `fireSuppressed` naming the open blocker issues. A blocker counts as closed when its card sits in a finished or cancelled column or is archived: a comment or a close on a card still in a started column does not release its dependents |
| Blocker release | Removing the last open blocker wakes the dependent card on the next reconciler pass, seconds later, not instantly: the assigned agent then starts on its own, with no move and no `issue_nudge`. A manual `issue_redispatch` right after answers `Issue already has an active execution`. If the card still does not start, read `issue_get.reason` |
| Override | Explicit `assigneeActorId` on the move (or the deprecated `assigneeAgentId` agent alias) overrides rules for who is assigned; a person never starts a run, and an agent still does not fire while open blockers remain; the result carries `fireSuppressed` with the blocker ids/titles |
| No match | Unassigned + no matching rule = no run |
| Settled without handoff | When a dispatched run settles and the card still sits in the column the run was requested for, the host posts a `Host notice: Run <runId> ...` agent comment. On a board in `flow` mode the settle is classified against the board. No enabled `run_settled` rule matches its column, outcome and verdict: the notice names the outcome and the column, states that the card stays in place and gives the rule fix (a `run_settled` rule pinned to this column with a `set_status` action for that outcome; a global rule also works, but `board_flow_get` reports it as `global-edge`), and it fires regardless of run silence; the same gap shows on that column in `board_flow_get` as `missing-outcome`, `dead-end` or `missing-executor`, depending on the column, and a verdict-filtered edge covers only a run that recorded one of its verdicts, while a `noVerdict` edge covers only a run that recorded none. A matching rule with no `set_status` action (retry, assign, notify, stop) posts no notice: the card stays by design. A matching rule whose `set_status` target column no longer exists posts a notice naming the missing column. When a `set_status` rule matched but the card stayed, the notice says so and points at the rule's conditions and guards; a completed run gets this one only when it was silent (no comment, no card move, no active execution). No notice once an edge or a person moved the card. A `manual` board posts no uncovered notice — even when an assign-only retry rule covers the outcome — and posts the hand-move notice instead, with no rule claim: a failed, budget-exhausted or cancelled run carries its message or closing report plus the cause that the card stays and the board moves cards by hand, and a silent completed run gets the same hand-move wording. A hard budget limit spends one final toolless step on a closing report and the notice carries it. The notice never moves or re-fires the card — read it and act (fix the cause and `issue_nudge`, declare an edge for the outcome, or move the card as a last resort). A card that an edge moved into a started column where no run became active gets the opposite notice: an actionable comment naming the column and the likely cause (no assign rule, run cap reached, open blockers) |
| Settle edge | A `run_settled` rule pinned with `statusKey` = the source column and carrying a `set_status` action is a declared board transition. On settle the platform moves the card; the target column's `status_entered` rules run in the same fire, so its `assign` rule names the next executor. `verdicts` on the trigger narrows the edge to runs that recorded one of those verdicts, and `noVerdict: true` to runs that recorded none. `issue_get.next.onSettle` lists the matching settle rules with `targetStatusKey` (the first `set_status` target; `null` for an assign-only retry in place), `verdicts` (`null` = no token filter), `noVerdict` (`true` on the branch for runs that recorded none) and the assignee each sets; read the rule in `issue_board_list` for its conditions and other actions |
| Stale settle | If the card left its column during the run (self-handoff), the settle applies no rule actions: neither the source column's edge nor a global `run_settled` rule fires. A recorded verdict is kept. The execution is released and the current column's assignee runs next |
| Verdict | A run-scoped business result (`approved`/`rejected`, `won`/`lost`, …) recorded once by the run that owns the card: `issue_verdict { issueId, verdict, note? }`. It does not move the card; `run_settled` edges filtered by `verdicts` do. `failed` is still a crash/budget outcome, never a verdict |

## Reconciler

The reconciler keeps the assigned executor running for a card in a started column. It never moves a
card and never applies a settle edge: a pass only assigns the executor and starts the run.

| Pass trigger | Cards it covers |
|---|---|
| A saved change to the card (status, assignee, labels, fields, dependencies) | that card |
| That card's run settles | that card |
| A board change (columns or rules) | every card in the organization, on the same filter as the background pass |
| A worktree event | cards bound to that source and branch, plus the card bound to the worktree |
| The background pass, about every 30 s | cards in a started column, plus cards marked blocked or waiting for a retry; archived cards are skipped |

A pass re-evaluates, for the card's current column:

- the column's `assign` rule, or the agent already assigned;
- the guards of that rule, `no_open_blockers` included;
- the column run cap (`maxRunsPerStatus`);
- whether this agent already ran in the current occupancy.

It applies only the executor and the start. The `set_status`, label and notification actions of the
same rule do not run from a pass; those belong to the entry and settle paths.

- One active execution per card. A duplicate signal collapses into the pass already running: a change
  that arrives mid-pass schedules exactly one more pass right after that pass, and a change arriving
  during that deferred pass waits for the next background pass (about 30 s).
- A refusal from a pass is never silent: `issue_get.reason` names it (`waiting-blockers`,
  `blocked-by-guard`, `cap-reached`, `capacity`, `same-assignee`).
- A cleared blocker does not start the run instantly. The next pass does, seconds later.
- A busy thread retries about 60 s later, a failed run about 120 s later; a card with a future retry
  is skipped until then.

What it never does:

- start a run for a person;
- start a card in `backlog`;
- revive a finished or cancelled card;
- re-fire the same agent in the same occupancy. That is `same-assignee`; only `issue_redispatch`
  repeats it.

## Run lifecycle

A card runs one execution at a time. `issue_get.dispatch` reports where that execution stands for an
agent assignee: `kind: "agent"` with `state` and `runId`. `kind: "human"` and `kind: "none"` carry no
state.

| `dispatch.state` | Meaning | What to do |
|---|---|---|
| `idle` | An agent owns the card and no run is active: nothing has started in this occupancy, or the last run settled | Read `issue_get.reason`; it names why a start did not happen |
| `queued` | The execution is reserved and the run does not exist yet: the start is being created (fleet placement, run start) | Wait; the start completes on its own |
| `running` | The run is working | Wait for settlement |
| `needs_input` | The run asked a question and stays paused until it is answered | Answer in the thread; the run continues and the card is not settled |
| `waiting` | The run exists but is not working: it waits for a free capacity slot or a place to run, or it is held on a timer or a wait signal | Wait; a capacity wait shows as `reason` `capacity` with the queue position in `detail`, and the run's thread names the other waits |
| `handoff` | The run moved its own card; the next executor starts only after it settles, and `runId` is `null` | End the turn; do not retry, do not wait |
| `blocked` | A guard or the run cap refuses the start, or the assignee agent is inactive or departed | Fix the cause named by `issue_get.reason` |
| `failed` | The last start attempt failed and no run is active: a worktree or launch failure, or a crashed launch | Read the run error, fix the cause, `issue_redispatch` |

A run moves through `queued`, `running`, `needs_input` (a question was asked) and `waiting` (held for
a slot, a place to run, a timer or a signal). The four terminal statuses are `completed`, `failed`,
`cancelled` and `dead_lettered`. A run that is not terminal does not settle the card and does not
count toward `attempts`; `dead_lettered` counts as a failed run.

**Capacity queue.** Four limits gate a start: the organization concurrency limit, the board
`maxConcurrentRuns`, the column `maxConcurrentRuns` and the agent `maxConcurrentRuns`. A run over a
limit is not refused, it is queued, and it starts when a slot frees.

- A run held for a slot reports the blocking scope and its place: `queued: <busy> of <limit> runs busy
  in <scope> <label>, position <n> in the waiting queue`. `issue_get` carries it as `reason` code
  `capacity` while the run waits. Do not nudge; the queue places the run by itself.
- The scope named is the tightest one, the furthest past its limit; a tie goes to the narrower scope
  (`column`, `board`, `agent`, `organization`).
- A slot frees when any run ends, `completed`, `failed` or `cancelled`, and the queue is rescheduled
  then. A run waiting for a slot that leaves the card standing is expected, not a lost run.
- Order is priority, then arrival: an issue run ages one priority step every 30 minutes, so a long
  wait moves it up.

**One execution per card.** While a run is active, a start for another agent is refused with the
active-execution conflict and nothing starts. On your own card, a move to another column is a
handoff and is accepted. To stop a run on purpose, `issue_assign` with `stopActiveRun: true`, or
move the card into a finished or cancelled column. In a preview, `dispatch: waiting` means an
execution for that card is already active (or the same start is still in progress), so the previewed
move starts nothing.

**Two limits that read as a lost run.** The reconciler starts an agent once per occupancy: after
that agent's run settled in this column, it re-fires nothing and `issue_get.reason` reads
`same-assignee`; `issue_redispatch` is the explicit repeat. A settle-edge `assign` is not bound by
that rule: it starts a run even for the same agent, which is how a retry in place works. The run cap
counts settled runs in the column for every agent, not per agent and not active runs, so `attempts`
reaching `maxRunsPerStatus` suppresses every automatic start in that column whatever the assignee; an
explicit action lifts it once.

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
  [Run lifecycle](#run-lifecycle).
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

## Definition of a ready pipeline

A flow board is ready when each check passes, in this order. Every step names the call and the
condition that closes it.

1. **Columns exist and are categorized.** `issue_board_list` reads the keys, categories and the
   entry flag; `board_status_add` / `board_status_update` create and fix columns. Pass: every column
   the route needs exists, only columns where an agent works are `started`, `backlog`/`finished`/
   `cancelled` columns hold or close cards, and exactly one column is `isEntry`.
2. **One settle edge per source column and outcome.** `board_rule_save` with a `run_settled`
   trigger: `statusKey` = the source column, `outcomes` = the outcomes the edge handles, one
   `set_status` action with one target. Pass: each source column × outcome pair has exactly one
   target and `flow.warnings` shows no `ambiguous-edge`.
3. **Every started column has an executor.** `board_rule_save` with a `status_entered` trigger on
   the column and an `assign` action. Pass: `flow.warnings` shows no `missing-executor`.
4. **Every outcome is covered or decided in place.** For each started column, all four outcomes
   appear in an edge, or an assign-only retry edge re-runs the card in that column for the outcome.
   A verdict-filtered edge covers an outcome only for runs that recorded one of its verdicts.
   Pass: `flow.warnings` shows no `missing-outcome` and no `dead-end`, and because a preview of a
   verdict-filtered payload projects only its declared tokens, one preview without `verdicts` shows
   where a run that recorded none lands.
5. **Read `flow.warnings` from every save and delete.** `board_rule_save` without preview and
   `board_rule_delete` return `{ board, flow: { mode, warnings } }` (delete also `deleted: true`);
   `flow` is the settle graph after the change. Pass: `warnings` is empty, or every remaining
   warning is one no edge can remove, named with its reason.
6. **`board_flow_get` agrees.** `board_flow_get({ boardId })` returns the same audit plus `nodes`
   and `edges`. Pass: same `mode` and the same warnings, and `edges` shows the target and `verdicts`
   you meant to declare.
7. **Preview on a real card.** `board_rule_save` with `preview=true` and an `issueId` sitting in the
   source column. Pass: `matchedRuleIds` includes the rule, `finalStatusKey` is the target column,
   `skippedRules` does not list the rule as disabled or dead-ref, and `dispatch` is the outlook you
   want (`fire` when the target is a started column with an agent executor).
8. **A watchdog or a settlement subscription.** `board_watchdog_set` over the columns where a card
   can stall, or `automation_create` without `addonId`/`kind` on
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
`issue_move`.

An empty warning list proves no hole in the graph, not branch coverage. Read `board_flow_get`
`nodes[].outcomes`: every started column needs a covering branch in `ruleIds` for each outcome it can
produce, and a gate whose edges are all `verdicts`-filtered needs an `unfiltered` or `noVerdict`
branch, or a run that records nothing or an unlisted token strands. Preview each branch before
calling the pipeline ready.

For the unattended case, where a business process becomes stages, gates, failure roads and timers, see [Unattended pipelines](references/unattended-pipeline.md).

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

## Recipe: build a flow

Goal: a card travels the board without an agent remembering to move it. Do the steps in order; step 4
is not optional.

1. **Read the board, then add missing columns.** `issue_board_list` returns every column key, category,
   `isEntry` and every rule. Add a column with `board_status_add`:

   ```json
   { "boardId": "<boardId>", "key": "in_review", "label": "In Review", "category": "started" }
   ```

   A column where an agent works is `category: "started"`. `backlog` only holds cards, `finished` and
   `cancelled` close them. One column is `isEntry: true` (the creation column); setting it clears the
   previous one. `board_status_update` changes a column without renaming its key.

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
   | `dead-end` | A started column has an executor but no enabled settle edge of its own and no enabled global edge. Message: `started column <key> assigns an executor but declares no settle edge; when its run finishes the card stays there — add a run_settled rule with set_status or an assign-only retry rule`. | Add the edge for its outcome (`board_rule_save`, step 3), or make the column `backlog`/`finished` if no run should leave it (`board_status_update`). A person-owned exit is an edge into a `backlog` column assigned to that person: it removes the warning and no run starts there. A `started` column whose exit is a human move keeps the warning. |
   | `missing-executor` | A started column has no enabled `status_entered` assign rule, so a card moved there starts no run. Reported instead of the `dead-end`/`missing-outcome` checks for that column. Message: `started column <key> has no assign rule; a card moved here will not start a run — add a status_entered assign rule`. | Save the executor rule from step 2 for that column, or make the column `backlog` with `board_status_update`. |
   | `missing-outcome` | The column has an executor and at least one enabled settle edge, but no edge lists some of the four outcomes (`completed`, `failed`, `budget-exhausted`, `cancelled`). Message names the missing outcomes. | Add one rule per missing outcome (`board_rule_save`, step 3), or an edge into a `backlog` column assigned to the person who handles it. An enabled global edge covers every column. A verdict-filtered edge covers an outcome only for runs that recorded one of its verdicts, so the audit can be clear while a verdict-less run strands. A `noVerdict` branch covers it only for runs that recorded no verdict, so a run that recorded one can still strand; pair it with an unfiltered or a verdict branch when both must move. |
   | `ambiguous-edge` | One enabled rule declares several `set_status` targets, or two enabled non-retry edges map one source column and outcome to different targets — a global edge and a pinned edge on the same outcome count, because a run in the pinned column matches both. Two edges whose `verdicts` lists are disjoint never overlap, a `noVerdict` branch overlaps only an unfiltered edge or another no-verdict branch, and two edges with complementary `attempts` on the same scope (`lt N` against `gte N`, or an `eq` outside the other bound) never match together. The multi-target message ends `keep one set_status per rule`; the competing-targets message ends `keep one target per source, outcome and verdict branch, use disjoint verdicts and at most one no-verdict branch`. Every other condition does not clear it. | Keep one `set_status` per rule and one target per source and outcome: narrow one edge's `outcomes` (`board_rule_save` with that `ruleId`) or delete the extra rule (`board_rule_delete({ boardId, ruleId, confirm: true })`). |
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

## Run cap and attempts

- The `attempts` condition reads terminal-run counters from the execution journal, never `fireTrail`, and never counts in-flight runs. `scope: status` counts runs whose requested status is the card's current status (cancelled counts); `assignee` the same runs under the current assignee; `rule` the terminal runs attributed to that rule.
- Every column has a run cap: the board default `maxRunsPerStatus` (default 10) or a per-column override (`board_status_add` / `board_status_update`, `null` falls back to the board default). When the cap is reached, automatic dispatch is suppressed: the status does not change, `blockedReason` reads `run cap reached: <n> runs in <status>` and a `suppressed` entry lands in `fireTrail`.
- An explicit action lifts the cap once: `issue_redispatch`, `issue_assign` with an explicit actor, a rule `redispatch` action, or a move to another status. An automatic rule `assign` never bypasses the cap.

The `dev` template (the starter board) marks `todo` as `started`, so a rule on Todo starts an agent on entry. `simple` and `blank` use different keys; read `issue_board_list` before wiring rules.

## Why a card is standing

`issue_get.reason` is a closed code plus a human `detail`; `issue_list` rows may carry the same code. The first matching code wins, in this order: `done`, `capacity`, `running`, `status-not-started`, `cap-reached`, `waiting-blockers`, `blocked-by-guard`, `assignee-is-human`, `completed-awaiting-transition`, `failed-no-rule`, `no-rule-matched`, `same-assignee`.

| Code | Meaning | What to do |
|---|---|---|
| `done` | Archived, closed, or in a terminal (`finished`/`cancelled`) status | Nothing; a finished run in a working status is never `done` |
| `capacity` | The last dispatch was deferred by a run concurrency limit; `detail` names the blocking scope and queue position | Wait; the queued run starts when a slot frees. Do not nudge |
| `running` | A run is active right now | Wait for settlement (or subscribe to `platform:issues:execution-settled`) |
| `status-not-started` | The card sits in a `backlog` column | Move it to a `started` column |
| `cap-reached` | The status used its terminal-run cap | Use an explicit action once (`issue_redispatch`, `issue_assign` with an actor, a rule `redispatch`, or a move), or raise/clear the cap |
| `waiting-blockers` | An open `blocks` dependency suppresses firing | Close the blocker by moving its card into a finished or cancelled column or by archiving it (a comment or a close on a card still in a started column does not release it), or unlink a wrong dependency. The dependent card wakes on the next pass, seconds later, so re-read `issue_get.reason` before changing anything else |
| `blocked-by-guard` | A status guard refuses the run; `detail` names them | Fix the guarded field (labels, assignee, source, worktree) |
| `assignee-is-human` | A person owns the card; a person never runs | Assign an agent actor if the work needs a run |
| `completed-awaiting-transition` | The last run in this occupancy completed and the card has not left the status (no `set_status` edge matched, including a `verdicts` or `noVerdict` filter) | Comment the result and move the card, or declare an edge (`board_rule_save`, `statusKey` = this column, with `verdicts` when the rule is verdict-specific, or `noVerdict: true` when it must catch a completion that recorded none) |
| `failed-no-rule` | The run failed or hit budget and no rule matched the outcome | Read the run result, fix the cause and `issue_redispatch`, or add a `run_settled` rule with that outcome, pinned to this column |
| `no-rule-matched` | No rule assigns an executor in this occupancy and no explicit assignee | Assign an actor, or save a rule for this status |
| `same-assignee` | The current occupancy already ran for this agent and the reconciler does not re-fire it | `issue_redispatch` for an explicit repeat; a settle-edge `assign` to the same agent still starts a run |

`blockedReason` is longer free text for the same situation; `issue_get.next` shows what would fire on settlement or status entry, so the code and the next step can be reported together.

`issue_list` rows also carry their outgoing dependency edges as `dependencies` when the card has any (`dependsOnIssueId`, `type` `blocks`/`relates`/`duplicate`, `createdAt`), so one list call over a board returns the whole dependency graph — who blocks whom and which cards relate or duplicate — without a per-card `issue_get`. A card waiting on `waiting-blockers` names its blocker through that edge.

## Nudge outcomes

`issue_nudge` never throws for a busy card; it returns `{ issue, outcome, retryAt, message }`:

| Outcome | Meaning | Action |
|---|---|---|
| `fired` | A fresh run started; the issue dispatch is active | none |
| `queued` | A run was accepted and queued for a capacity slot; `message` carries the queued line with the blocked scope and position | do not nudge again; the run starts when a slot frees |
| `thread-busy` | The issue thread already runs a turn; the nudge retries automatically at `retryAt` | do not nudge again before `retryAt` |
| `waiting` | An execution is already active (including a `handoff` execution whose run has not settled), so nothing was assigned or dispatched | wait for the active run to settle |
| `failed` | Nothing started; `message` names the guard, worktree, handoff or launch failure | fix the cause, then `issue_redispatch` or move |

A batch returns `{ fired, deferred, failed, results, errors }`; `thread-busy`, `waiting` and `queued`
count as `deferred` and never as `fired`. `errors` lists calls that threw, while outcome `failed`
entries stay in `results` and count toward `failed`. Deferred outcomes are already retried or in
progress: do not loop on `issue_nudge` or `issue_redispatch` while one applies.

## Move preview

`issue_move` with `preview=true` requires one `issueId` and `to` (no `moves`) and writes nothing: no
move, no comment, no execution, no worktree and no notification. It runs the same status rule
engine and dispatch preflight as a real move and returns the board rule preview: `targetStatusKey`,
`finalStatusKey`, resolved `assignee`/`executionProfileId`, label changes, notifications, `ruleTrace`
and `dispatch`. `dispatch` is `fire` (an agent run would start), `waiting` (an execution is already
active or the same dispatch is in progress), `blocked` (open blockers, a guard, a worktree/handoff
block or no runnable worktree) or `none` (no agent is assigned in the landed status). Use it before
a risky move to see who would be assigned and whether a run would start.

When the previewed move is the active run's own card (self-handoff), `dispatch` is `waiting`: at
runtime the move is accepted, the execution is marked `handoff`, and the next run starts only after
the current run settles. Preview evaluates the target column, not settle edges — those fire on run
settlement.

`board_rule_save` with `preview=true` and `issueId` runs the same engine on the payload as it would
be saved (merged with the existing rule when `ruleId` is passed) and returns: `matchedRuleIds` (rules
whose trigger and conditions matched; empty when the previewed rule did not match), `skippedRules`
(disabled, dead-ref, assignment-taken rules with reasons), `finalStatusKey` (after cascade),
`assignee` (actor the winning assign would set; null when none or unresolved),
`addLabelIds`/`removeLabelIds`/`unassign` (label and ownership effects), `notifications` (resolved
recipients and text) and `dispatch` (`fire|waiting|blocked|none`). A resolved gate script reports
`waiting` even without an assignee; an already blocking gate in the card's current column reports
`blocked` even when the payload itself has a gate script; previewing a move to another column
ignores the old column's gate; `none` means no agent would be assigned. An unsaved rule is
identified in `matchedRuleIds` and `scripts[].ruleId` by the stable preview-only id
`00000000-0000-4000-8000-000000000000` (top-level `ruleId` stays null). A verdict-filtered payload
is evaluated once per outcome × verdict in one projection, so branches that cannot co-occur at
runtime may both appear; `matchedRuleIds` for the previewed rule is exact.

`issue_move` returns `ruleTrace`: `ruleId` is the rule that assigned this move (null when an explicit
assignee decided it); `matchedRuleIds` are rules whose trigger and conditions matched; `skippedRules`
names disabled, dead-ref (missing label, agent or status), assignment-taken (an earlier rule already
decided the assignee; its other actions still applied), unresolved-target, departed-target or
unsupported-target rules. A rule missing from `ruleTrace` did not match the trigger or conditions.

## Escalation

Escalation is level-triggered, not timer-driven: a policy per event (`issue.unassigned`,
`issue.stalled`, `issue.overdue`) defines steps with an `afterMinutes` offset from the current
anchor (last activity), a target and a `notify`, `assign` or `set_status` action. Each step fires
once per anchor; new activity or reassignment re-arms the subject. The fourth issue event,
`issue.status_aged`, anchors on status entry instead of last activity and is covered in
[Watchdog / status SLA](#watchdog--status-sla).

`issue_escalate` previews by default and never fires. It returns the winning policy, event,
anchor, next step, resolved targets and an actionable `reason`. To fire the first pending step,
pass `fire=true` together with `confirm=true` (or `confirm=true` alone); `fire` without `confirm`
is refused. `advance=true` with `confirm=true` skips a blocked step on explicit request; the skipped
step is audited as `manual-skip`, and `advance` never skips a claimed/in-flight step. Firing uses
the same claim path as the scheduled sweep, so it is safe under
concurrency. If the sweep already holds the planned step, or a step you asked `advance` to skip,
the call returns a retryable `ESCALATION_STEP_IN_FLIGHT` conflict (`retry`/`reassign`) and nothing
fires; `advance` never skips in-flight steps. When no step is pending, the result is
`{ reason, options }` with `fired: false`: reassign with `issue_assign` or wait for new activity
instead of retrying blindly. `event` is a manual override (`issue.unassigned` / `issue.stalled` /
`issue.overdue`) and must apply to the issue; an inapplicable override is rejected.

## Watchdog / status SLA

The watchdog is an `issue.status_aged` escalation policy: it fires when an open card sits in any
of the watched statuses longer than a step allows. The anchor is `statusEnteredAt` — the moment
the card entered its current status — so comments and edits do not reset the SLA. A card with no
recorded entry time never ages. With open `blocks` blockers the card is waiting, not stuck: it is
not a subject while any blocker is open, and its anchor restarts at the moment the last blocker
closed (`closedAt` or archive time) when that is later than the status entry, so the wait does not
count toward the SLA.

- Where policies live: the board author creates and edits board-scope watchdogs with
  `board_watchdog_set`; unit- and org-scope `issue.status_aged` policies are org-admin
  configuration. For one card the applicable policy is picked by priority board → unit → org,
  without stacking: only the most specific policy applies and its steps fire.
- Status set: `statuses` lists the watched status keys, one or more. Within one scope (board,
  unit or org) the sets must not overlap: a save that overlaps another policy's set is refused
  and names the conflicting policy id. One policy carries one SLA ladder for its whole set;
  a single status in the set is the common case.
- Steps: 1–10 ordered `{afterMinutes, target, action}` counted from the status entry. Actions:
  `notify` fans out (cap 50); `assign` needs exactly one active actor and launches the agent
  when the card sits in a started column; `set_status` (with `statusKey`) moves the card through
  the normal status flow.
- Edit semantics: omit `policyId` to create; pass `policyId` to edit the existing watchdog of
  the same board. An edit replaces the whole step list and resets `effectiveFrom` to now: cards
  already sitting in a watched status stop being scheduled until they re-enter a status — there
  is no backfill.
- Check state: `issue_get` returns `escalation` for open cards — the applicable policy (name,
  scope, statuses), `inStatusSince` (the effective SLA anchor: status entry, or the last blocker
  close when that is later) and the next step (`position`, `afterMinutes`, `nextStepAt`, measured
  from that anchor). It is `null` when the card is closed or archived, has no status entry time,
  has an open `blocks` blocker, or no policy applies. `escalation.inStatusSince` is the SLA
  anchor (status entry, or the last blocker close when later); the card's own `issue.inStatusSince`
  stays the status entry, so read the next step time from `escalation`, not from the card.
  The sweep ticks every 30 seconds, so a step fires up to ~30 s after its `nextStepAt` threshold. `lastEscalation` shows the most recent watchdog event recorded for the card even after
  the step moved it out of a watched column, so a triage agent can tell a watchdog move from a
  rule move. `issue_escalate` previews the same firing and reports `issue.status_aged` with
  `inStatusSince`.

## Worktree binding

- Issues bind a `sourcePath` (absolute repo root from `source_list`) plus a `branch`.
- `worktreeOnStatus` on a column auto-creates a worktree on entering that status if the branch has none active.
- A run on a branch without a worktree creates it automatically and is held until the worktree is ready.

## Tools

| Tool | Purpose |
|---|---|
| `board_create` | Create a board with columns/statuses; optional board-default run cap `maxRunsPerStatus` (default 10) |
| `board_update` | Edit board fields (name/description/color/icon and the board-default run cap `maxRunsPerStatus`); not columns or rules |
| `board_unit_set` | Set or clear the board owning unit (`departmentId`, `null` clears); escalation starts there, so resolve the unit id via `org_directory` |
| `board_status_add` | Add a column (permanent `key`, `label`, `category`, optional `order`/`color`/`isEntry`/`maxRunsPerStatus` run-cap override); only `started` columns fire agents |
| `board_status_update` | Edit a column's `label`/`category`/`order`/`color`/`isEntry`/`maxRunsPerStatus` (`null` = board default); the key is immutable |
| `board_status_remove` | Delete an empty column (irreversible, pass `confirm=true`); move its issues out first |
| `board_status_reorder` | Set the column order from the full list of status keys |
| `board_archive` | Archive a board (hidden from the active list) or restore it with `archived=false`; issues, columns and rules stay |
| `board_delete` | Delete a board (irreversible, pass `confirm=true`) |
| `board_rule_save` | Create or update a column automation rule; a `run_settled` trigger with `statusKey` (source column) plus a `set_status` action declares a board edge, and `run_script` actions + `script_settled` triggers gate or branch on script steps (see Script steps). `verdicts` (optional list of lowercase tokens) narrows a `run_settled` rule to runs that recorded one of those verdicts, while `noVerdict: true` targets runs that recorded none (the two are mutually exclusive); without either the rule matches any verdict. `preview=true` + `issueId` evaluates the rule payload against that card with the real fire engine (matched/skipped, final status after cascade, assignee, labels, notifications, `dispatch` outlook: `waiting` for a gate script, `blocked` for an active gate in the current column, `none` without a target) and writes nothing; a verdict-filtered payload is evaluated once per outcome × verdict in one projection, so branches that cannot co-occur in a single run may both appear, while `matchedRuleIds` for the previewed rule is exact. An unsaved preview rule uses the stable preview-only id `00000000-0000-4000-8000-000000000000` in `matchedRuleIds`/`scripts[].ruleId` (top-level `ruleId` stays null). A save without `preview` returns `{ board, flow }`: `flow.mode` is `flow` or `manual`, and in `flow` mode the pipeline is ready only when `flow.warnings` is empty |
| `board_rule_delete` | Delete a rule (irreversible, pass `confirm=true`); returns `{ deleted: true, board, flow }` — the same settle-graph audit a save returns |
| `board_flow_get` | Read-only projection of one board, derived from the board list on every call (nothing stored). `mode` is `flow` when at least one enabled `run_settled` rule carries `set_status`, else `manual` (no graph warnings but script warnings still apply; cards move only by `issue_move`); `nodes` are columns (`statusKey`, `label`, `category`, `entry`, `maxRunsPerStatus`, `maxConcurrentRuns`, `assignTarget` = first enabled `status_entered` assign target, `outcomes` = one entry per settled outcome `{ outcome, ruleIds, unfiltered, noVerdict, verdicts }`: `ruleIds` lists the enabled edges covering that outcome in that column, a global edge counting for every column, `unfiltered` is `true` when one of them matches any verdict, `noVerdict` when one matches a run that recorded none, and `verdicts` is the union of their declared tokens; a column that cannot start a run carries all four entries with empty `ruleIds` and `false`/`[]`); `edges` are all `run_settled` rules that move or re-run a card, disabled ones with `enabled: false`, one edge per `set_status` target plus one retry edge per assign-only rule (`fromStatusKey: null` = global legacy edge; `toStatusKey: null` exactly on a retry edge; `verdicts` is `null` when the edge has no verdict filter, otherwise the declared tokens; `noVerdict` is `true` on a branch for runs that recorded none); `scripts` lists `run_script` steps (`step`, `ruleId`, `enabled`, `phase`, `command`, `verdicts`, `statusKey`, and `branches` for matching `script_settled` rules); `workflows` lists `run_workflow` steps (`step`, `ruleId`, `enabled`, `phase`, `workflowId`, `workflowVersion`, `workflowName?`, `verdicts`, `statusKey`, and `branches` for matching `workflow_settled` rules); `warnings`: graph warnings only in `flow` mode — `dead-ref` (an edge's source or target column no longer exists, so the engine skips it at fire time), `global-edge`, `ambiguous-edge` (a global edge and a pinned edge on one outcome count as competing), `dead-end`, `missing-executor`, `missing-outcome`, `conflicting-assign`, `unbounded-cycle` — plus script warnings on every board: `script-dead-ref` (a `script_settled` step no enabled `run_script` declares), `script-duplicate-step` (two or more enabled `run_script` rules declare one step), `script-missing-branch` (an enabled gate step has no enabled `script_settled` rule; completion re-reconciles, failure/timeout/cancellation blocks), plus workflow warnings only for new constructs (`workflow-dead-ref`, `workflow-duplicate-step`, `workflow-missing-branch`) |
| `board_watchdog_set` | Create or update the board watchdog — a board-scope `issue.status_aged` policy over a set of columns; an edit replaces the steps and re-arms future subjects (see Watchdog / status SLA) |
| `issue_board_list` | List boards with columns (per-column `maxRunsPerStatus` override and current per-column `attempts`), board-default run cap, owning unit (`departmentId`) and rules |
| `issue_create` | Create an issue with labels/assignee; `assigneeActorId` is canonical, `assigneeAgentId` is a deprecated agent alias; `sourcePath` binds the repository every run starts in — omitted means the organization default source and the result carries a `warning` when connected repositories exist; `clientKey` makes a create retry-safe (a repeat returns the existing card with `created:false` and fires nothing); `compact=true` returns `{ id, title, statusKey, created:false?, fireSuppressed?, warning? }` (batch items shrink too) |
| `issue_move` | Move an issue to a status (may fire rules; the result carries `ruleTrace` with the winning `ruleId`, matched rules and skipped reasons). A move by the card's own active run is a self-handoff: accepted, the target column resolves the next owner, the response reports `dispatch.state = "handoff"` (`dispatch.runId = null`) and the next run starts only after that run settles; there is no `stopActiveRun` parameter, and a move that would dispatch another agent while a run is active returns the active-execution conflict. On a board with a declared edge for the current column the platform moves the card on settle — `issue_move` is the manual exception. Moving into a finished/cancelled status stops the active run and posts a `Run stopped` comment (a run moving its own card into a finished status is exempt; a cancelled status stops it too); optional `assigneeActorId` or deprecated `assigneeAgentId` override; moving out of a column waiting on a gate cancels that active gate (branch result is stale). `preview=true` (single issue only) returns the rule/dispatch preview and writes nothing; a blocking gate in the current column previews `blocked`, a resolved gate script or self-handoff `waiting` |
| `issue_update` | Edit title/description/labels/assignee (`assigneeActorId`; `assigneeAgentId` alias). Changing assignee in a started column may start a run unless a running/unhandled script gate blocks it with `blockedReason`; it may bypass a settled failed gate but not a running/unhandled script |
| `issue_assign` | Assign an actor, unit lead or the assignee unit lead; returns the resolved assignee and dispatch state; `stopActiveRun` must be explicit when replacing an active run. Assigning an agent in a started column is explicit and may bypass a settled failed script gate, while a running/unhandled gate blocks with `blockedReason` |
| `issue_escalate` | Preview the applicable policy and next step; fires only with `confirm=true` (`fire=true` requires it); a claimed/in-flight step returns a retryable `ESCALATION_STEP_IN_FLIGHT` conflict and `advance` never skips it; a no-pending-step result names the reason and offers reassignment |
| `issue_archive` | Hide finished issues from the board without deleting them; `archived=false` restores. Archiving cancels active scripts and workflow steps for the card (`script cancelled: issue archived` / workflow cancelled) and returns the current snapshot after cancellation; restoring never replays an old result |
| `issue_nudge` | Re-fire the assignee and report `outcome` (`fired`/`queued`/`thread-busy`/`waiting`/`failed`); a guard-blocked card returns `failed` with the reason; a running/unhandled script gate returns `failed` with its `blockedReason`, while a settled failed script gate can be bypassed by nudge (as by `issue_redispatch`); the run cap applies (nudge is not a cap lift) |
| `issue_redispatch` | Retry dispatch on a started-status card without moving it; as an explicit action it lifts the per-status run cap once. It may bypass a settled failed script gate but a running/unhandled gate still returns the card blocked with `blockedReason` (even without an assignee) |
| `issue_get` | Read one issue; includes top-level `scriptRuns` (recent run_script step runs with status, outcome, verdict, exit code, duration, summary, diagnostics, output tails, cwd, `matchedRuleId` and `handledAt`), `workflowRuns` (recent card/rule workflow runs with workflowId/version/name, runId, phase, status, outcome, verdict, result, error, `matchedRuleId` and `handledAt`; limit 20) and `blockedReason` (script or workflow gate waiting/running/awaiting/no-branch detail). `assignee` is `{id, kind, displayName}` (`assigneeAgentId` is a derived compatibility alias), `dispatch` is explicit (`agent`/`human`/`none`) and its agent state is `queued`/`running`/`needs_input`/`waiting`/`handoff`/`blocked`/`failed`/`idle` with `runId` (`handoff` means the active run moved the card and the next run waits for settle; `runId` is null). Run history: `attemptsByStatus` and `attemptsByAssignee` (terminal-run counts keyed by status and assignee), `lastRun` (latest settled execution with `outcome`, `stopReason`, `verdict` or null), `inStatusSince` (status-entry anchor). Also `clientKey` (board idempotency key or null), `escalation` (applicable `issue.status_aged` watchdog with policy, statuses, next step position/time, measured from the effective SLA anchor — status entry or last blocker close when later — and null while open blockers), `lastEscalation` (most recent watchdog event: policyName, stepPosition, actionKind, detail, claimedAt, finishedAt), `fireTrail` entries (`{agentId, statusKey, ruleId?, reason: rule|override, outcome, reasonCode?, runId?, error?, retryAt?, at}`; `queued` carries reasonCode `capacity` and its runId, followed by `fired` for the real start), `launchPreview.ruleId` (rule that assigns the issue in its current status; null only for an explicit assignee), and `reason` (closed inactivity code). `next` projects the current state: `onSettle` lists the settle rules matching the card's current column per outcome (`targetStatusKey` = the rule's first `set_status` target, null when the rule only re-assigns in place; `verdicts` = the verdict filter or null, `noVerdict` = true on a branch for runs that recorded none; and the assignee each would set; read the rule in `issue_board_list` for its conditions and other actions; a pinned edge applies only to its source column, and a card moved mid-run does not fire another column's edges); `onStatusEntry` (for the current status, or a chosen one via `statusKey`) with `onStatusEntryStatusKey`; `watchdog`, `cap` (effective per-status run limit and current attempts) and the current `reason` |
| `issue_verdict` | Record the business result of the caller's current run: `{ issueId, verdict, note? }`. `verdict` is a short lowercase token (`approved`/`rejected`, `won`/`lost`, …); one call per run (a later call in the same run replaces it, a settled run cannot change). `note` is optional and is posted as a normal comment. The card does not move — `run_settled` edges filtered by `verdicts` move it on settle. Only the run working on the card can record it: no active run of the caller, another agent's run, or an already settled run returns a typed error |
| `issue_list` | List or filter issues by `assigneeActorId`/`assigneeKind`; `assigneeAgentId` is a deprecated alias; archived issues need `includeArchived=true`; rows may carry `reason` (why the card stands), `inStatusSince`, `lastRun` (latest settled execution with `outcome`/`stopReason`/`verdict`), and their outgoing `dependencies` (`dependsOnIssueId` + `type` `blocks`/`relates`/`duplicate`) |
| `issue_comment` | Add a comment |
| `issue_dependency` | Manage blockers/dependencies |
| `issue_attachment_add` | Attach a file |
| `label_list` | List labels (resolve `labelId` for rules) |
| `label_create` | Create a label |
| `label_delete` | Delete a label |

## Batch calls

Every issue mutation tool except `issue_verdict` takes a batch field, and one batched call is cheaper
than the same number of single calls (fewer turns, one result to read):

| Tool | Batch field | Result |
|---|---|---|
| `issue_create` | `issues` | `{ created, duplicates, issues, failed }` |
| `issue_move` | `moves` | `{ moved, failed, suppressed, moves }` |
| `issue_update` | `updates` | `{ updated, failed }` |
| `issue_archive` | `issueIds` | `{ updated, failed }` |
| `issue_comment` | `comments` | `{ commented, failed }` |
| `issue_dependency` | `links` | `{ linked, failed }` |
| `issue_nudge` | `issueIds` | `{ fired, deferred, failed, results, errors }` |
| `issue_attachment_add` | `attachments` | `{ attached, failed }` |
| `label_create` | `labels` | `{ created, labels, failed }` |
| `label_delete` | `labelIds` | `{ deleted, failed }` |

Entries apply in order; a failed entry never blocks the others and is reported per entry. The
single form and the batch form are mutually exclusive in one call. `issue_verdict` (one per run),
`issue_redispatch`, the `board_*` tools and reads have no batch form.

`board_rule_save` defaults:

- Create (no `ruleId`): appends at last `position`, `enabled: true`; `trigger` and `actions` are required.
- Update with `ruleId`: every omitted field keeps its current value (`trigger`, `conditions`, `guards`, `actions`, `name`, `position`, `enabled`), so `ruleId` + `position` alone is a valid reorder.
- `ruleId` must exist on that board; unknown ids fail instead of creating.
- Resolve `labelId` via `label_list`; actor ids via `org_directory`; status keys via `issue_board_list`.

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

1. `label_create` for the stage labels (`dev`, `qa`, `review`).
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

Free-form signals are deprecated too: instead of agreeing on a key, parking with
`wait({ signal: key })` and calling `signal_fire({ key })`, subscribe to the event that
actually signals completion (an add-on trigger, a webhook trigger, or a platform event
subscription) and end the turn — the fire wakes a new run.

## Common mistakes

| Mistake | Reality |
|---|---|
| Rule references a non-existent label or agent | Rule is skipped as `dead-ref`; a missing/departed assignment or notification target is skipped as `unresolved-target`/`departed-target` |
| Expecting a fire on `finished`/`cancelled` columns | Only the `started` category fires |
| Duplicate `assign` rules on one column | First by `position` wins, later assigns are reported as `assignment-taken` — the winning `ruleId` is recorded on the fireTrail entry and in `ruleTrace` |
| Expecting `position` to be fixed at creation | Order is evaluated at fire time: re-saving a rule with a new `position` changes the winner immediately |
| Re-entering the same status to refire | Engine blocks repeats within one cascade |
| Editing rules or columns with `board_update` | It edits board fields only; columns go through `board_status_*`, rules through `board_rule_save` |
| One call per issue for a round of moves/comments/updates | Use the batch field (`moves`, `comments`, `updates`, …): one call, per-entry `failed` still reported |
| Nudging again after `thread-busy` | The nudge already retries automatically at `retryAt`; another nudge adds nothing |
| Moving the card when `issue_get.next.onSettle` names a target for the outcome | A non-null `targetStatusKey` is the column the platform moves the card to on settle; do not call `issue_move` for it. `null` means an assign-only retry that keeps the card in place |
| Recording a verdict and then moving the card when a verdict edge exists | `issue_verdict` records the result; the platform moves the card on settle. Call `issue_move` only when the board declares no matching verdict edge |
| Recording a verdict outside the run that owns the card, or after it settled | Typed error: no active run of the caller, another agent's run, or a settled run refuses it. A settled run is final |
| Encoding a rejection as `failed` | `failed` means the run crashed or ran out of budget; the review result is verdict `rejected` on a `completed` run |
| Passing `stopActiveRun` to `issue_move` | No such parameter; stop a run with `issue_assign` (`stopActiveRun: true`) when that is the intent |
| Waiting or retrying after a self-handoff | End the turn: the execution is `handoff`, and the next executor starts only after your run settles |
| Repeating `issue_move` after a conflict while another agent's run is active | The conflict is by design; `issue_assign` with `stopActiveRun` stops the run if that is the intent |
| Declaring a new `run_settled` edge without `statusKey` | It is a global rule and can fire from any column where the card did not move; pin the source column |
| Expecting `issue_move preview=true` to move the card | Preview writes nothing; drop `preview` to apply the move |
| Saving a rule and moving on without reading `flow.warnings` | Every save and delete returns the board's settle graph as `flow`; in `flow` mode the pipeline is ready only when `warnings` is empty. Fix the warnings, then say so |
| Shipping a rule that was never previewed | `board_rule_save` with `preview=true` and a real card in the source column shows the matched rule, the final column, skipped rules and the dispatch outlook, and writes nothing |
| Writing only a `completed` edge on a column | A crashed or budget-exhausted run then matches nothing, the card stays and a `Host notice` names the uncovered outcome; cover the other outcomes, or add an assign-only retry edge that handles the outcome in place — a `started` column with no rule for an outcome posts the notice on every such settle |
| Leaving a waiting column without a watchdog | A card parked for a person is invisible until someone opens the board; `board_watchdog_set` or an `execution-settled` subscription is what makes the wait visible |
| Restating the workflow in both the issue description and the agent instructions | The card carries the work and its acceptance criteria, the agent's instructions carry its role, and the board carries the transitions. Two prose copies of the flow drift, and an agent then follows the stale one |
