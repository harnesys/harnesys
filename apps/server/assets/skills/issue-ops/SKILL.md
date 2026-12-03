---
name: issue-ops
description: Use when planning work on an issue board, dispatching agents through issues, or configuring board automation rules
when_to_use: "For issue board workflows: reading the dispatch cycle, wiring column automation with board_rule_save, and running issue-driven agent dispatch"
---

# Issue Board Operations

Reference for issue boards and board automation rules. All tools below belong to the issues pack.

## Assignee fields

`assigneeActorId` is the canonical assignee. People and agents share one actor id space; `assigneeKind`
is `user`, `agent` or `none`. `assigneeAgentId` is kept only as a transitional derived field for agent
assignees and as a deprecated input alias; it is `null` for a person. Read `assignee`/`assigneeKind`
from outputs and send `assigneeActorId`; do not invent agent ids for people.

## Dispatch cycle

Rules evaluate on `issue_created`, `status_entered` and `run_settled` events, in ascending `position` order (ties by creation time, then id — never by creation order alone):

| Aspect | Behavior |
|---|---|
| Trigger | `issue_created`, `status_entered` with a `statusKey`, or `run_settled` (the issue's execution finished or failed) |
| Conditions | AND of `has_label` / `has_not_label` (labelId), `has_priority` (priority), `has_type` (issueType), `has_open_blockers` (value), `assignee_kind` (user/agent/none); all must match |
| `assign` | Assigns `{target: {kind: "actor", actorId} | {kind: "department-lead", departmentId} | {kind: "assignee-department-lead"}}`. When several matching rules assign, the first one by `position` wins; a later matching rule is reported as `assignment-taken` but its other actions still run; rejected on `run_settled` rules. A target that no longer resolves is skipped as `unresolved-target`, `departed-target` or `unsupported-target` and does not consume the assignment. |
| Winning rule | `fireTrail` entries and the active execution carry only the winning `ruleId`; `issue_get` also returns `launchPreview.ruleId` — the rule that assigns this issue in its current status (null only for an explicit assignee no matching rule assigns). Matched and suppressed competitors are not named there: read `ruleTrace` of `issue_move` for `matchedRuleIds` and `skippedRules` |
| `wake_agent` | Resume runs of that agent parked on this issue via `wait` with `signal: 'issue:<id>'` |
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
| Budget death | When a dispatched run ends on budget exhaustion, the host adds a `Host notice: budget exhaustion.` agent comment to the issue if it still sits in a started column; the card is not moved or re-fired automatically — raise the budget and `issue_nudge`, or move it |

## Escalation

Escalation is level-triggered, not timer-driven: a policy per event (`issue.unassigned`,
`issue.stalled`, `issue.overdue`) defines steps with an `afterMinutes` offset from the current
anchor (last activity), a target and a `notify`, `assign` or `set_status` action. Each step fires
once per anchor; new activity or reassignment re-arms the subject.

`issue_escalate` previews by default and never fires. It returns the winning policy, event,
anchor, next step, resolved targets and an actionable `reason`. To fire the first pending step,
pass `fire=true` together with `confirm=true` (or `confirm=true` alone); `fire` without `confirm`
is refused. Firing uses the same claim path as the scheduled sweep, so it is safe under
concurrency. When no step is pending, the result is `{ reason, options }` with `fired: false`:
reassign with `issue_assign` or wait for new activity instead of retrying blindly. `event` is a
manual override (`issue.unassigned` / `issue.stalled` / `issue.overdue`) and must apply to the
issue; an inapplicable override is rejected.

## Worktree binding

- Issues bind a `sourceId` (repo) plus a `branch`.
- `worktreeOnStatus` on a column auto-creates a worktree on entering that status if the branch has none active.
- A run on a branch without a worktree is held until one exists.

## Tools

| Tool | Purpose |
|---|---|
| `board_create` | Create a board with columns/statuses |
| `board_update` | Edit board fields (name/description/color/icon); not rules |
| `board_delete` | Delete a board (irreversible, pass `confirm=true`) |
| `board_rule_save` | Create or update a column automation rule |
| `board_rule_delete` | Delete a rule (irreversible, pass `confirm=true`) |
| `issue_board_list` | List boards with columns, owning unit (`departmentId`) and rules |
| `issue_create` | Create an issue with labels/assignee; `assigneeActorId` is canonical, `assigneeAgentId` is a deprecated agent alias |
| `issue_move` | Move an issue to a status (may fire rules; the result carries `ruleTrace` with the winning `ruleId`, matched rules and skipped reasons); optional `assigneeActorId` or deprecated `assigneeAgentId` override |
| `issue_update` | Edit title/description/labels/assignee (`assigneeActorId`; `assigneeAgentId` alias) |
| `issue_assign` | Assign an actor, unit lead or the assignee unit lead; returns the resolved assignee and dispatch state; `stopActiveRun` must be explicit when replacing an active run |
| `issue_escalate` | Preview the applicable policy and next step; fires only with `confirm=true` (`fire=true` requires it); a no-pending-step result names the reason and offers reassignment |
| `issue_archive` | Hide finished issues from the board without deleting them; `archived=false` restores |
| `issue_nudge` | Nudge the assignee; refuses a guard-blocked card (use `issue_redispatch` to force) |
| `issue_redispatch` | Retry dispatch on a started-status card without moving it |
| `issue_get` | Read one issue; `assignee` is `{id, kind, displayName}` and `dispatch` is explicit (`agent`/`human`/`none`) |
| `issue_list` | List or filter issues by `assigneeActorId`/`assigneeKind`; `assigneeAgentId` is a deprecated alias; archived issues need `includeArchived=true` |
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
| `issue_create` | `issues` | `{ created, issues, failed }` |
| `issue_move` | `moves` | `{ moved, failed, suppressed, moves }` |
| `issue_update` | `updates` | `{ updated, failed }` |
| `issue_archive` | `issueIds` | `{ updated, failed }` |
| `issue_comment` | `comments` | `{ commented, failed }` |
| `issue_dependency` | `links` | `{ linked, failed }` |
| `issue_nudge` | `issueIds` | `{ nudged, failed }` |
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

## Recipe: await a dispatched run

A coordinator that hands work to another agent parks on the issue signal instead of sleeping:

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
subscription on `platform:issues:execution-settled` with `filters: '{"issue.id": "<issueId>"}'`
targeted at this thread wakes a new run on settlement (see the `automations` skill).

`issue_get` shows the execution only while it is active — `null` can also mean the run
already finished; check `fireTrail` or the executor thread to distinguish that from
"never dispatched".

For keys that are not issue-bound, use the `signals` pack (the agent must have it
granted): agree on a key (e.g. `deploy:done`), park with `wait({ signal: key })`, and
the finishing agent calls `signal_fire({ key })`.

## Common mistakes

| Mistake | Reality |
|---|---|
| Rule references a non-existent label or agent | Rule is skipped as `dead-ref`; a missing/departed assignment or notification target is skipped as `unresolved-target`/`departed-target` |
| Expecting a fire on `finished`/`cancelled` columns | Only the `started` category fires |
| Duplicate `assign` rules on one column | First by `position` wins, later assigns are reported as `assignment-taken` — the winning `ruleId` is recorded on the fireTrail entry and in `ruleTrace` |
| Expecting `position` to be fixed at creation | Order is evaluated at fire time: re-saving a rule with a new `position` changes the winner immediately |
| Re-entering the same status to refire | Engine blocks repeats within one cascade |
| Editing rules with `board_update` | It edits board fields only; rules go through `board_rule_save` |
| One call per issue for a round of moves/comments/updates | Use the batch field (`moves`, `comments`, `updates`, …): one call, per-entry `failed` still reported |
