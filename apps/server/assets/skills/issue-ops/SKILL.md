---
name: issue-ops
description: Use when planning work on an issue board, dispatching agents through issues, or configuring board automation rules
when_to_use: "For issue board workflows: reading the dispatch cycle, wiring column automation with board_rule_save, and running issue-driven agent dispatch"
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

A dispatched run must end on the board. Before the final message, do one of:

- comment the result and move the card to its next status;
- comment the blocker and leave the card where it is.

A follow-up issue is not a handoff by itself: name it in a comment on the current card. A thread-only
message is not board-visible; the host posts a `completed without a hand-off` notice when the run
changed nothing.

## Dispatch cycle

Rules evaluate on `issue_created`, `status_entered` and `run_settled` events, in ascending `position` order (ties by creation time, then id — never by creation order alone):

| Aspect | Behavior |
|---|---|
| Trigger | `issue_created`, `status_entered` with a `statusKey`, or `run_settled` with required `outcomes` (`completed`/`failed`/`budget-exhausted`/`cancelled`, at least one); a cancelled run matches only when `cancelled` is listed |
| Conditions | AND of `has_label` / `has_not_label` (labelId), `has_priority` (priority), `has_type` (issueType), `has_open_blockers` (value), `assignee_kind` (user/agent/none), `attempts` (`scope` status/assignee/rule + `op` gte/eq/lt + `value`); all must match |
| `assign` | Assigns `{target: {kind: "actor", actorId} | {kind: "department-lead", departmentId} | {kind: "assignee-department-lead"}}`. Allowed on every trigger. On `run_settled`: a different agent in a started column starts a run immediately, assigning the same actor is a no-op, a non-started column only changes the owner. When several matching rules assign, the first one by `position` wins; a later matching rule is reported as `assignment-taken` but its other actions still run. A target that no longer resolves is skipped as `unresolved-target`, `departed-target` or `unsupported-target` and does not consume the assignment. |
| `redispatch` | Starts a run for the current or the given agent (`agentId` optional). As an explicit action it lifts the per-status run cap once; the entry is recorded in `fireTrail` |
| Winning rule | `fireTrail` entries and the active execution carry only the winning `ruleId`; `issue_get` also returns `launchPreview.ruleId` — the rule that assigns this issue in its current status (null only for an explicit assignee no matching rule assigns). Matched and suppressed competitors are not named there: read `ruleTrace` of `issue_move` for `matchedRuleIds` and `skippedRules` |
| `wake_agent` | Resume runs of that agent parked on this issue via `wait` with `signal: 'issue:<id>'`. Deprecated — prefer an event subscription on `platform:issues:execution-settled` |
| `set_status` | Cascades; cap 5 transitions, repeats blocked within one cascade |
| `notify` | Personal inbox notifications to `targets`: `{targetKind:"actor", actorId}`, `{targetKind:"department-lead"|"department-members", departmentId}`, `{targetKind:"org-role", role:"owner"|"admin"}`, `{targetKind:"assignee"}`, `{targetKind:"assignee-department-lead"}` or `{targetKind:"author"}`. A target that resolves to nobody is skipped with `unresolved-target`, `departed-target` or `unsupported-target`. |
| `add_label` / `remove_label` | Mutate the issue labels by `labelId` |
| `unassign` | Clear the assignee |
| `stop` | Stop evaluating the remaining rules for this fire |
| Fire condition | A run fires only when the entered status category is `started` |
| Blockers | Open blockers suppress agent firing on entry to started columns, including an explicit assignee; the move itself is allowed and the result carries `fireSuppressed` naming the open blocker issues |
| Blocker release | Removing the last open blocker makes the reconciler dispatch the assigned agent on its own — no move and no `issue_nudge` needed; a manual `issue_redispatch` right after then answers `Issue already has an active execution` |
| Override | Explicit `assigneeActorId` on the move (or the deprecated `assigneeAgentId` agent alias) overrides rules for who is assigned; a person never starts a run, and an agent still does not fire while open blockers remain; the result carries `fireSuppressed` with the blocker ids/titles |
| No match | Unassigned + no matching rule = no run |
| Settled without handoff | When a dispatched run ends on budget exhaustion, failure, cancellation, or silent completion, the host posts a `Host notice: Run <runId> ...` agent comment if the issue still sits in a started column; a hard budget limit spends one final toolless step on a closing report and the notice carries it. The card is not moved or re-fired automatically — read the notice and act (comment/move, or fix the cause and `issue_nudge`) |

## Run cap and attempts

- The `attempts` condition reads terminal-run counters from the execution journal, never `fireTrail`, and never counts in-flight runs. `scope: status` counts runs whose requested status is the card's current status (cancelled counts); `assignee` the same runs under the current assignee; `rule` the terminal runs attributed to that rule.
- Every column has a run cap: the board default `maxRunsPerStatus` (default 10) or a per-column override (`board_status_add` / `board_status_update`, `null` falls back to the board default). When the cap is reached, automatic dispatch is suppressed: the status does not change, `blockedReason` reads `run cap reached: <n> runs in <status>` and a `suppressed` entry lands in `fireTrail`.
- An explicit action lifts the cap once: `issue_redispatch`, `issue_assign` with an explicit actor, a rule `redispatch` action, or a move to another status. An automatic rule `assign` never bypasses the cap.

The `dev` template (the starter board) marks `todo` as `started`, so a rule on Todo starts an agent on entry. `simple` and `blank` use different keys; read `issue_board_list` before wiring rules.

## Why a card is standing

`issue_get.reason` is a closed code plus a human `detail`; `issue_list` rows may carry the same code. The first matching code wins, in this order: `done`, `running`, `status-not-started`, `cap-reached`, `waiting-blockers`, `blocked-by-guard`, `assignee-is-human`, `completed-awaiting-transition`, `failed-no-rule`, `no-rule-matched`, `same-assignee`.

| Code | Meaning | What to do |
|---|---|---|
| `done` | Archived, closed, or in a terminal (`finished`/`cancelled`) status | Nothing; a finished run in a working status is never `done` |
| `running` | A run is active right now | Wait for settlement (or subscribe to `platform:issues:execution-settled`) |
| `status-not-started` | The card sits in a `backlog` column | Move it to a `started` column |
| `cap-reached` | The status used its terminal-run cap | Use an explicit action once (`issue_redispatch`, `issue_assign` with an actor, a rule `redispatch`, or a move), or raise/clear the cap |
| `waiting-blockers` | Open `blocks` dependencies suppress firing | Close the blocker, or unlink a wrong dependency |
| `blocked-by-guard` | A status guard refuses the run; `detail` names them | Fix the guarded field (labels, assignee, source, worktree) |
| `assignee-is-human` | A person owns the card; a person never runs | Assign an agent actor if the work needs a run |
| `completed-awaiting-transition` | The run completed but the card did not move | Comment the result and move the card, or add a `run_settled` rule |
| `failed-no-rule` | The run failed or hit budget and no rule matched the outcome | Read the run result, fix the cause and `issue_redispatch`, or add a `run_settled` rule with that outcome |
| `no-rule-matched` | No rule assigns an executor in this occupancy and no explicit assignee | Assign an actor, or save a rule for this status |
| `same-assignee` | The current occupancy already ran for this agent | `issue_redispatch` for an explicit repeat; automatic rules stay suppressed |

`blockedReason` is longer free text for the same situation; `issue_get.next` shows what would fire on settlement or status entry, so the code and the next step can be reported together.

`issue_list` rows also carry their outgoing dependency edges as `dependencies` when the card has any (`dependsOnIssueId`, `type` `blocks`/`relates`/`duplicate`, `createdAt`), so one list call over a board returns the whole dependency graph — who blocks whom and which cards relate or duplicate — without a per-card `issue_get`. A card waiting on `waiting-blockers` names its blocker through that edge.

## Nudge outcomes

`issue_nudge` never throws for a busy card; it returns `{ issue, outcome, retryAt, message }`:

| Outcome | Meaning | Action |
|---|---|---|
| `fired` | A fresh run started; the issue dispatch is active | none |
| `thread-busy` | The issue thread already runs a turn; the nudge retries automatically at `retryAt` | do not nudge again before `retryAt` |
| `waiting` | An execution is already active, so nothing was assigned or dispatched | wait for the active run to settle |
| `failed` | Nothing started; `message` names the guard, worktree, handoff or launch failure | fix the cause, then `issue_redispatch` or move |

A batch returns `{ fired, deferred, failed, results, errors }`; `thread-busy` and `waiting` count as
`deferred` and never as `fired`. `errors` lists calls that threw, while outcome `failed` entries stay
in `results` and count toward `failed`. Deferred outcomes are already retried or in progress: do not
loop on `issue_nudge` or `issue_redispatch` while one applies.

## Move preview

`issue_move` with `preview=true` requires one `issueId` and `to` (no `moves`) and writes nothing: no
move, no comment, no execution, no worktree and no notification. It runs the same status rule
engine and dispatch preflight as a real move and returns the board rule preview: `targetStatusKey`,
`finalStatusKey`, resolved `assignee`/`executionProfileId`, label changes, notifications, `ruleTrace`
and `dispatch`. `dispatch` is `fire` (an agent run would start), `waiting` (an execution is already
active or the same dispatch is in progress), `blocked` (open blockers, a guard, a worktree/handoff
block or no runnable worktree) or `none` (no agent is assigned in the landed status). Use it before
a risky move to see who would be assigned and whether a run would start.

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
is refused. Firing uses the same claim path as the scheduled sweep, so it is safe under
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
recorded entry time never ages.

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
  scope, statuses), `inStatusSince` and the next step (`position`, `afterMinutes`, `nextStepAt`).
  It is `null` when the card is closed or archived, has no status entry time, or no policy
  applies. `issue_escalate` previews the same firing and reports `issue.status_aged` with
  `inStatusSince`.

## Worktree binding

- Issues bind a `sourceId` (repo) plus a `branch`.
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
| `board_rule_save` | Create or update a column automation rule; `preview=true` + `issueId` evaluates the rule payload against that card with the real fire engine (matched/skipped, final status after cascade, assignee, labels, notifications, `dispatch` outlook) and writes nothing |
| `board_rule_delete` | Delete a rule (irreversible, pass `confirm=true`) |
| `board_watchdog_set` | Create or update the board watchdog — a board-scope `issue.status_aged` policy over a set of columns; an edit replaces the steps and re-arms future subjects (see Watchdog / status SLA) |
| `issue_board_list` | List boards with columns (per-column `maxRunsPerStatus` override and current per-column `attempts`), board-default run cap, owning unit (`departmentId`) and rules |
| `issue_create` | Create an issue with labels/assignee; `assigneeActorId` is canonical, `assigneeAgentId` is a deprecated agent alias; `sourceId` binds the repository every run starts in — omitted means the organization default source and the result carries a `warning` when connected repositories exist; `clientKey` makes a create retry-safe (a repeat returns the existing card with `created:false` and fires nothing); `compact=true` returns `{ id, title, statusKey, created:false?, fireSuppressed?, warning? }` (batch items shrink too) |
| `issue_move` | Move an issue to a status (may fire rules; the result carries `ruleTrace` with the winning `ruleId`, matched rules and skipped reasons); moving into a finished/cancelled status stops the active run and posts a `Run stopped` comment (a run moving its own card into a finished status is exempt; a cancelled status stops it too); optional `assigneeActorId` or deprecated `assigneeAgentId` override; `preview=true` (single issue only) returns the rule/dispatch preview and writes nothing |
| `issue_update` | Edit title/description/labels/assignee (`assigneeActorId`; `assigneeAgentId` alias) |
| `issue_assign` | Assign an actor, unit lead or the assignee unit lead; returns the resolved assignee and dispatch state; `stopActiveRun` must be explicit when replacing an active run |
| `issue_escalate` | Preview the applicable policy and next step; fires only with `confirm=true` (`fire=true` requires it); a claimed/in-flight step returns a retryable `ESCALATION_STEP_IN_FLIGHT` conflict and `advance` never skips it; a no-pending-step result names the reason and offers reassignment |
| `issue_archive` | Hide finished issues from the board without deleting them; `archived=false` restores |
| `issue_nudge` | Re-fire the assignee and report `outcome` (`fired`/`thread-busy`/`waiting`/`failed`); a guard-blocked card returns `failed` with the reason (use `issue_redispatch` only to force a retryable block); the run cap applies (nudge is not a cap lift) |
| `issue_redispatch` | Retry dispatch on a started-status card without moving it; as an explicit action it lifts the per-status run cap once |
| `issue_get` | Read one issue; `assignee` is `{id, kind, displayName}`, `dispatch` is explicit (`agent`/`human`/`none`), `attemptsByStatus`/`attemptsByAssignee`/`lastRun`/`inStatusSince` describe run history, `escalation` names the applicable `issue.status_aged` watchdog with `inStatusSince` and the next step, and `reason` is the closed inactivity code; `next` projects what would happen next — `onSettle` per outcome, `onStatusEntry` (for the current status, or a chosen one via `statusKey`) with `onStatusEntryStatusKey`, `watchdog`, `cap` and the current `reason` |
| `issue_list` | List or filter issues by `assigneeActorId`/`assigneeKind`; `assigneeAgentId` is a deprecated alias; archived issues need `includeArchived=true`; rows may carry `reason` (why the card stands), `inStatusSince`, `lastRun` (latest settled execution with `outcome`/`stopReason`), and their outgoing `dependencies` (`dependsOnIssueId` + `type` `blocks`/`relates`/`duplicate`) |
| `issue_comment` | Add a comment |
| `issue_dependency` | Manage blockers/dependencies |
| `issue_attachment_add` | Attach a file |
| `label_list` | List labels (resolve `labelId` for rules) |
| `label_create` | Create a label |
| `label_delete` | Delete a label |

## Batch calls

Every issue mutation tool takes a batch field, and one batched call is cheaper than the same
number of single calls (fewer turns, one result to read):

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
single form and the batch form are mutually exclusive in one call. `issue_redispatch`, the
`board_*` tools and reads have no batch form.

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
| Dispatch QA | `status_entered` (`in_review`) | `has_label: qa` | `assign` → QA actor |
| Notify owner | `status_entered` (`in_review`) | `has_label: review` | `notify` → org-role owner |

Flow: create issues with the matching stage label (one `issues` batch) → move them into the work
column (one `moves` batch) → the rule assigns and the agent fires → move to review for QA.

## Recipe: setting up automation

1. `label_create` for the stage labels (`dev`, `qa`, `review`).
2. `board_rule_save` per column: trigger + condition + action.
3. Verify with `issue_board_list` (rules are visible there) before relying on them.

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
`automations` skill). The `wait` signal mode below is deprecated and exists only for runs
that already park; it holds the thread and its queued messages, so new work must not use it.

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
| Expecting `issue_move preview=true` to move the card | Preview writes nothing; drop `preview` to apply the move |
