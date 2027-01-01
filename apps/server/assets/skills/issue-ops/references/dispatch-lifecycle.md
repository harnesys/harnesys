# Dispatch lifecycle and standing cards

> New work uses the unified action tools (`issue`, `issue_write`, `issue_edit`, `issue_dispatch`, `issue_links`, `issue_board`, `issue_board_rules`) in [tools.md](tools.md); the legacy
> tool names in this file remain supported aliases with the same results.

## Assignee fields

`assigneeActorId` is the canonical assignee. People and agents share one actor id space; `assigneeKind`
is `user`, `agent` or `none`. `assigneeAgentId` is kept only as a transitional derived field for agent
assignees and as a deprecated input alias; it is `null` for a person. Read `assignee`/`assigneeKind`
from outputs and send `assigneeActorId`; do not invent agent ids for people. `org_directory` agent rows
carry both ids: use `id` (actor id) for assignment and escalation, and `agentId` for `agents_spawn`,
`agents_manage` (action `update`) and `org_agent_owner_set`.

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

## Run cap and attempts

- The `attempts` condition reads terminal-run counters from the execution journal plus settled rule-driven workflow step/gate runs (`issue_workflow_runs` with a `rule_id`), never `fireTrail`, and never counts in-flight runs or manually started card workflows. `scope: status` counts runs whose requested status is the card's current status (cancelled counts); `assignee` counts only agent executions under the current assignee; `rule` the terminal runs attributed to that rule.
- Every column has a run cap: the board default `maxRunsPerStatus` (default 10) or a per-column override (`board_status` with action `add` / `update`, `null` falls back to the board default). When the cap is reached, automatic dispatch is suppressed: the status does not change, `blockedReason` reads `run cap reached: <n> runs in <status>` and a `suppressed` entry lands in `fireTrail`.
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

`issue_redispatch` returns the same `{ issue, outcome, retryAt, message }` shape with a redispatch
wording; a running/unhandled script or workflow gate returns `failed` with the card blocked and
`blockedReason`, and an already active execution still errors.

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
- `worktreeOnStatus` is an issue (card) field whose value is a status key: when the card enters that status, it auto-creates a worktree for its branch if the branch has none active. It is not a column setting.
- A run on a branch without a worktree creates it automatically and is held until the worktree is ready.
