---
title: "Dispatch and escalation"
order: 5
description: "Label-based dispatch rules, the issue dispatch lifecycle, escalation policies and events, watchdogs, and run limits."
---

# Dispatch and escalation

## Label dispatch rules

There is no separate label-to-executor table: labels participate in dispatch through board rule conditions and guards. Rules select cards by label with `has_label` / `has_not_label` conditions (evaluated with all other conditions as AND), guards can require or forbid a label before an agent is dispatched (`has_label`, `has_not_label`), and actions `add_label` / `remove_label` change labels as part of a fire. Because the engine runs matching rules in ascending `position`, a common pattern is a first rule for a labeled card (for example `has_label: bug` assigning a bug-fixing agent) and a later fallback rule without the label condition; the first `assign` wins, and the later rule is reported as `assignment-taken` while its other actions still run. A guard on a label works as a precondition: failing it with `block` or `needs_owner` sets `blockedReason` and suppresses dispatch; `skip` suppresses quietly and leaves the card for the reconciler.

Labels are organization-wide. Deleting a label clears it from every issue and makes rules that reference its id skipped as `dead-ref` (and flow guards/references dead) until edited; renaming or recoloring a label does not change the condition. Labels also produce feed tags (`<label title>`) and appear on cards, list rows, and filters. See [Board rules and scripts](/work/rules/) for condition/guard schemas and [Issues](/work/issues/) for label management.

## Issue dispatch

When a card on a board is created, moved, assigned, settled, or reconciled, the board's rules resolve an **owner**. For a `started` column, the first matching `status_entered` rule with an `assign` action picks the executor; an explicit `assigneeActorId` on a move or assignment overrides rules for that action. Assignment targets are a concrete actor (person or agent), a unit lead (`department-lead`), or the current assignee's unit lead (`assignee-department-lead`). An assigned agent in a started column starts a run; an assigned person owns the card and starts nothing.

Dispatch goes through these gates in order:

1. **Status category** — only `started` columns start runs. A card in `backlog` waits (`status-not-started`); `finished`/`cancelled` cards are closed (`done`).
2. **Open blockers** — any open `blocks` dependency suppresses agent firing with `waiting-blockers`, including for an explicit assignee; the move/create itself succeeds and reports `fireSuppressed` with the blocker ids/titles. A blocker is closed when its card is archived or sits in a `finished`/`cancelled` column. Removing the last blocker wakes the dependent on the next reconciler pass (seconds later), not instantly.
3. **Guards** — blocking guards (`block`, `needs_owner`) suppress dispatch and set `blockedReason` (`blocked-by-guard`); `skip` guards suppress quietly. A settled failed script/workflow gate can be bypassed by an explicit action, but a waiting/running/awaiting gate blocks every dispatch path with its gate message.
4. **Active execution** — one execution per card. If a run is active, another start is refused with an active-execution conflict; the card's own run may move the card as a self-handoff (`dispatch.state: handoff`, `runId: null`), and the next executor starts after that run settles. `issue_assign`/`assign` or `unassign` with `stopActiveRun: true` stops the active run first. Moving into `finished`/`cancelled` also stops an active run (`Run stopped` comment; a run closing its own card into a finished column is exempt, cancelled is not).
5. **Run cap** — the per-column terminal-run cap (`maxRunsPerStatus`) suppresses automatic starts (`cap-reached`).
6. **Capacity** — organization, board, column, and agent concurrency limits queue a start instead of refusing it (`capacity`), with a queue position.
7. **Occupancy** — the reconciler starts an agent once per card occupancy (per status entry / handoff); after that agent's run settles in the same column, it does not refire (`same-assignee`). `issue_redispatch` is the explicit repeat; a settle-edge `assign` still starts a run for the same agent (retry in place).

```mermaid
flowchart TD
  Start["Card enters or settles in a started column"] --> Category{"Status category started?"}
  Category -->|"backlog"| NotStarted["status-not-started"]
  Category -->|"finished or cancelled"| Closed["Card closed"]
  Category -->|"started"| Blockers{"Open blocks blocker?"}
  Blockers -->|"yes"| Waiting["waiting-blockers"]
  Blockers -->|"no"| Guards{"Blocking guard or script/workflow gate?"}
  Guards -->|"block, needs_owner or gate"| Blocked["blocked-by-guard or gate blockedReason"]
  Guards -->|"skip"| Suppressed["Suppressed quietly"]
  Guards -->|"pass"| Active{"Active execution on the card?"}
  Active -->|"yes"| Conflict["Refused or self-handoff pending"]
  Active -->|"no"| Cap{"Column run cap reached?"}
  Cap -->|"yes"| CapReached["cap-reached"]
  Cap -->|"no"| Capacity{"Capacity slot available?"}
  Capacity -->|"no"| Queued["Queued with capacity reason and queue position"]
  Capacity -->|"yes"| Occupancy{"Same agent already ran in this occupancy?"}
  Occupancy -->|"yes"| Same["same-assignee"]
  Occupancy -->|"no"| Run["Start agent run"]
```

The card's `dispatch` state (`issue_get.dispatch`) is explicit: `kind: "agent"` with `actorId`, `agentId`, `state`, `runId`; `kind: "human"` with `actorId`; or `kind: "none"`. Agent states are `queued` (execution reserved, run not yet created), `running`, `needs_input` (the run asked a question and stays paused), `waiting` (for capacity, placement, timer, or wait signal; the card shows `capacity` detail for a slot wait), `handoff`, `blocked` (guard, cap, gate, inactive/departed agent, or worktree), `failed` (last start failed and no run active), and `idle` (no run active in this occupancy). The issue drawer shows a one-line dispatch status under the assignee (`Running: <agent>`, `Waiting on <person>`, `Blocked: ...`, `Waiting for a free run`, etc.).

**Why a card stands.** `issue_get.reason` is a closed code with a human `detail`; `issue_list` rows may carry the same. The first matching code wins in this order:

| Code | Meaning |
| --- | --- |
| `done` | Archived, closed, or in a finished/cancelled status. |
| `capacity` | Last dispatch was deferred by a concurrency limit; `detail` names the scope and queue position. |
| `running` | A run is active. |
| `status-not-started` | The card sits in a backlog column. |
| `cap-reached` | The column used its terminal-run cap. |
| `waiting-blockers` | An open `blocks` blocker suppresses firing. |
| `blocked-by-guard` | A status guard refuses the run; `detail` names the guards. |
| `assignee-is-human` | A person owns the card. |
| `completed-awaiting-transition` | The last run completed and the card did not leave the column (no matching settle edge or verdict branch). |
| `failed-no-rule` | The last run failed or exhausted budget and no rule matched the outcome. |
| `no-rule-matched` | No rule assigns an executor and no explicit assignee exists. |
| `same-assignee` | This occupancy already ran for this agent; the reconciler will not refire it. |

**Reconciler.** A background pass runs about every 30 seconds over cards in started columns plus cards blocked/waiting for a retry (archived cards skipped); saved card changes, the card's run settling, board changes (columns/rules) for all cards, and worktree events also trigger passes. A pass re-evaluates the column's assign rule or current agent, guards, blockers, run cap, and occupancy, then applies only the executor and the start — not `set_status`, labels, or notifications. Duplicate signals collapse into one deferred pass; a refusal is never silent and lands in `issue_get.reason`. It never starts a run for a person or in backlog, never revives finished/cancelled cards, and never re-fires the same agent in the same occupancy.

**Nudge, redispatch, and controls.** `issue_nudge` re-fires the assignee (applying the cap, not lifting it) and returns `{ issue, outcome, retryAt, message }` with outcome `fired`, `queued`, `thread-busy` (retries automatically at `retryAt`, about 60 seconds), `waiting` (execution already active/handoff), or `failed` (guard, gate, worktree, handoff, or launch error). Do not repeat a nudge while it is deferred; `thread-busy` is already scheduled. `issue_redispatch` is the explicit retry in a started column: it requires no active execution, refuses human assignees, bypasses a settled failed gate but not a running/unhandled gate, assigns the target agent, clears `blockedReason`/`retryAt`, lifts the run cap once, and returns `{ issue, outcome, retryAt, message }` with outcome `fired`, `queued`, `thread-busy` (retries automatically at `retryAt`), `waiting` (pending/idempotent/handoff-pending), or `failed` (guard, script/workflow gate, worktree, handoff-blocked, or launch error; a running/unhandled gate returns `failed` with the card blocked and `blockedReason`). Read `message` when no run started and do not repeat a redispatch while it is deferred. The drawer's **Redispatch** button calls it for started columns. `issue_assign` with `stopActiveRun: true` stops the current run before changing ownership. `issue_move` with `preview: true` (single card) runs the same rule and dispatch preflight without writing anything.

**Capacity queue.** A run over the organization, board, column, or agent concurrency limit is queued rather than refused. `issue_get` reports `reason.code: "capacity"` with `detail` such as `queued: <busy> of <limit> runs busy in <scope> <label>, position <n> in the waiting queue`; the card also shows **Waiting for a free run**. The named scope is the tightest limit furthest over (tie: narrower `column`, `board`, `agent`, `organization`). A slot frees when any run ends (`completed`, `failed`, `cancelled`). Waiting runs are ordered by issue priority then arrival; an issue run ages one priority step every 30 minutes. Do not nudge a queued card; it starts when a slot frees. A busy issue thread is not a capacity wait: the dispatch is retried (`thread-busy`) about 60 seconds later, and a failed dispatch about 120 seconds later.

## Escalation policies

Escalation is level-triggered, not timer-driven. A policy per event defines ordered **steps** with an `afterMinutes` offset from the subject's current anchor, a target, and an action. Each step fires at most once per anchor; new activity or reassignment changes the anchor and re-arms the policy. Events:

| Event | Subject and anchor |
| --- | --- |
| `issue.unassigned` | Open, unarchived card in a started column with no assignee; anchor is `updatedAt`. |
| `issue.stalled` | Open, unarchived, assigned card in a started column with no active/reserved execution; anchor is the latest activity among the issue's `updatedAt`, comments, executions, and assignments. |
| `issue.overdue` | Open, unarchived, not-finished card with a due date in the past; anchor is the due-date instant (all-day due dates resolve to the end of that day in the organization timezone). Negative `afterMinutes` are allowed only here, to fire before the due date. |
| `approval.pending` | Pending approval; anchor is `createdAt`. Only `notify` actions are allowed, and `assignee`/`assignee-department-lead` targets are rejected. |
| `issue.status_aged` | Board watchdog over watched column status sets; anchor is `statusEnteredAt`, or the latest blocker close/archive time when that is later. Cards with open `blocks` blockers are excluded. |

Policies have a scope: organization (`departmentId: null`) or a unit (`departmentId`). For the first four events, the nearest enabled policy wins: the owning unit's policy, then its parent units up the chain, then the organization policy. One policy per event per scope (`An escalation policy for <event> already exists in this scope`). A unit policy covers its subtree; the org policy skips units covered by a unit policy for the same event. Policies have `effectiveFrom`; a step is due only when the anchor is at or after `effectiveFrom` and `now >= anchor + afterMinutes`. Editing steps or enabling a policy resets `effectiveFrom` to now, so existing waiting subjects are not backfilled. Deleting a policy stops future escalations and keeps event history.

**Steps** (`1`–`10`): `{ afterMinutes, target, action }`. Actions are `notify` (fans out to resolved recipients, capped at 50; `done` when at least one delivery/duplicate succeeds, `failed` when none), `assign` (requires exactly one single-actor target; assigns the issue with reason `escalation` and dispatches if the card is in a started column; same assignee is skipped), and `set_status` (moves the card through the normal status flow; same status is skipped).

Targets: `subject-lead` (owning unit or its chain lead), `assignee` (for an issue: the person assignee or an agent's active owner; not valid for approvals), `assignee-department-lead`, `department-lead` (specific unit), `lead-chain` (active person leads/deputies up the chain from the policy or owning unit), `org-role` (`owner` or `admin` active people), `department-members` (active people in a unit), and `actor` (a specific active actor from the org directory). Notification targets resolve accountable people; assign resolves the first single actor. Unresolved targets skip the step with a reason (for example "Subject has no owning unit…" or "Assignee … is an agent without an active owner…") and later steps still run. The UI preview **Resolved targets** shows each step's resolution status (`resolved`, `unresolved`, `subject-required`).

Default organization policies are seeded on first use and skipped if an org policy for that event already exists:

| Default policy | Steps |
| --- | --- |
| Unassigned issue (`issue.unassigned`) | 2 h → subject lead notify; 24 h → lead chain notify; 72 h → org owner notify |
| Stalled issue (`issue.stalled`) | 24 h → assignee notify; 72 h → subject lead notify; 7 d → org owner notify |
| Pending approval (`approval.pending`) | 1 h → subject lead notify; 8 h → org admin notify |

**Configuration in the UI.** **Settings → Escalation policies** shows the four event cards for the chosen scope (Organization or a unit in the scope selector): **Add policy** when an event has no policy in that scope, **Configure**/**View** when it does, **Override** when it inherits a policy, and status labels **Enabled**, **Paused**, **Inherited from <scope>**, or **Not configured**. The sheet edits the name, enabled flag, and steps: **After (minutes)** (helper: negative values fire before the due date only for overdue), **Action** (**Notify**, **Assign issue**, **Set status** plus a status key), and **Target** with a unit or actor picker as needed; steps can be moved up/down and removed. The footer saves or deletes (confirmation: future escalations stop, history stays). Only users with `desk.read` can view; `org.update` is required to create/edit/delete.

**Board watchdogs (`issue.status_aged`)** are configured with `board_watchdog_set` (`{ boardId?, name?, statuses, enabled?, steps }`) or the policy API; they are board-scope policies and do not appear in the Settings escalation list. Within one scope (board, unit, or org), watched status sets must not overlap; a save naming a conflicting policy is refused. Applicable policy is chosen by priority board → unit → org, without stacking. An edit replaces the whole step list and resets `effectiveFrom`, so cards already in a watched status are not backfilled until they re-enter a status. The **Automation flow** and **Dependency graph** side panels show that board's watchdogs; card detail shows the applicable watchdog, `inStatusSince` (effective anchor), next step, next step time, and the latest event. `issue_get.escalation` is null for closed/archived cards, cards with no status entry time, cards with open blockers, or no applicable policy.

## Escalation events

Each fired (or attempted) step is recorded as an escalation event with `id`, `policyId`, `policyName`, `stepId`, `stepPosition`, `subjectKind` (`issue` or `approval`), `subjectId`, `anchorAt`, `state` (`claimed`, `done`, `skipped`, `failed`), `attempts`, `actionKind`, `targetActorId`, `detail`, `lastError`, `claimedAt`, `finishedAt`. The sweep worker ticks every 30 seconds; for each policy step it queries due subjects, re-checks that this policy is the winning one for the subject, and claims the step through the event repository before acting, so concurrent sweeps cannot double-fire. Claims older than 10 minutes can be reclaimed up to 3 attempts; a stale exhausted claim is abandoned. On completion the event is finished with `done`, `skipped`, or `failed`. Detail values include `assigned:<actorId>`, `notified:<delivered>:<duplicates>[:truncated]`, `status:<key>`, `same-assignee`, `same-status`, or a resolution reason; failures record `lastError` and trigger a warning log.

**Manual escalation.** The issue drawer includes an **Escalation** banner for every card: it previews the applicable policy and next step (`STEP n`, action, offset, due time, resolved targets, or why no step is pending), shows **Escalation history** (step, action, state badge, relative time, policy, detail translation, last error; **Show all N**), and offers **Escalate**. The dialog **Escalate issue** previews the same plan and fires nothing until confirmed: **Fire next step** fires the first pending step with `confirm: true` (ignoring whether it is due yet), **Advance to step N** skips unresolved earlier steps (audited as `manual-skip`; never skips a claimed/in-flight step), and **Reassign** is offered when no step is pending and reassignment is the next action. If the scheduled sweep already claims the step, or an advance targets an in-flight step, the request returns the retryable `ESCALATION_STEP_IN_FLIGHT` conflict; `confirm` without a pending step returns no-step with a reason. `issue_escalate` supports the same preview by default (`fire=true` requires `confirm=true`) and an event override that must apply to the issue. The API is `POST /api/orgs/:orgId/issues/:issueId/escalate` (preview or fire), `GET|POST /api/orgs/:orgId/escalation-policies`, `GET :policyId/preview`, `PATCH|DELETE :policyId`, and `GET /api/orgs/:orgId/escalation-events?subjectKind=...&subjectId=...`. Finished escalation events also publish `escalation.fired` entries to activity feeds. Approvals referenced by `approval.pending` are handled in the [Inbox](/desk/inbox/).

## Run limits

**Per-status run cap.** Every board has `maxRunsPerStatus` (default 10), set as **Column run cap** in Board settings; each column can override it (**Run cap** in Column settings; `null`/absent uses the board default). The cap counts terminal runs in that column for every agent — agent executions from the execution journal and settled workflow step/gate runs — including cancelled runs; in-flight runs and `fireTrail` entries never count. At the cap, automatic starts are suppressed, `blockedReason` reads `run cap reached: <n> runs in <status>`, and a `suppressed` fire-trail entry uses reason code `cap-reached`. An explicit action lifts the cap once: `issue_redispatch`, `issue_assign` with an explicit actor, a rule `redispatch` action, or a move to another status. Automatic rule `assign` never bypasses it. `attempts` rule conditions count `status`, `assignee` (agent executions only), or `rule` terminal runs, including settled workflow step/gate runs where they match the scope, and are the way to bound retry loops; `issue_get.next.cap` reports the effective cap, current attempts, and `reached`.

**Concurrency.** Four scoped limits apply: organization `maxConcurrentRuns` (Settings → Limits), board `maxConcurrentRuns` (Board settings), column `maxConcurrentRuns` (Column settings), and agent `maxConcurrentRuns`. A start over a limit is queued, not refused, and reports `capacity` with scope and queue position; the tightest/furthest-over limit is named (tie: narrower scope). Waiting issues are ordered by priority then arrival, with issue runs aging one priority step every 30 minutes. A slot frees when any run ends (`completed`, `failed`, `cancelled`). One active execution per card; closing a card or a `stopActiveRun` action frees it. Workflow and board-script gates also hold dispatch until their gate settles as described in [Board rules and scripts](/work/rules/). `issue_nudge` is not a cap lift and may return `queued`, `thread-busy`, or `waiting`; explicit `issue_redispatch` and status moves are the deliberate override tools. See [Board flow](/work/flow/) for how caps and concurrency appear in the board flow projection and [Limits](/reference/limits/) for organization-wide settings.
