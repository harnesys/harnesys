# Team collaboration release note

Status: Wave 1 (P1-P7) is implemented. This note covers what changes for existing installations,
how to back up and roll back, and what stays for Wave 2. The behavior-level guide is
`docs/TEAM_COLLABORATION.md`; the table inventory is `docs/PERSISTENCE_LAYER.md` section 11.32; the
live checks are `docs/TEAM_COLLABORATION_VERIFICATION.md`; the rehearsal record is
`docs/TEAM_COLLABORATION_MIGRATION_REHEARSAL.md`.

## 1. Deliberate behavior changes

These are intended changes, not migration accidents. Existing users will notice them.

| Change | Before | After |
|---|---|---|
| Viewer writes | No collaborative controller checked capabilities; a viewer could call write routes | Issue, board, label, assignment, structure, escalation-policy, thread, notification, approval, team and agent writes require the documented capability; a viewer gets 403. Issue/board controllers carry `OrgAccessGuard` plus `DeskReadGuard`/`DeskWriteGuard` on every route, so the legacy issue/board CRUD gap is closed. |
| Agent CRUD | Agent controller routes were not class-guarded, and use cases did not check a principal | `AgentsController` class `OrgAccessGuard` + `DeskReadGuard`; create/from-preset/update/delete add `DeskWriteGuard`. The use cases also require `desk.write` + `agent.manage` when a principal is present. Viewers can list/read; viewer and cross-org writes are 403; internal principal-less callers stay trusted. |
| New chats | Everything was effectively org-visible; no private chat concept | Every new `chat` is `members` (owner plus one active agent, required at creation). The owner can "Share with org". Legacy chats migrate as `org`; a single-person org sees no practical difference. |
| Thread visibility | Only `thread_agents` membership; humans were never members | Legacy `chat`/`issue`/`schedule`/`webhook` threads stay `org`; only `direct` and new `chat` are `members`. All legacy threads remain open to every org member. Linked external reads are deferred to Wave 2. |
| Approvals | Any `desk.write` holder could decide any approval; no target; REST creation had no capability guard | REST creation requires `OrgAccessGuard` + `desk.write` + a principal; cross-org/viewer creation is 403. Only the target, the agent owner, an accountable person lead/deputy in the agent chain, or an `org.update` holder can decide. Agents cannot decide. The list returns only eligible approvals. |
| Legacy approvals | Decided by surface string | `target_actor_id IS NULL` legacy rows stay decidable by `desk.write`, preserving today's behavior. No history backfill. |
| Approval target | None | New approvals target the run starter, then the agent owner, then the accountable human chain, then the oldest active owner, then the oldest active `desk.write` holder. Step 5 is deliberate: it avoids a new approval becoming `NULL` while a desk writer is the only person who could act on it. A new row remains `NULL` only when no active owner, lead, owner link or desk writer exists; it then falls back to the legacy `desk.write` rule. |
| Teams | Team creation was reachable without the collaborative guards | `TeamsController` requires `OrgAccessGuard` + `desk.write`, and `CreateTeamFromPresetUseCase` re-checks `desk.write` + `agent.manage`; zero-rule boards do not bypass either check. |
| Transport answers | Addon answers decided without an actor | Answers resolve the sender through identity links. In a multi-person org an unlinked sender is refused and gets a deep link; in a one-person org the answer is attributed to that person. No service-token bypass. |
| Chat notifications | `message` per chat message was proposed | No per-message notification rows. Thread unread state is the chat channel; the inbox carries assignment, mention, escalation, structure and approval items. |
| Escalation model | Timer rows and cancel/reschedule hooks at every writer | Level-triggered sweep every 30 s. Each `(step, subject, anchor)` fires once; activity/reassignment creates a new anchor. No timers table, no hooks to miss. |
| Escalation policy selection | Nearest unit policy won even when disabled, shadowing the org fallback | Only enabled policies participate. The nearest enabled unit policy wins; a disabled unit policy falls through to the enabled org policy. The org exclusion set is built from enabled policies only. |
| Rule notifications | Notification delivery was part of the fire path | The rule outcome (assignee/status/labels/events) is persisted before notification delivery; notification failure is logged as `rule notification failed after rule outcome persisted` and does not roll it back. |
| Escalation defaults | Any unassigned card at 30 min; any started card at 30 min | `issue.unassigned` and `issue.stalled` apply to `started` columns only. Defaults are 2 h/24 h/72 h and 24 h/72 h/7 d. The first stalled step goes to the assignee, not the lead. |
| Agent deletion | FK `SET NULL` cleared the assignee and rules re-picked | Departure unassigns open cards through `AssignmentService` with `reason='departure'`; the ledger keeps the old actor; `issue.unassigned` then applies. Archived agents keep their cards and show `blocked`. |
| Thread read state | One `threads.last_read_at` shared by the org | `thread_read_states` per actor; legacy read state is seeded from the old value. A non-member who merely opened a thread no longer appears as a member. |
| Agent chats | One implicit chat per agent | Multiple chats with one agent coexist. `POST /threads/dm` reuses the latest chat; "New chat" always creates. `dm_key` is unique only for person-to-person `direct` threads. |
| Org configuration by agents | Structure, member access, owners, board units and escalation policies were owner/UI or REST surfaces | The opt-in `org-admin` pack exposes those writes to a designated master agent. It is root-level: grant it to one master/configuration agent, never to workers or delegates. It cannot decide approvals, invite people, manage credentials, configure chat or fire escalations. |
| SSE | Every org frame went to every subscriber | Audience is resolved at publish: org or explicit actor ids. Sensitive frames without an audience are dropped and logged. Replay filters inaccessible frames. |
| Issue contract | `IssuePublic.assigneeAgentId` | `assignee` / `assigneeActorId` / `assigneeKind` / `assignedBy` / `assignedAt` / `createdBy` / `dispatch` replace it. Fleet worker ops and host events keep a derived `assigneeAgentId` (null for a person); agent tools accept `assigneeAgentId` as a deprecated alias. |
| Board rules | `assign_agent`, `notify_owner` | `assign {target}`, `notify {targets[], text}`, plus `assignee_kind` conditions. Preset templates keep `assign_role`; `assign_agent`/`notify_owner` are preset compatibility aliases only, rewritten at preset import. `SaveBoardRuleUseCase` accepts only the new vocabulary. |
| Issue thread membership | Human issue-thread membership and observer role were proposed | Not shipped. Issue threads stay `org`; people work the issue through the drawer and comments. |
| Unit channels | Auto-created per unit was proposed | Not shipped. Unit channels are Wave 2 (`threads.department_id`). |

## 2. What Wave 1 ships

- `actors` and the SQLite migration ledger (`0042_actors`), boot reconcile, lazy user-actor repair,
  agent owners, delegates.
- Units: `department_members`, one lead, one primary, deputies, lead repair on departure, cycle and
  delete protection, chain preview, board owning units.
- Assignment: `issue_assignments` ledger, actor and unit-lead targets, human vs agent dispatch,
  active-run guard/stop, departure unassign, rule vocabulary and preview.
- Escalation: policies/steps/events, issue and approval subjects, default policies, claim-once
  sweep, manual escalate, issue drawer history.
- Notifications/inbox/approvals: personal vs org notices, dedupe, fan-out cap, unified inbox,
  approval target/authority, guarded REST approval creation with an unchanged addon host path,
  transport actor resolution, and SSE audiences.
- Threads: `direct`/`chat`/`group`/`issue`/`schedule`/`webhook`, visibility, members, read state,
  mention notifications, responders, DM idempotency, legacy `org` migration, per-actor unread.
- Agent surface: opt-in `directory` pack, `issue_assign`, `issue_escalate`, `my_inbox`, team card,
  updated issue tools, and the opt-in root-level `org-admin` pack for a designated master agent
  (units, leads/deputies, primary units, agent owners, board owning units, member roles and
  capabilities, escalation policies/events).
- Agent CRUD: `AgentsController` class read guard plus `DeskWriteGuard` on writes;
  `agent.manage` + `desk.write` re-checked when a principal is present.
- Preset teams: `TeamsController` and the use case require `desk.write` + `agent.manage`; zero-rule
  boards do not bypass.
- Addon automation `notify` targets for actor, unit lead, unit members and org role; targets are
  validated at save and resolved again at fire.

**Root-level warning for `org-admin`.** Changes are immediate and organization-wide. There is no
staging, soft-delete or undo for a unit, policy or membership removal, and no historical backfill
after a policy edit. Grant the pack only to the one master/configuration agent the owner designates;
a worker or delegate with it can restructure the org, change member access or delete escalation
fallbacks. The master must run on the host/main runtime: the fleet path does not register this pack,
so a fleet-placed master gets zero `org_*` tools and the fatal `pack "org-admin" is not registered by
the host`; remove the pack or move the agent to the host. The pack does not decide approvals, invite
people, manage credentials or configure chat, and it does not fire an escalation (`issue_escalate`
remains in the `issues` pack).

## 3. Database changes and backups

SQLite applies these versions per org on first open; Postgres applies the same versions at provider
startup.

| Version | Rebuild / drop | Automatic backup before the step |
|---|---|---|
| `0042_actors` | none | no |
| `0043_structure` | drops `departments.lead_agent_id`, `agents.department_id` | yes, when either legacy column exists |
| `0044_notifications` | none | no |
| `0045_assignments` | rebuilds `issues`; drops `assignee_agent_id` | yes, when `issues.assignee_agent_id` exists |
| `0046_escalations` | none | no |
| `0047_rule_targets` | none | no |
| `0048_threads` | rebuilds `threads`; drops `thread_agents`, `last_read_at` | yes, when the legacy shape exists |
| `0049_escalation_seed_state` | none | no |
| `0050_queue_mentions` | none | no |

Every migration pass also seeds user actors idempotently. `0042` seeds on first creation; each later
version that is not yet applied seeds the current identity members before its own work, so a
pre-P1 database and an old-code P2 backup with `0042` already recorded still get their user actors
before P4/P6 read them.

The automatic backup is `VACUUM INTO '<org.db>.bak-<timestamp>'` next to the org database
(`HARNESYS_HOME/orgs/<orgId>/org.db`), keeping the latest 3. A backup failure aborts that org's
migration with `ORG_MIGRATION_BACKUP_FAILED` 503; the old tables remain.

Postgres has no automatic table copy. Take a full dump before deploying:

```bash
pg_dump "$DATABASE_URL" -Fc -f harnesys-before-team-collaboration.dump
```

An org-level logical export filtered by `org_id` is the alternative when only one org must be
restored. Postgres migrations run in one transaction with `pg_advisory_xact_lock`, so a failure
applies nothing.

Pre-migration counts worth recording (Appendix B of the plan): issues, threads, comments,
dependencies, attachments, runs, run_events, participants, agents, departments, notifications,
approvals.

## 4. Rollback

The backup is the rollback path. A code rollback alone is not sufficient after `0043_structure`,
`0045_assignments` or `0048_threads`, because the old binary cannot read the rebuilt shape.

### 4.1 SQLite

1. Stop the server for that home.
2. Keep the failed `org.db` for diagnosis; do not delete it.
3. Restore the newest `org.db.bak-<timestamp>` over `HARNESYS_HOME/orgs/<orgId>/org.db`.
4. Remove the stale `-wal` and `-shm` sidecars.
5. Verify:
   ```bash
   sqlite3 org.db "PRAGMA integrity_check; PRAGMA foreign_key_check;"
   sqlite3 org.db "SELECT MAX(version) FROM org_schema_migrations;"
   ```
   The max version must be one the restored binary supports.
6. Boot the restored binary against the org; check `GET /api/health`, open a legacy thread and an
   issue, then boot once more and confirm no migration runs (no new ledger entries, unchanged row
   counts).

The ledger guard refuses to serve a database newer than the binary with
`ORG_SCHEMA_VERSION_UNSUPPORTED` 503 naming the org, stored version and supported version. An old
binary therefore cannot silently write to a newer schema.

### 4.2 Postgres

1. Stop the app containers.
2. Restore the pre-deploy dump into the same database (or a fresh database and point
   `DATABASE_URL` at it):
   ```bash
   pg_restore --clean --if-exists -d "$DATABASE_URL" harnesys-before-team-collaboration.dump
   ```
3. Start the previous release. The provider's ledger guard enforces the same version rule.
4. Run the same smoke checks: health, one legacy thread, one approval, one issue.

A partial Postgres migration cannot be rolled back per table because migrations are transactional;
restore the dump or use a fresh database.

### 4.3 Per-org failure isolation

SQLite migration failures affect one org only. Requests to that org return 503
`ORG_MIGRATION_BACKUP_FAILED` or `ORG_SCHEMA_VERSION_UNSUPPORTED`; every other org keeps serving.
The boot reconcile also isolates orgs (`actor.sync.failed`). On Postgres the database is shared, so
a failed migration stops the deployment, not one org.

## 5. Release checklist

- [ ] Back up every SQLite org database; take the Postgres dump.
- [ ] Record pre-migration counts (section 3).
- [ ] Deploy; confirm all nine versions appear once in `org_schema_migrations`.
- [ ] Confirm a second boot applies no migration and logs actor rows as `unchanged`, and departure
      repair reports zero units/assignments/threads.
- [ ] `PRAGMA foreign_key_check` empty and `integrity_check` clean on SQLite.
- [ ] Every legacy thread opens for a non-owner org member.
- [ ] A legacy approval with `target_actor_id IS NULL` is still decidable by `desk.write`.
- [ ] A person assignment creates no execution; an agent assignment in a started column starts a
      run; `stopActiveRun` is required over an active run.
- [ ] A viewer write on issues, boards, labels, assignment, structure, escalation policies, teams,
      agents or threads returns 403; a viewer can still list/read agents.
- [ ] `POST /approvals` from a viewer or another org returns 403; eligible approvals still appear
      behind newer ineligible rows (within the 10,000-row scan).
- [ ] A disabled child escalation policy falls through to the enabled org policy for the same event.
- [ ] A viewer can mute a thread and advance `lastSeenAt` but cannot send a message.
- [ ] Two actors receive only their own notification/approval/private-thread frames.
- [ ] `issue.unassigned` on a backlog card fires nothing; a started card fires once per anchor and
      the lead receives one escalation notification.
- [ ] An addon inbox target for a unit lead saves, fires once and delivers one personal
      notification; an unresolved unit fails at save.
- [ ] Restore drill on a copy succeeds; the old binary refuses a newer schema; an old-code P2 backup
      restores with user actors/read states/rule authors before the next migration.
- [ ] `bun run docs:check` and `bun run skills:check` pass.

## 6. Known gaps and unverified items

These are open at the time of this note; they do not change the data model.

- **Postgres data path unexecuted.** The SQLite migration versions and the new Wave 1 tables/columns
  are checked statically against the Postgres migration list (`postgres-wave1-parity.spec.ts`), and
  round-trip integration specs cover actors, unit memberships, assignments, escalation
  policies/steps/events/seed, thread members/read states, notification/approval actor columns and
  queue mention ids. The round-trip specs skip when `DATABASE_URL` is unset and were not executed in
  this branch; treat Postgres data behavior for these tables as unverified until they run.
- **Old fleet workers strip mention ids.** A worker that predates the optional
  `mentionedActorIds` envelope field ignores it; the stored message then has no explicit ids and
  mention/responder resolution falls back to the text parser. Old workers still parse the envelope.
- **Fleet `assigneeAgentId` aliases.** Worker org operations and host events keep a derived
  `assigneeAgentId` (null for a person), and agent tools accept it as a deprecated input alias.
  They stay until a real worker version handshake establishes the fleet floor.
- **Compatibility rule tokens.** `notify_owner` and stored `assign_agent` remain readable in
  presets/migrations as aliases only; `SaveBoardRuleUseCase` accepts `notify`/`assign` and does not
  write the old tokens.
- **Approval scan cap.** Eligible approvals are resolved by a shared reader in 500-row pages with a
  10,000-row safety scan. With more than 10,000 newer ineligible approvals, an older eligible row
  can be absent from a page until a narrower status/kind filter or the inbox cursor reaches it.
- **Linked external reads are deferred.** `linkedExternalRead` is false; private threads are read by
  member actors and `member.manage` repair only until Wave 2 external guests.
- **Wave 2 features.** External guests, presence, typing indicators, unit channels, per-actor
  notification preferences, read receipts, retention/export and the other section 10.9 items are
  not shipped. `ActorPublic.presence` is always null.
- **Orphaned private threads.** A `chat`/`group` thread with no active member left stays orphaned
  for a `member.manage` holder to repair. `direct` membership is immutable, so a departed DM
  participant remains in the member list for history.
- **Mention status.** Mention targets are checked for thread membership only; a departed member can
  still be named until removed from the thread.
- **Escalation defaults are seed-once.** `escalation_seed_state` is claimed once per org; deleting a
  default policy later does not recreate it. An org that predates the marker receives the missing
  event defaults on its first policy read, then never again.
- **Rehearsal scope.** The recorded rehearsal (`docs/TEAM_COLLABORATION_MIGRATION_REHEARSAL.md`)
  covers SQLite P2/P4/P6, the restore drill and the old-code P2 backup R1 case on a real-org copy.
  It does not execute Postgres.

## 7. Wave 1 vs Wave 2

Wave 1 is the foundation. Wave 2 attaches without rebuilding `issues`, `threads`, `actors`,
`notifications` or `approvals`.

| Wave 2 feature | Attachment |
|---|---|
| Presence and typing indicators | in-memory registry + `org`/`actors` frames; `ActorPublic.presence` is already nullable |
| Unit channels with membership sync | `threads.department_id` + a unit-channel membership service |
| `thread.unanswered`, `run.failed` escalation events | one subject provider each; no schema |
| `notify_actor`, `chat_dm` tools | inbox pack / threads pack tool |
| `thread-message` automation target | new Zod target kind |
| Per-actor notification preferences | new table |
| Issue-comment mentions | reuse `mention` kind |
| Agent-to-agent DMs, agent approval decisions | thread kind / existing `decided_by_actor_id` |
| External guests | new `actors.kind` + resolver branch |
| On-call rotations, SLA calendars | new tables + target kind / anchor adjuster |
| Matrix/dotted-line authority, delegation with expiry | new tables read by the chain/authority services |
| Workload-balancing assignment strategies | new `AssignmentTarget` kind |
| Unit archive, tool-level permission rules, escalation `comment` actions, system actor, read receipts, retention/export | column / rule kind / action kind / actor kind |

Wave 2 does not change the migration versions above; each feature adds its own additive version.
