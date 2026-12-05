# Team collaboration

Status: Wave 1 (P1-P7) is implemented on this branch; the remaining gaps are listed in "Current
limits" and the release note. Wave 2 items attach additively; they are listed in
`docs/TEAM_COLLABORATION_RELEASE.md` and section 10.9 of `plans/TEAM_COLLABORATION_MASTER_PLAN.md`.
This guide describes the behavior in code, not the target behavior of the plan; differences are
called out in "Current limits". The paste-ready checks are in
`docs/TEAM_COLLABORATION_VERIFICATION.md`.

The foundation is one organization model in which people and agents are actors. Assignment,
structure, escalation, chat, inbox, approvals and tools all read the same actor ids. Only an agent
actor can execute a run; every other social capability is shared.

Related documents:

- `plans/TEAM_COLLABORATION_MASTER_PLAN.md` - design, phase map, acceptance criteria.
- `docs/TEAM_COLLABORATION_RELEASE.md` - behavior changes, rollout, backup and rollback.
- `docs/PERSISTENCE_LAYER.md` section 11.32 - table inventory, ledger, Postgres parity, debt.

## 1. Actor model

### 1.1 Identity and the directory projection

Authentication truth stays in `identity.db` (`users`, `memberships`, `sessions`). `org.db` holds a
directory projection in `actors`. There is no cross-database transaction; the projection is repaired
by write-through, boot reconcile and lazy session resolution.

`apps/server/src/app/infra/org-sqlite/org-sql-actors.ts`:

```sql
actors (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  kind TEXT NOT NULL,              -- 'user' | 'agent' (TEXT + Zod)
  ref_id TEXT NOT NULL,            -- users.id or agents.id
  display_name TEXT NOT NULL,
  handle TEXT,                     -- display/search only, never identity
  avatar TEXT,
  color TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','inactive','departed')),
  listed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (org_id, kind, ref_id)
)
```

`actor.id` is a new UUID. It is the only collaboration identity; `ref_id` is the implementation
pointer. Actor rows are never deleted. A departed actor stays resolvable for history (assignments,
comments, approvals, threads) and is rejected for new work.

`ActorPublic` in `packages/contracts/src/actor.ts` adds `presence` (always `null` until Wave 2),
`assignable`, `units`, `openAssignments` (HTTP computes it; the agent directory tool returns `null`),
`owner` and `agentId`.

### 1.2 Statuses

| Trigger | Actor status |
|---|---|
| Membership created, invite accepted | `active` |
| Membership removed | `departed` |
| Membership re-added | `active` (a new membership is the only reactivation path) |
| Agent archived (`agents.status='archived'`) | `inactive` |
| Agent restored | `active` |
| Agent deleted | `departed` |
| Actor exists with no current membership or agent row | `departed` at reconcile |

New assignment, unit membership and approval decision resolve the actor first:

- `ACTOR_NOT_FOUND` 404 - no row.
- `ACTOR_DEPARTED` 409 - history-only actor; the message asks for an active teammate.
- `ACTOR_INACTIVE` 409 - archived agent or non-active actor; restore the agent or pick another.
- `ACTOR_KIND_MISMATCH` 422 - a person-only or agent-only surface received the other kind.

The status checks live in `apps/server/src/app/domain/actor/actor.error.ts` and are applied by
`AssignmentService`, `DepartmentMembershipService`, approval authority and thread create/add-member.
Mention target validation checks membership only, not the target's current status.

### 1.3 Sync triggers and repair

The projection is written after the source commit. Failures are logged as `actor sync failed; boot
reconcile will repair it` and never roll back the source write.

| Source event | Hook |
|---|---|
| Membership create/update | `UpdateMembershipUseCase` -> `ActorDirectory.afterUserWrite` |
| Invite acceptance | `AcceptUserInviteUseCase` -> `afterUserWrite` |
| Membership removal | `RemoveMembershipUseCase` -> `afterUserRemoval`, then assignment and unit departure handlers |
| Profile update | `UpdateProfileUseCase` -> `afterUserProfileChange` for every membership |
| Login, refresh, SSE subscribe | `afterSessionCreated`; creates a missing user actor and repairs a departed/inactive one when membership exists |
| Agent create/update/archive | `CreateAgentUseCase` / `UpdateAgentUseCase` -> `syncAgentActor` after the source commit |
| Agent delete | `DeleteAgentUseCase` -> `AgentDeletionService`; pack `agents_delete` -> `OrgAgentsCatalogPort.remove` -> the same service with `activeRuns: 'refuse'` |
| Boot | `ReconcileActorsUseCase` in `apps/server/src/main.ts` before `app.serve`, then `RepairDeparturesUseCase` |

`AgentDeletionService` owns every agent-deletion side effect; HTTP and the agents pack keep only authorization
and delegate-ownership checks. One delete runs four phases:

1. Active-run guard. An HTTP delete passes `activeRuns: 'cancel'`: it cancels each top-level run owned by
   the agent and proceeds only after `ThreadRepositoryPort.listActiveRuns` and `RunLifecycleStore.get`
   no longer report it. The agents pack passes `activeRuns: 'refuse'`: an active run throws
   `AgentHasActiveRunException` (409) before any mutation.
2. Assignment departure through `AssignmentService.departActor` (open cards unassign with reason
   `departure`).
3. Thread cleanup through `ThreadDepartureService.departActor`, then a `group` thread whose
   `autoReplyAgentId` is the deleted agent is repointed to the next agent member, and non-group threads
   that belong to the agent (chat/issue memberships) are deleted; `ThreadAutomationService` pauses the
   automations that targeted those threads so they do not keep firing into missing ids.
4. One `OrgTransactionPort.runInTransaction` removes unit memberships
   (`DepartmentMembershipService.removeActor`), deletes the `agents` row and departs the actor through
   `departAgentActor`.

The service is idempotent: when the agent row is already gone but its actor is not departed, a retry
replays phases 2-4; when the row is gone and the actor is departed it is a no-op. A failure between
phases leaves committed prior phases behind, so the caller retries the delete; boot repair does not
replay the cascade.

`ReconcileActorsUseCase` iterates `OrgMachineStore.list()`, calls
`ActorDirectory.reconcileOrg(orgId)` per org in a try/catch, logs `actor.sync` with counts
(`agents`, `members`, `created`, `updated`, `departed`, `unchanged`) and `actor.sync.failed` per
failing org. A second boot with no changes reports every row as `unchanged`.

`ActorDirectory.ensureUserActor` re-checks current membership before reactivating. A removed member
cannot call any API to flip their tombstone back to `active`; only a new membership does that.

### 1.4 Delegates and owners

- An agent with `parent_id` is a delegate. Its actor has `listed = 0`.
- `GET /actors` and `org_directory` exclude delegates unless `includeDelegates=true`.
- The team card, `org_unit_get` member list and unit-derived teammate lists exclude delegates.
- Delegates still resolve by id for authorship, assignment validation and history.
- `agents.owner_actor_id` points at a user actor. Creation defaults: a user-created agent is owned by
  the invoking user; an agent-created agent inherits the creator's owner; an automation-created agent
  has no owner.
- Owner departure does not transfer ownership. The team card says "owner departed; ask the unit
  lead", "owner is inactive", "configured owner record is missing" or "no owner configured".
- `handle` is derived from the display name/login with `mentionSlug`; it is not unique and never
  identifies an actor.

## 2. Units and structure

The domain keeps the name `department`; the UI and documentation say "Structure" or "unit".

### 2.1 Shape and invariants

- `departments.parent_id` forms one tree. Create/update walks the parent chain, caps depth at 20 and
  refuses cycles (`DEPARTMENT_CYCLE` 422, `DEPARTMENT_DEPTH_EXCEEDED` 422).
- `departments.kind` is `division | department | team | squad`, cosmetic and Zod-validated.
- `department_members` is the single membership table:

```sql
department_members (
  org_id, department_id, actor_id, role, is_primary, joined_at,
  PRIMARY KEY (org_id, department_id, actor_id)
)
```

Two partial unique indexes enforce the invariants in SQLite and Postgres:
`department_members_one_lead` on `(org_id, department_id) WHERE role='lead'` and
`department_members_one_primary` on `(org_id, actor_id) WHERE is_primary=1`.

- At most one lead per unit. At most one primary unit per actor. Secondary memberships only affect
  listing and visibility.
- Deputies are optional and multiple. They are the first fallback when a lead is missing.
- A lead's authority applies to the unit regardless of the lead's own primary unit.
- A unit with children cannot be deleted (`DEPARTMENT_HAS_CHILDREN` 409). A leaf delete cascades its
  memberships and unit-scoped escalation policies; `issue_boards.department_id` becomes `NULL`;
  actor rows stay.
- `issue_boards.department_id` is the board's owning unit. `POST /boards` and `PATCH /boards/:id`
  accept `departmentId` (validated against the org, `null` clears it); `GET /boards` returns it and
  the board settings dialog edits it with the unit picker. Escalation for a board issue starts at
  this unit and walks its ancestors.

### 2.2 Writes and lead repair

`DepartmentMembershipService` is the only writer of unit membership, role, primary and lead state.
Every mutation runs in `OrgTransactionPort.runInTransaction(orgId, ...)`.

- `setLead` demotes the previous lead and promotes the target in one transaction. `leadActorId: null`
  clears the lead.
- Removing or demoting a lead calls `DepartmentLeadRepair`: the earliest-joined active deputy is
  promoted; otherwise the unit stays leaderless and an org-wide `structure` notice is written after
  commit with an actionable "set a lead" message.
- `departments.lead_agent_id` and `agents.department_id` are dropped after backfill.
- `AgentPublic.departmentId` is derived from the primary membership. `CreateAgentBody.departmentId` /
  `UpdateAgentBody.departmentId` remain convenience fields that move the primary membership through
  the service.

### 2.3 Chain resolution

`apps/server/src/app/domain/department/department-chain.ts` is a pure helper over the unit map and
memberships. It returns ordered `ChainStep { unit, lead, deputy, status }` values and issues.

- `accountable` (default for notifications and approval authority): nearest active **person** lead,
  else active person deputy, then the parent unit, up to the root. Agent leads are skipped, not
  errors.
- `any` (assignment targets): the lead of any kind, else an active deputy.
- Step status is `active`, `leaderless`, `departed-lead` or `cycle`.
- The org root (owners/admins) is resolved by the application through the membership directory, not
  by the unit tree.

`GET /orgs/:orgId/departments/:id/chain?mode=accountable|any` exposes the same resolution for the
structure preview.

### 2.4 Departure

`RemoveMembershipUseCase` and `DeleteAgentUseCase` run the departure handler:

1. Mark the actor departed.
2. Remove every unit membership; a lead removal triggers deputy promotion or the leaderless notice.
3. `AssignmentService.departActor` unassigns every open card assigned to the actor with
   `reason='departure'` (the ledger keeps the departed actor in `from_actor_id`).
4. The owning-unit human lead receives a personal `structure` notification listing the cards.

Boot reconcile marks actors with no current membership/agent row as departed, then
`RepairDeparturesUseCase` replays the departure handlers for every departed user actor: unit
memberships, open assignments with `reason='departure'`, and chat/group thread cleanup with owner
promotion. That closes a crash between the source write and the handlers; the per-actor queries make
the replay idempotent, so a second boot reports zero repairs.

## 3. Assignment and dispatch

### 3.1 One writer and one ledger

`AssignmentService` (`apps/server/src/app/application/issues/assignment.service.ts`) is the only
writer of assignment state and history. It resolves the target at call time, validates the actor,
writes one ledger row and the issue snapshot in one transaction through `IssueAssignmentPort`.

```ts
type AssignmentTarget =
  | { kind: 'actor'; actorId: string }
  | { kind: 'department-lead'; departmentId: string }
  | { kind: 'assignee-department-lead' };
```

- `actor`: must be active; an agent must also have `agents.status='active'`.
- `department-lead`: lead of the unit, else the earliest active deputy. A leaderless unit fails with
  `ASSIGNMENT_TARGET_UNRESOLVED` 422 and names the fix.
- `assignee-department-lead`: the current assignee's primary unit lead; fails when there is no
  assignee or no primary unit.

Issue snapshot: `assignee_actor_id`, `assigned_by_actor_id`, `assigned_at`. `created_by_actor_id` is
the acting actor at creation; automation leaves it `NULL`.

`issue_assignments` is append-only:

```sql
issue_assignments (
  id, org_id, issue_id,
  from_actor_id, to_actor_id, by_actor_id,
  reason,              -- manual | create | rule | escalation | departure
  rule_id, escalation_event_id, note, created_at
)
```

Indexes: `(org_id, issue_id, created_at)` and `(org_id, to_actor_id, created_at)`.

Behavior:

- Same actor as the current assignee: no-op, no ledger row, no notification.
- Unassign: one row with `to_actor_id = NULL`, snapshot cleared.
- Reassignment while an execution is `reserved` or active is refused with a 409 `CONFLICT` whose
  `details.code` is `IssueHasActiveRun`. With `stopActiveRun=true`, `IssueRunControlPort` cancels the
  run/releases the execution first; if an execution remains, the same error is returned.
- Assigning an agent that already runs this issue in this status is allowed; the guard does not
  restart it.

### 3.2 Dispatch

`IssueDispatchReader` computes a read-only `dispatch` state from the issue, board status category,
active execution and run status (`apps/server/src/app/domain/issue/issue-dispatch-state.ts`).

| Assignee | Column | Dispatch |
|---|---|---|
| Agent | non-started | `{kind:'agent', state:'idle', runId:null}`; no run until started |
| Agent | started | execution/run machine, `queued|running|needs_input|waiting|handoff|failed|idle` |
| Agent archived/inactive | any | `blocked`, no run |
| Person | any | `{kind:'human', actorId}`; no execution and no run |
| None | any | `{kind:'none'}` |

A person assignment writes a personal `assignment` notification with
`dedupe_key = assignment:<issueId>:<ledgerId>`, skipped when the assigner assigned themselves. An
agent assignment writes no notification row; the run carries the issue context.

`issue_nudge`, `issue_redispatch` and `fireTrail` remain agent-runtime concepts. On a person-assigned
card they fail with a 409 `CONFLICT` whose `details.code` is `IssueAssignedToHuman`; no execution is
created.

### 3.3 Rule vocabulary

`board_rules.actions` is JSON, migrated by `0047_rule_targets`:

| Old | New |
|---|---|
| `assign_agent {agentId, executionProfileId?}` | `assign {target, executionProfileId?}` |
| `notify_owner {text}` | `notify {targets[], text}` |
| `wake_agent`, `set_status`, `add_label`, `remove_label`, `unassign`, `stop` | unchanged |

- `assign` targets: actor, `department-lead`, `assignee-department-lead`.
- `notify` targets: actor, `department-lead`, `department-members`, `org-role`, `assignee`,
  `assignee-department-lead`, `author`.
- `author` resolves `created_by_actor_id`, then the mapped `created_by_user_id`, else
  `unresolved-target`.
- Conditions gain `assignee_kind: 'user' | 'agent' | 'none'`.
- `SaveBoardRuleUseCase` validates that the actor is active, the unit exists, the profile exists and
  the status exists. `author` is notify-only; multi-actor targets are rejected for `assign`.
- Preset teams keep `assign_role {roleKey, executionProfileId?}` in the template vocabulary; the
  stored `assign_agent` form is read as an alias and the preset use case writes
  `assign {target:{kind:'actor',actorId}}`. `notify_owner` is a preset compatibility alias only:
  preset parsing accepts it and rewrites it to `notify {targets:[{targetKind:'org-role',role:'owner'}],
  text}`, while `SaveBoardRuleUseCase` accepts the new `assign`/`notify` vocabulary and does not
  write the old tokens. Historic board JSON is rewritten by `0047_rule_targets`; the Appendix B
  sweep permits `assign_agent`/`notify_owner` only in presets and migrations as this exception.

The rule engine stays pure. `engineRefs` is built from one batch read and exposes
`resolveAssignTarget`, `resolveNotifyTargets` and `assigneeKind`. Rule skips gain
`unresolved-target`, `departed-target` and `unsupported-target`. Rules run before the level-triggered
escalation sweep reads the resulting state. `fireIssueRules` and `run-settled-rules` persist the
rule outcome (assignee/status/labels/events) before best-effort notification delivery; a notification
failure is logged as `rule notification failed after rule outcome persisted` and does not roll back
the persisted state.

## 4. Escalation

### 4.1 Level-triggered model

A policy belongs to the org (`department_id IS NULL`) or one unit and covers one event. A step is an
absolute offset from the event's anchor plus a target and an action. There is no timers table and no
writer hook; a Croner sweep evaluates current state every 30 seconds.

Wave 1 events (`apps/server/src/app/infra/escalation/*-subject.provider.ts`):

| Event | Subject | Predicate | Anchor |
|---|---|---|---|
| `issue.unassigned` | issue | no assignee, open, board status category `started` | `issues.updated_at` |
| `issue.stalled` | issue | assignee set, open, `started`, no execution in `reserved|active` | max of issue `updated_at`, latest comment, latest execution `updated_at`, latest assignment `created_at` |
| `issue.overdue` | issue | `due_date` set, open, not finished/cancelled | due date (see 4.6) |
| `approval.pending` | approval | `status='pending'` | `approvals.created_at` |

The stalled provider prefilters by `issues.updated_at < cutoff` (a necessary condition) and then
computes the derived activity timestamp, so the candidate query stays indexed.

### 4.2 Due, claims and effective_from

A step is due when `now >= anchor + after_minutes` **and** `anchor >= policy.effective_from`.

- `effective_from` is set on create, when a PATCH sends `enabled: true`, and on any step edit. It
  prevents a policy edit or enable from backfilling old subjects; in-flight escalations of that
  policy end and restart at the next anchor.
- Each `(step, subject, anchor)` fires once, enforced by the unique claim index
  `escalation_events_claim`. The claim row is the lock; there is no application mutex between
  workers.
- A new anchor (activity, reassignment, status change) makes the subject eligible again. This is the
  whole "restart on activity" mechanism.
- Steps are all evaluated on every sweep, so a skipped or failed earlier step never blocks later
  steps.
- A claim stuck in `claimed` for 10 minutes is retried while `attempts < 3`, then marked `failed`
  with `last_error='stale-claim'`.

### 4.3 Winning policy and owning unit

One policy per event per scope, enforced by two partial unique indexes. Resolution walks the
subject's owning unit and its ancestors; the nearest **enabled** unit policy wins, else the org
policy. A disabled unit policy does not shadow the enabled org fallback. No stacking. The org
policy's exclusion set is built from enabled unit policies only, so a paused unit policy does not
suppress the org fallback for that subtree.

Owning unit:

- Issue: `issue_boards.department_id`, else the assignee's primary unit, else none.
- Approval: the requesting agent's primary unit, else its parent agent's primary unit, else none.

The application re-checks the winning policy after the provider's unit filter. The org policy sweeps
with an `exclude` filter for units covered by a more specific policy for the same event.

### 4.4 Targets and actions

Targets are resolved at fire time and never stored resolved.

| Kind | Resolution | `notify` | `assign` |
|---|---|---|---|
| `subject-lead` | accountable lead from the owning unit upward | yes | yes (first actor) |
| `assignee` | the person assignee, or the assigned agent's owner | yes | no |
| `assignee-department-lead` | lead of the assignee's primary unit | yes | yes |
| `department-lead` + unit | lead of that unit | yes | yes |
| `lead-chain` + optional start unit | every accountable lead up the chain | yes | first only |
| `org-role` + `owner|admin` | active people holding `org.delete` / `org.update` | yes | no |
| `department-members` + unit | all active people in the unit | yes | no |
| `actor` + id | that active actor | yes | yes |

- `notify` fans out, capped at 50 recipients. The excess is logged and reported as truncated.
- `assign` needs one actor. Assigning the current assignee is skipped (`same-assignee`).
- `set_status` sets the issue status through the normal status use case.
- A resolution with no actor records `skipped` with a reason and later steps still run.
- Approval escalation is notify-only; `assign`/`set_status` and issue-only targets are rejected on
  save with `ESCALATION_INVALID_STEP` 422.
- Max 10 steps per policy. `after_minutes` is an integer; negative values are allowed only for
  `issue.overdue`.

### 4.5 Manual escalation

`POST /orgs/:orgId/issues/:issueId/escalate` first returns a preview (`confirm=false`) and fires only
with `confirm=true`. It fires the first step of the winning policy that has no terminal event for
the current anchor through the same claim path. With nothing pending it returns 409
`ESCALATION_NO_PENDING_STEP` with the reason and the options `reassign` / `edit-policy`. If the
scheduled sweep already claimed the planned step, or a step that `advance` would skip, it returns
409 `ESCALATION_STEP_IN_FLIGHT` with `retry` / `reassign`; `advance` never skips a claimed/in-flight
step. The agent tool `issue_escalate` exposes the same preview/fire split and requires `confirm=true`
to fire.

### 4.6 Due-date semantics

`issueDueDateAnchor` (`apps/server/src/app/domain/escalation/escalation-due.ts`):

- A date-only `YYYY-MM-DD` becomes local end of that day, 23:59:59.999, converted to UTC ISO.
- A timestamp string is parsed and normalized to UTC ISO.
- Invalid dates are ignored by the overdue provider.
- Negative `after_minutes` means "N minutes before the due date" and is allowed only here.

### 4.7 Defaults and worker

Defaults are seeded lazily by `EscalationPolicyService.ensureDefaults` on the first policy read or
the first 30-second escalation sweep. `escalation_seed_state` is a per-org claim marker: the first
call inserts the marker and the missing org-level policies with `effective_from = seed time`, so
historical subjects are never backfilled. Later calls are no-ops; deleting a default policy after
the marker does not recreate it. An org that already has custom policies when the marker is first
claimed receives only the missing event defaults.

Default policies:

| Event | Step 1 | Step 2 | Step 3 |
|---|---|---|---|
| `issue.unassigned` | 2 h `subject-lead` | 24 h `lead-chain` | 72 h `org-role owner` |
| `issue.stalled` | 24 h `assignee` | 72 h `subject-lead` | 7 d `org-role owner` |
| `approval.pending` | 1 h `subject-lead` | 8 h `org-role admin` | - |

`EscalationWorkerAdapter` runs `*/30 * * * * *`, one `sweeping` guard, one try/catch per org, logs
`escalation.org.swept` and `escalation.org.failed`, and never makes a network call. One org's
failure does not stop the others. Per-event logs carry org, policy, step, subject, target, result
and duration. The provider query limit is 50 subjects per policy step per tick.

## 5. Notifications, inbox and approvals

### 5.1 Notifications

`packages/contracts/src/notifications.ts`:

```ts
type NotificationKind = 'system' | 'assignment' | 'mention' | 'escalation' | 'structure' | 'agent';
type NotificationSourceKind = 'issue' | 'thread' | 'approval' | 'run' | 'actor' | 'unit' | 'system';
```

`notifications` gains `recipient_actor_id`, `kind`, `source_kind`, `source_id`, `dedupe_key` and
`delivered_at`.

- `recipient_actor_id IS NULL` is an org notice: legacy rows and addon inbox writes without a target.
  It keeps the shared `read_at`, appears read-only in the inbox, and is excluded from a person's
  unread count.
- `NOT NULL` is personal: only that actor sees it, and `read_at` is per row.
- `dedupe_key` is unique on `(org_id, recipient_actor_id, dedupe_key)` where the key is not null.
  Assignment uses `assignment:<issueId>:<ledgerId>`; escalation uses
  `escalation:<eventId>:<actorId>`; thread mentions use `mention:<messageId>:<actorId>`; other
  writers default to `<kind>:<sourceId>:<actorId>`. A conflict is logged as `notification.dedupe` and
  produces no second SSE frame.
- `delivered_at` is set when a run consumes the item through `my_inbox`; `read_at` is set when the
  person reads it.
- One fan-out is capped at 50 recipients (`NOTIFICATION_FANOUT_MAX_RECIPIENTS`); excess is logged as
  `notification.fanout.truncated`.
- Notification and SSE failures never roll back primary state.
- There is no per-chat-message notification kind; thread unread state is the channel for chat.

### 5.2 Inbox

`InboxService` unions personal notifications with approvals the actor can decide. Item ids are
`notification:<id>` and `approval:<id>`. Read applies to notifications only; approvals are decided,
not marked read.

- `GET /orgs/:orgId/inbox` filters by `kind`, `status=unread|history`, cursor and limit (default 50,
  max 200).
- `POST /inbox/notifications/:id/read` marks one personal notification read; org notices and another
  actor's rows return 404 `INBOX_ITEM_NOT_FOUND` with an explanation.
- `POST /inbox/read-all` marks all personal notifications read and returns the updated count.
- The unread count is personal notifications plus eligible pending approvals.
- Approvals are not duplicated as notification rows; escalation history lives in
  `escalation_events` and the issue drawer.
- Inbox and `GET /approvals` resolve eligibility before applying the response limit through one
  shared `EligibleApprovalsReader`. It reads the store in internal pages of 500 and stops after a
  10,000-row safety scan. Residual: with more than 10,000 newer ineligible rows, an older eligible
  approval can be absent from the page; narrow by status/kind or advance the inbox cursor. The
  unread count uses the same cap.

### 5.3 Approval target and authority

Target at request time (`ApprovalTargetResolver`), first active match wins:

1. The person who started the run (`runs.started_by_user_id` -> actor).
2. The agent's owner.
3. The first accountable person lead/deputy up the requesting agent's chain.
4. The oldest active org owner (`org.delete`).
5. The oldest active `desk.write` holder.
6. `NULL` when no candidate resolves (logged as `approval target unresolved`). `NULL` is intended
   for legacy rows; a new row reaches it only in an org with no active owner, lead, owner link or
   desk writer.

Step 5 is a deliberate deviation from plan 3.8. Without it, a new approval in an org with no
owner/lead/owner link, but with an active `desk.write` person, would stay `NULL` and fall outside the
normal target rule even though a desk writer is the only person who could act on it. Targeting the
oldest active desk writer keeps a new approval resolvable; `NULL` remains only when no active
`desk.write` person exists.

REST `POST /approvals` is guarded by `OrgAccessGuard` and `DeskWriteGuard`, and
`RequestApprovalUseCase` re-checks `desk.write` against the principal. A viewer or a principal from
another org gets 403; the controller derives the acting principal rather than trusting the body. The
addon host path `approvals.request` is unchanged: it calls `ApprovalRequestService` directly from the
trusted host service and does not pass through the HTTP guards.

Authority (`approval-eligibility.ts`) is computed, never stored. A person can decide when they are:
the target, the agent's owner, an accountable lead/deputy in the requesting agent's chain, or an
`org.update` holder. Agents never decide (`APPROVAL_FORBIDDEN` 403). Legacy rows with
`target_actor_id IS NULL` stay decidable by any `desk.write` holder.

Every decision path carries an acting actor:

- REST `POST /approvals/:id/decide`.
- Web respond/reject (`RespondRunUseCase`); a non-approval `ask_user` park needs thread write access.
- Transport answers through `TransportSessionAsk.tryAnswer`.

`decided_by` keeps the surface string; `decided_by_actor_id` is the person. System cancellations set
`decided_by='system'`, `decided_by_actor_id=NULL`.

`GET /approvals` and the inbox return only eligible approvals (subject to the 10,000-row scan cap in
5.2); `org.update` holders see all within that cap.

### 5.4 Transport answers

SDK `TransportMessage` gains an optional `from: {providerUserId, displayName?}`. `TransportActorResolver`:

1. If `from` is present, resolve it through `IdentityLinkRepository.findByIdentity(provider, id)` and
   `ActorDirectory.ensureUserActor`.
2. If the link resolves to a user with an active membership, attribute the answer.
3. If `from` is missing or unlinked, and the org has exactly one active person, attribute to that
   person.
4. Otherwise refuse, send a chat message with a deep link to the approval, and decide nothing.

There is no service-token bypass. A linked user who is no longer an active member is refused with
"linked to a user who is not an active member".

### 5.5 SSE audience

`EventsWatchHub.publish(orgId, topic, data, audience)` takes an explicit audience:

- `{kind:'org'}` for org-visible frames.
- `{kind:'actors', actorIds}` for personal notifications, eligible approvals and `members` threads.

The hub filters at publish and at replay. Replay skips frames the subscriber cannot see and keeps the
sequence monotonic; clients must treat `seq` as monotonic, not contiguous. The serializer never emits
`audience`. Subscribers carry their actor id; a subscriber without one sees only org frames.

Sensitive topics (`notifications`, `approval`, `thread-events`, `thread-log-changed`,
`thread-files-changed`, `thread-error`, plus `notification.*`/`approval.*`) published without an
audience are dropped and logged as `sse.frame.dropped` (fail closed).

### 5.6 Addon automation inbox targets

An addon trigger or platform subscription with `channel='inbox'` carries a `recipient` object:
`{}` for an org notice, `{actorId}`, `{departmentId, targetKind:'department-lead'|'department-members'}`
or `{targetKind:'org-role', role:'owner'|'admin'}`. `automation_create`/`automation_update` validate
the target at save through `NotificationTargetResolver`; the Automations editor
(`subscription-target-field.tsx`) uses the same four choices and an actor/unit picker, and shows the
readiness error before submit. At fire the target resolves again; a departed actor, deleted unit,
leaderless unit or empty role fails with a named fix instead of silently writing nothing. The
resulting notification is personal (`recipient_actor_id` set) and one fire fans out at most 50
recipients.

## 6. Threads and chat

### 6.1 Kinds and visibility

| Kind | Members | Agent | Default visibility | Purpose |
|---|---|---|---|---|
| `direct` | exactly 2 people | none | `members` | person-to-person DM |
| `chat` | 1 person + 1 active agent | required at creation; absent, archived or inactive agents are rejected | `members` (new) | personal agent conversation |
| `group` | 2+ actors, any mix | optional | `org` | channel |
| `issue` | one runtime agent per thread | required | `org` | agent transcript for an issue |

`origin` is `user` or `automation`: the automation form marks the dedicated thread it creates, and the sidebar groups those threads under **Runs**. Reusing an existing user thread as a trigger target does not change its origin.

`visibility` is `org` (any `desk.read` holder reads, `desk.write` writes) or `members` (member actors
only). Linked external reads (`linkedExternalRead`) are deferred to Wave 2 external guests and the
flag is false in this branch; a `members` thread is read by member actors and by `member.manage`
holders only when it has no active owner. Opening a `members` thread without access returns
`THREAD_FORBIDDEN` 403, never an empty transcript. An orphan `members` thread (no active owner) is
visible to `member.manage` holders for repair.

`issue` always resolves to `org` through `effectiveThreadVisibility`; its
stored visibility cannot be changed (`THREAD_KIND_IMMUTABLE` 409).

### 6.2 Direct messages and chats

- `direct` carries `dm_key` = the two actor ids sorted and joined with `:`, unique per org. Membership
  is immutable.
- `POST /threads/dm` with a person returns the existing direct thread or creates one with both
  members.
- With an agent it returns the caller's most recent `chat` with that agent, or creates one. Agent
  chats are not deduplicated; "New chat" always creates a new one.
- A new `chat` created by a person is owned by that person and private (`members`). The owner can
  "Share with org" (`PATCH /threads/:id/visibility`). Legacy chats migrated as `org`.
- Group: creator is owner; owners and `member.manage` holders manage members; members can leave; the
  last owner cannot leave or be demoted without a transfer; removing the last owner promotes the
  oldest active member. `auto_reply_agent_id` must reference an agent member and is repointed or
  cleared when that member is removed.
- Departure: `ThreadDepartureService` removes a departed person from `chat` and `group` threads and
  promotes the oldest active remaining member when the thread has no owner. If no active member
  remains, the `members` thread stays orphaned for a `member.manage` holder to repair. `direct`
  membership is immutable, so a departed DM participant stays in the member list for history.

### 6.3 Read state and unread

Membership (`thread_members`) and read state (`thread_read_states`) are separate tables.

```sql
thread_members (org_id, thread_id, actor_id, role, joined_at,
  PRIMARY KEY (org_id, thread_id, actor_id))
thread_read_states (org_id, thread_id, actor_id, last_seen_at, muted_at,
  PRIMARY KEY (org_id, thread_id, actor_id))
```

Unread for an actor is `threads.updated_at > COALESCE(read.last_seen_at,
MAX(thread.created_at, actor.created_at))` and the thread is not muted by that actor. Sending a
message marks the thread read for the sender. `PATCH /threads/:id/read-state` sets `read` and/or
`muted`; this is a read-surface action, so `desk.read` is enough and a viewer can mute or advance
`lastSeenAt` without `desk.write`. Mute suppresses the badge without deleting messages. The summary
returns the caller's own `lastSeenAt` and `mutedAt`; each member row carries the same per-actor mute
state.

### 6.4 Mentions and responders

- The composer sends `mentionedActorIds` (max 20). Every id must be a thread member, else
  `MENTION_TARGET_NOT_MEMBER` 422. The queue stores the ids in
  `thread_message_queue.mentioned_actor_ids` as JSON; a remote placement envelope carries the same
  optional `mentionedActorIds` and the placed run event keeps them, so provider/external messages
  do not fall back to name parsing when the ids are present.
- Old fleet workers that predate the field ignore it when they deserialize a newer envelope; the
  stored user message then has no `mentionedActorIds` and responder/notifier resolution falls back
  to the text parser. This is accepted until the worker version handshake ships.
- Provider/external messages and old clients fall back to the text parser, which resolves member
  names and handles and ignores fenced code.
- `resolveResponders` order: explicit agent mention, replied-to agent, `auto_reply_agent_id`, the
  single agent of a `chat`. No responder means the message is stored with no run
  (`{status:'stored', reason:'no_responder'}`).
- In responder mode `mention`, a `chat` message that addresses nobody is stored and does not start a
  run.
- A person mention writes a personal `mention` notification through `ThreadMentionNotifier`, with
  `dedupe_key = mention:<messageId>:<actorId>`. Only active people receive it; agents receive none.

### 6.5 Authorship and legacy migration

- `ThreadAuthor` in `thread-transcript.store.ts` has an optional `actorId`; app-user messages store
  provider, provider user id, actor id and display name via `appUserAuthor`. Agent messages store the
  agent actor id.
- `issue_comments.author_actor_id` is added; agent comments are backfilled; historical human
  comments without an actor render as "Team member"; new comments carry the actor.
- `board_rules.created_by_actor_id` is added and backfilled from `created_by_user_id` when an actor
  exists.
- Run attribution keeps `started_by_user_id` / agent id; no new run columns.

P6 migration:

1. Rebuild `threads` with `visibility` and `dm_key`; drop `last_read_at`; all existing threads become
   `visibility='org'`.
2. Create `thread_members` / `thread_read_states`.
3. Copy `thread_agents` into `thread_members` through the agent actor; missing actors are skipped and
   warned.
4. Seed read state for active user actors where old `last_read_at >= updated_at`.
5. Fold `thread_participants` rows with `provider='app'` into `thread_members`; keep the rest as
   legacy external participants.
6. Drop `thread_agents`.
7. Fail the org migration if a child row count changes unexpectedly.

### 6.6 Thread SSE

`ThreadAudienceResolver` resolves an org thread to `org` and a `members` thread to its current member
actor ids. It caches per `(org, thread)`, capped at 5,000 entries, and is invalidated by membership
and visibility writes. A `members` thread with zero members resolves to `null`; sensitive frames for
it are dropped and logged. `ThreadWatchPublisher` serializes per-org event publication so frames for
one thread keep order.

## 7. Agent surface

### 7.1 Directory pack (opt-in)

`packages/harnesys/src/packs/directory/` adds a read-only `directory` pack:

- `org_directory`: actors and units; filters `query`, `kind`, `departmentId` (subtree),
  `includeDelegates`; returns at most 100 actors and 200 units and sets `truncated`.
- `org_unit_get`: unit detail, lead, members with role/primary, parent chain; delegates excluded;
  missing/departed/inactive lead returns an actionable warning.

The pack is not on by default. An existing or new agent gets it only with
`packs.directory = true`. Writes stay in the structure use cases and require `member.manage`.

### 7.2 Issue and inbox tools

- `issue_assign` (issues pack): assigns to actor / unit lead / assignee unit lead, returns the
  resolved assignee and dispatch state, and requires explicit `stopActiveRun` to replace an active
  run.
- `issue_escalate` (issues pack): previews the applicable policy and next step; `fire` requires
  `confirm=true`; a no-pending-step result includes the reason and reassignment option; a
  scheduler-claimed (in-flight) step returns a retryable `ESCALATION_STEP_IN_FLIGHT` conflict and
  `advance` never skips it.
- `my_inbox` (core pack): `list` returns personal notifications and marks them delivered;
  `acknowledge` marks ids read; org notices are never acknowledged by the tool. Limits 1-50, default
  20.
- Existing issue tools accept `assigneeActorId` as canonical and `assigneeAgentId` as a deprecated
  agent alias. `issue_get` returns `assignee {id, kind, displayName}`, `dispatch` and `assigneeKind`.
- `thread_*` tools use member actors; the `threads` pack still exposes agent members for runtime
  routing.

### 7.3 Team card

At run start the runtime adds one compact `<team>` note from one directory query plus one unread
summary:

```
You are Reviewer, an agent in unit Platform (lead: Anna Petrova, person).
Teammates: Ivan Petrov (person), Coder (agent), Anna Petrova (person, lead).
Parent: Engineering (lead: Sergey Volkov, person).
Open inbox: 2 (1 assignments, 1 mentions).
```

Limits: 12 teammates, immediate parent unit only, delegates excluded. With no unit the note says
`independent agent`; the owner line handles missing, departed and inactive owners. The inbox line is
present only when the agent has the core pack with `my_inbox` enabled.

Pack registration is wired through `CORE_PACKS`/`ORG_PACK_NAMES`, `HOST_WIRED_PACKS`,
`registrationForPack`, `org-pack-requirements` and `wire-org-packs`. Existing agents gain new
`issues`/`threads` tools automatically; `directory` stays opt-in.

### 7.4 Org-admin pack (master configuration)

`packages/harnesys/src/packs/org-admin/` is an opt-in, root-level configuration pack. It is not on by
default and is intended for one designated master/configuration agent, never for worker agents,
delegates or broad role presets. Host/main runtime only: the fleet path does not register this pack,
so a fleet-placed run with `org-admin` granted gets zero `org_*` tools and the fatal
`pack "org-admin" is not registered by the host`; remove the pack or move the agent to the host.
Every write goes through the same structure, membership, agent-registry, board and escalation paths
as the owner UI, so the org keeps one writer per concern.

| Area | Tools | Behavior |
|---|---|---|
| Units | `org_unit_create`, `org_unit_update`, `org_unit_delete`, `org_unit_chain` | Tree with depth 20 and cycle checks; leaf delete (`confirm=true`) cascades memberships and unit policies and clears board owners; a unit with children is refused. |
| Unit membership | `org_unit_member_add`, `org_unit_member_update`, `org_unit_member_remove` | One lead, multiple deputies, one primary unit per actor; lead removal/demotion promotes the earliest active deputy or leaves the unit leaderless with a structure notice. |
| Primary unit | `org_actor_primary_unit_set` | Sets or clears the single primary membership; affects the team card, unit-lead assignment, approval chain and escalation fallback. |
| People access | `org_member_list`, `org_member_update`, `org_member_remove` | A role preset or a full capability set replaces the current access; the role label is derived from the set. The last-owner guard refuses a change or removal that would leave no `org.delete` holder. Offboarding departs the actor, removes units, unassigns open cards with reason `departure` and revokes sessions. |
| Agent owners | `org_agent_owner_set` | Owner must be an active person actor; `null` clears. Owner departure does not transfer ownership. |
| Board owner | `org_board_unit_set` | Sets `issue_boards.department_id` or clears it; existing rules and issues are unchanged. Issue escalation starts at that unit. |
| Escalation | `org_escalation_policy_list/create/update/delete/preview`, `org_escalation_events` | One policy per event and scope, 1–10 steps. Defaults seed once (3 policies / 8 steps); a disabled unit policy falls through to the enabled org policy; a step edit or re-enable resets `effectiveFrom` with no backfill. Events are the audit trail. |

What the pack cannot do: decide approvals (person-only authority, unchanged from 5.3), invite people
or manage passwords (human flows on the People page), connect apps or credentials, configure DM or
group chat membership, or fire an escalation. Manual firing remains `issue_escalate` in the `issues`
pack; this pack edits policy definitions. Board rules remain `board_rule_save`; `org_board_unit_set`
only changes the owning unit. The master agent needs the `directory` pack for actor/unit ids, the
`agents` pack for a non-directory agent id, and the `issues` pack for board or rule work.

Changes are immediate: there is no staging or undo. A destructive call requires `confirm=true` and
must reflect the owner's exact request. Membership changes are written to the identity audit ledger;
escalation events record what fired, skipped or failed. A pack holder still cannot act as a person
approver, create a session or bypass `OrgAccessGuard`; those remain human surfaces.

### 7.5 Agents pack: host writes, placed reads

`agents_list`, `agents_create`, `agents_create_subagent`, `agents_update`, `agents_delete` and
`tools_catalog` are host tools. Write access is explicit in `OrgAgentsCatalogDeps.writes`:

- `{ kind: 'local', createAgent, deleteAgent, actors, transactions }` on the host. `orgPackInputs`
  builds it through `hostAgentWrites`: `deleteAgent` calls `AgentDeletionService` with
  `activeRuns: 'refuse'`, and the service instance arrives through
  `AgentDeletionToolsModule`/`AgentDeletionToolsProvider`. The module loads from `ApiModule` before
  `RuntimeModule`; a missing service makes runtime open fail with an explicit error instead of
  silently disabling writes.
- `{ kind: 'unavailable', reason }` on placed/fleet runs (`placedWireDeps`), because the placed
  runtime owns only a read-only snapshot. `list`, `get`, `listDefinitions` and `tools_catalog` still
  work; `agents_create`, `agents_update` and `agents_delete` return the reason as an actionable
  error. There is no silent fallback and no local agent write path on the fleet side.

`OrgAgentsCatalogPort.remove` keeps the delegate check (`agent.parentId === scope.agentId`) and then
calls `deleteAgent`; it never deletes the agent row itself. An active-run conflict from the service is
mapped to `{ error }` so the pack tool reports it without failing the run. `agents_update` and
`agents_create` are likewise host-runtime only; the placed/fleet error tells the agent to use the
host runtime or the project UI.

## 8. Permissions and errors

### 8.1 Capability matrix

Role presets are unchanged. There is no new capability.

| Surface | Read | Write |
|---|---|---|
| Actor directory, people, org chart | `desk.read` | none; structure writes need `member.manage` |
| Agents (list/get/capabilities) | `desk.read` (`OrgAccessGuard` + `DeskReadGuard` on the controller) | create/from-preset/update/delete: `DeskWriteGuard`, and the use cases require `desk.write` + `agent.manage` when a principal is present; internal callers without a principal stay trusted |
| Issues, boards, labels, rules | `desk.read` (`DeskReadGuard`) | `desk.write` (`DeskWriteGuard`) on create/update/delete/status/archive/comment/dependency/attachment/rule and board status routes |
| Assignment (`/assign`, `/unassign`, ledger) | `desk.read` | `desk.write` |
| Structure (units, membership, lead) | `desk.read` | `member.manage` |
| Org-admin pack (agent) | pack grant; active acting agent | pack grant; active acting agent; last-owner guard. No person-capability check and no approval/invite/credential/chat surface. |
| Escalation policies | `desk.read` | `org.update` |
| Escalation events, issue escalate | `desk.read` | `desk.write` to fire; preview is read |
| Approvals | eligible (5.3) | REST create: `OrgAccessGuard` + `desk.write` + principal; decide per 5.3; addon host path unchanged |
| Preset teams | n/a | `OrgAccessGuard` + `desk.write` + `agent.manage` in both controller and use case; zero-rule boards are not exempt |
| Threads | access policy (6.1) + `desk.read` | access policy + `desk.write`; read-state/mute needs only `desk.read` |
| Inbox | own notifications + eligible approvals (`desk.read`) | own notifications only |
| Addon automation `notify` target | n/a | channel connection + resolvable target |

`AgentsController` carries `OrgAccessGuard` + `DeskReadGuard` at class level and adds
`DeskWriteGuard` on create, from-preset, update and delete; `CreateAgentUseCase`,
`CreateAgentFromPresetUseCase`, `UpdateAgentUseCase` and `DeleteAgentUseCase` re-check
`agent.manage` + `desk.write` through `assertAgentWriteAccess` when a principal is present. A viewer
can list/read agents but every viewer or cross-org write is 403; principal-less internal callers are
trusted.

Issue and board controllers carry `OrgAccessGuard` plus the read/write guard on every route; the
`collaboration-permissions.spec.ts` table asserts the class/method wiring. The viewer write answer
is the guard message `desk.write capability is required` (403). Legacy issue/board routes are in
this same controller set, so they are no longer an exemption. `TeamsController` carries
`OrgAccessGuard` and `DeskWriteGuard`, and `CreateTeamFromPresetUseCase` independently requires
`desk.write` plus `agent.manage`; a preset board with zero rules still passes through both checks.

The acting actor is always derived server-side: a user principal becomes the user actor; an agent
tool call's `CapabilityScope.agentId` becomes the agent actor. A request body may name a target,
never the actor acting.

### 8.2 Error envelope and codes

All errors use `{statusCode, errorCode, message, path, timestamp, traceId?, details?}`. Codes are
quoted from the domain errors; some legacy issue guards carry the specific code in `details.code`
while the envelope code stays `CONFLICT`.

| Error | Status | Envelope code |
|---|---|---|
| Actor missing | 404 | `ACTOR_NOT_FOUND` |
| Actor departed | 409 | `ACTOR_DEPARTED` |
| Actor inactive | 409 | `ACTOR_INACTIVE` |
| Actor kind mismatch | 422 | `ACTOR_KIND_MISMATCH` |
| Unit has children | 409 | `DEPARTMENT_HAS_CHILDREN` |
| Unit cycle | 422 | `DEPARTMENT_CYCLE` |
| Unit depth exceeded | 422 | `DEPARTMENT_DEPTH_EXCEEDED` |
| Unit leaderless | 409 | `DEPARTMENT_LEADERLESS` |
| Unit membership invalid | 422 | `DEPARTMENT_MEMBERSHIP_INVALID` |
| Assignment target unresolved | 422 | `ASSIGNMENT_TARGET_UNRESOLVED` |
| Assignment blocked by an active run | 409 | `CONFLICT`, `details.code='IssueHasActiveRun'` |
| Nudge/redispatch on a person card | 409 | `CONFLICT`, `details.code='IssueAssignedToHuman'` |
| Escalation step invalid | 422 | `ESCALATION_INVALID_STEP` |
| Escalation has no pending step | 409 | `ESCALATION_NO_PENDING_STEP` |
| Escalation step already claimed/in-flight | 409 | `ESCALATION_STEP_IN_FLIGHT` |
| Escalation target unresolved (preview) | 422 | `ESCALATION_TARGET_UNRESOLVED` |
| Thread forbidden | 403 | `THREAD_FORBIDDEN` |
| Thread kind immutable | 409 | `THREAD_KIND_IMMUTABLE` |
| Thread member invalid | 422 | `THREAD_MEMBER_INVALID` |
| Mention target not a member | 422 | `MENTION_TARGET_NOT_MEMBER` |
| Inbox item not found | 404 | `INBOX_ITEM_NOT_FOUND` |
| Notification not found | 404 | `NOTIFICATION_NOT_FOUND` |
| Approval forbidden | 403 | `APPROVAL_FORBIDDEN` |
| Org schema newer than code | 503 | `ORG_SCHEMA_VERSION_UNSUPPORTED` |
| Backup before migration failed | 503 | `ORG_MIGRATION_BACKUP_FAILED` |

Pagination is cursor `(createdAt, id)`, default 50, max 200. Idempotency is provided by same-actor
assignment no-op, `dm_key`, notification dedupe, the escalation claim index and approval
`decision_seq`.

## 9. Persistence and migrations

SQLite now has the same ledger shape as Postgres: `org_schema_migrations(version TEXT PRIMARY KEY,
applied_at TEXT NOT NULL)`. Team collaboration versions applied in order:

| Version | Change |
|---|---|
| `0042_actors` | `actors`; ledger introduced for SQLite |
| `0043_structure` | `department_members`, unit `kind/description`, `agents.owner_actor_id`, `issue_boards.department_id`; backfill leads/members; drop `departments.lead_agent_id`, `agents.department_id` |
| `0044_notifications` | notification recipient/kind/source/dedupe/delivered columns and indexes; approval target/decision actor; issue comment author actor |
| `0045_assignments` | `issue_assignments`; rebuild `issues` with actor assignment columns; drop `assignee_agent_id`; backfill one ledger row per legacy assignee; `board_rules.created_by_actor_id` |
| `0046_escalations` | policies, steps, events and indexes; two issue sweep indexes |
| `0047_rule_targets` | rewrite rule JSON `assign_agent` -> `assign`, `notify_owner` -> `notify`; drop unmappable assigns and disable emptied rules |
| `0048_threads` | rebuild `threads` with visibility/dm_key; `thread_members`, `thread_read_states`; copy agents; seed read states; fold app participants; drop `thread_agents` |
| `0049_escalation_seed_state` | `escalation_seed_state` org marker; first read/sweep claims it and inserts missing default policies |
| `0050_queue_mentions` | `thread_message_queue.mentioned_actor_ids` |

User actors are seeded idempotently on every migration pass: `0042_actors` seeds on first creation,
and `runOrgMigrations` runs the same `insertUserActorSeeds` inside each not-yet-applied version after
`0042` when the identity membership seeds are present. The identity read is owned by
`infra/identity-sqlite/identity-user-actor-seed.ts`; the org side imports it, so the org migration
does not reach into identity internals. This covers pre-P1 databases and the old-code P2 backup case
where `0042` is already recorded but actors are missing: the next version (`0043`) seeds the users
before P4/P6 run. A database already at the latest version with no actors relies on the boot
reconcile, which creates them, but no later migration still depends on them.

Gate housekeeping in this slice split `notification.store.ts` and `org-sql.ts` under the file-size
limit, regenerated the widget skill references and kept `biome check` clean; no behavior changed.

The runner (`org-migration-runner.ts`) ensures the ledger, refuses a stored version newer than the
code, runs `BEGIN IMMEDIATE`, verifies `PRAGMA foreign_key_check`, inserts the version in the same
transaction, and restores `foreign_keys=ON` in `finally`. Destructive steps take
`foreign_keys=OFF` before the transaction and back up first with `VACUUM INTO`; the latest 3 backups
per org are kept (`org-migration-backup.ts`). A failed backup aborts the migration with
`ORG_MIGRATION_BACKUP_FAILED` 503.

`issues` (P4) and `threads` (P6) are rebuilt in place: create `<table>_new` from the live DDL plus
the delta, copy rows, recreate indexes, drop the old table, rename, compare child row counts and run
`foreign_key_check`. Any failure rolls back and leaves the old table intact; only that org fails, with
a 503. Postgres never copies a table; its migrations are additive `ALTER`/`CREATE` plus backfills and
run in one transaction with an advisory lock.

Postgres twins use the same version namespace: `postgres-actors-`, `postgres-structure-`,
`postgres-notifications-`, `postgres-assignments-`, `postgres-escalations-`,
`postgres-rule-targets-`, `postgres-threads-` and `postgres-escalation-seed-migrations.ts`. Every
table carries `org_id`; composite primary keys and foreign keys are org-scoped. The static parity
spec (`postgres-wave1-parity.spec.ts`) checks versions, tables and columns; the round-trip specs
skip without `DATABASE_URL`. See `docs/PERSISTENCE_LAYER.md` section 11.32 for the inventory and the
unverified items.

The backup is the rollback path. Code rollback after a P2/P4/P6 rebuild requires restoring the
backup; the ledger version guard blocks an old binary from serving a newer org. The release note has
the per-phase backup, rollback and restore drill.

## 10. Operations

### 10.1 Boot sequence

1. Resolve config, open the machine/identity/org registry.
2. Ensure per-org schema and run the ledger migration when an org is first opened.
3. Reconcile the org registry and seed presets.
4. Ensure the owner from env when configured.
5. Reconcile actors for every org (`actor.sync`); failures are isolated per org. An agent actor whose
   `agents` row is gone is departed here.
6. Replay departure repairs for departed user actors (units, open assignments, chat/group threads);
   a clean boot reports zero. Agent-deletion cascades are not replayed at boot: an interrupted delete
   is retried through `DELETE /agents/:agentId` or `agents_delete`, whose `AgentDeletionService` is
   idempotent.
7. Serve HTTP/WebSocket.

A migration failure for one org does not stop the process or other orgs. Opening that org returns a
503 with an actionable message; the rest serve normally. A second boot applies no migration and
reports actor rows as unchanged.

### 10.2 Logs

Named events used for support:

- `actor.sync`, `actor.sync.failed`
- `notification.dedupe`, `notification.fanout.truncated`, `notification.write.failed`
- `escalation.defaults`, `escalation.org.swept`, `escalation.org.failed`, `escalation.event`,
  `escalation.claim.stale-exhausted`, `escalation.notify.failed`, `escalation.subjects.failed`
- `sse.frame.dropped`, `thread audience unresolved`
- the approval target warning "approval target unresolved: ... approval stays unassigned"

Migration failures surface as an HTTP 503 with the org and version in the message; the runner does
not emit a separate success log, so use the `org_schema_migrations` ledger for the applied set.

Notification and SSE failures are best-effort and never roll back the primary state. Missing
actors/units/targets produce a typed error or an explicit "unconfigured" result, never a silent
empty.

### 10.3 Push, not polling

No collaborative surface polls the API. Inbox, approvals, notifications and thread frames arrive
over `GET /api/events/watch` (SSE). The web client reconnects with `Last-Event-ID`; it does not run a
`refetchInterval` or a timer that fetches. The escalation sweep is a local Croner job over org
tables. The only timers are the escalation Croner job, network-free UI timers (countdowns) and the
SSE keep-alive.

## 11. Current limits

These are verified gaps in this branch, not design intent:

- A departed owner is removed from `chat`/`group` threads and the oldest active member is promoted.
  If no active member remains the thread is orphaned and only a `member.manage` holder can repair it.
  `direct` membership is immutable by design, so a departed DM participant stays in the member list.
- Postgres twins for `0042`-`0050` are declared, the static parity spec compares versions, tables and
  columns, and round-trip integration specs exist. They skip when `DATABASE_URL` is unset and were
  not executed in this branch; treat the Postgres data path as unverified until the specs run.
- Old fleet workers strip the optional `mentionedActorIds` field from a remote run envelope. The
  message is stored without explicit ids and mention/responder resolution falls back to the text
  parser; the field is not required for old workers to parse the envelope.
- The fleet boundary keeps derived `assigneeAgentId` aliases on worker operations and host events,
  and agent tools keep `assigneeAgentId` as a deprecated input alias. They stay until a real worker
  version handshake can prove the fleet floor.
- Wave 2 is not shipped: external guests, presence, typing indicators, unit channels, per-actor
  notification preferences, read receipts and the other section 10.9 items are unsupported.
  `linkedExternalRead` stays false, so private threads are read by member actors and
  `member.manage` repair only.
- Mention targets are checked for thread membership only. A departed member can still be named until
  they are removed from the thread.
- New approvals resolve to the run starter, agent owner, accountable chain, oldest org owner, then
  oldest desk writer. Only when none exists does `target_actor_id` stay `NULL`; that row then uses
  the legacy `desk.write` rule.
- Approval listing scans at most 10,000 store rows per request (500-row pages). With more than
  10,000 newer ineligible approvals, an older eligible row can be missing from that page until a
  narrower filter or a later cursor reaches it.
- `notify_owner`/`assign_agent` remain only as preset/migration compatibility aliases; the board-rule
  writer uses `notify`/`assign` and is the only accepted new-rule vocabulary.
