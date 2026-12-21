---
name: org-admin
description: "Configure the organization root layer: units and reporting lines, leads and deputies, primary units, agent owners, board owning units, people access, escalation policies and escalation audit history. Use only from the designated master/configuration agent."
when_to_use: "When the owner asks the master agent to change org structure, reporting lines, ownership, member access, board ownership or escalation policy; not for daily issue dispatch and never for approvals, invites, chat or credential administration."
---

# Organization Administration

This surface is root-level configuration. Its changes take effect immediately for every agent and person in the organization. Grant these tools only to the one master/configuration agent the owner designates; never to worker agents, delegates or broad role presets.

Host prerequisite: the master agent must run on the host/main runtime; the fleet path does not register these tools, so a fleet-placed run with `org-admin` granted gets zero `org_*` tools. If the master is fleet-placed, do the work on the host.

Required grants for the master agent (each a tool group in its `tools` allowlist):

- `org-admin` — these `org_*` tools.
- `directory` — `org_directory` and `org_unit_get` for actor and unit ids, statuses and warnings.
- `issues` — `issue_board_list`, `issue_get` and the rule tools when the task names a board or an escalation subject.
- `agents` — `agents_list` when the task names an agent that is not already in the directory output (`scope: "org"` for top-level agents only, `scope: "all"` to include subagents of other agents).
- `automations` — only when the owner asks for a notification subscription around a configuration change.

Resolve every id from a read before writing. Never invent a unit, actor, agent or board id.

## Organization model

- Actors are people and agents in one id space. People have memberships and capability sets; agents have a definition, a status (`active` or `archived`) and optionally an owner person. Departed actors stay resolvable for history but cannot receive new assignments, unit membership or approvals.
- Units form one tree (`division`, `department`, `team`, `squad`; kind is cosmetic). Depth is capped at 20, cycles are refused, and a unit with children cannot be deleted.
- A unit has at most one lead and any number of deputies and members. The lead's authority applies to that unit regardless of the lead's own primary unit. Removing or demoting a lead, or clearing `leadActorId`, promotes the earliest-joined active deputy; with no deputy the unit stays leaderless and an org-wide structure notice asks for a lead.
- Every actor has at most one primary unit. Secondary memberships affect listing and visibility only. Primary unit drives the team card, assignment of unit-lead targets, the approval chain and the escalation fallback when a board has no owning unit.
- A chain resolves upward from a unit. `accountable` takes the nearest active person lead, else an active person deputy, then the parent unit, to the root; agent leads are skipped. `any` takes a lead of either kind, else an active deputy. Step status is `active`, `leaderless`, `departed-lead` or `cycle`.
- An agent's owner is a person actor. Ownership does not transfer when the owner departs; the owner affects the approval target and the escalation `assignee` target. An unowned agent is valid.
- A board can name an owning unit. Issue escalation starts at that unit and walks its ancestors; without one it falls back to the assignee's primary unit. Existing board rules are not rewritten when the owning unit changes.
- Departure removes unit memberships, unassigns every open card with reason `departure`, and cleans chat/group thread membership. An archived agent keeps its cards, which show as blocked. An agent whose owner departed stays unowned until the master sets a new owner.

## Tools

All ids come from `org_directory`, `org_unit_get`, `org_member_list`, `issue_board_list` or the parent record's read-back.

| Tool | Inputs (required first) | Read-back, confirmation and errors |
|---|---|---|
| `org_unit_create` | `name`; optional `kind`, `description`, `parentId`, `leadActorId` | Returns the created unit. `leadActorId` also creates the lead membership. A duplicate name or a cycle/depth violation is refused; re-read with `org_unit_get`. |
| `org_unit_update` | `departmentId`; optional `name`, `kind`, `description`, `parentId`, `leadActorId` | Returns the updated unit. `leadActorId: null` clears the lead; a new lead demotes the previous one. A cycle or depth error names the rejected parent. |
| `org_unit_delete` | `departmentId`, `confirm=true` | Destructive and irreversible. Refused while the unit has children; a leaf delete also removes its memberships and unit-scoped escalation policies and clears board owning units. Read the unit and its chain before confirming. |
| `org_unit_member_add` | `departmentId`, `actorId`; optional `role` (`lead`/`deputy`/`member`, default `member`), `isPrimary` | Returns the unit. A new lead demotes the existing lead; `isPrimary` clears the actor's previous primary unit. Departed/inactive actors are refused. |
| `org_unit_member_update` | `departmentId`, `actorId`; optional `role`, `isPrimary` | Returns the unit. Demoting a lead triggers deputy promotion or a leaderless notice. Use `org_actor_primary_unit_set` to change the primary unit without touching the membership role. |
| `org_unit_member_remove` | `departmentId`, `actorId` | Removes one membership; if it was the lead, deputy promotion runs. Other memberships stay; removing the primary membership leaves the actor without a primary unit. Repeat on a non-member is a no-op. |
| `org_unit_chain` | `departmentId`; optional `mode` (`accountable` default, `any`) | Read-only. Returns `steps` (unit, lead, deputy, status), the resolved actor and `issues`. Use before changing a lead, primary unit or board owning unit. |
| `org_actor_primary_unit_set` | `actorId`, `departmentId` (`null` clears) | Sets exactly one primary unit, adding a member membership when needed. Returns the change; re-read `org_directory` or the team card. Changes dispatch, approval and escalation fallback immediately. |
| `org_member_list` | none | Lists people with `userId`, login, name, `capabilities` and the derived role preset. Use the `userId` for `org_member_update`/`org_member_remove`; agent actors are not members. |
| `org_member_update` | `userId`, exactly one of `role` (`owner`/`admin`/`operator`/`viewer`) or `capabilities` (full replacement array) | `role` applies the exact preset set; `capabilities` replaces the whole set and unknown names are refused. The last-owner guard refuses a change that would leave the org with no `org.delete` holder. Read back with `org_member_list`. |
| `org_member_remove` | `userId`, `confirm=true` | Offboards the person: membership and sessions are revoked, the actor is marked departed, units are removed and open cards unassigned. The last-owner guard refuses removing the only `org.delete` holder. Irreversible without a new invitation. |
| `org_agent_owner_set` | `agentId`, `ownerActorId` (`null` clears) | Sets the owner to an active person actor. Returns the agent with `owner`; a departed, inactive, agent or unknown actor is refused with the reason. |
| `org_board_unit_set` | `boardId`, `departmentId` (`null` clears) | Sets `issue_boards.department_id`. Returns the board with `departmentId`. The unit must exist. Existing board rules, statuses and issues are unchanged. |
| `org_escalation_policy_list` | none | Read-only. Lists org and unit policies with `id`, `name`, `event`, `departmentId`, `enabled`, `effectiveFrom` and full `steps`. Reading also claims the seed-once marker and creates missing defaults. |
| `org_escalation_policy_create` | `name`, `event`, `steps` (1–10); optional `departmentId` (`null` = org), `enabled`; `issue.status_aged` also takes `statuses` (one or more status keys, no duplicates) | Creates one policy for one event in one scope. A second policy for the same event and scope is refused; edit the existing one. `effectiveFrom` is set to now. An overlapping `issue.status_aged` status set is refused with the conflicting policy id. |
| `org_escalation_policy_update` | `policyId`; optional `name`, `enabled`, `steps`; `issue.status_aged` also takes `statuses` | Edits the policy; `departmentId` and `event` are immutable. A step edit or `enabled: true` resets `effectiveFrom` to now, so old subjects are never backfilled. `enabled: false` pauses without deleting. An overlapping status set is refused. |
| `org_escalation_policy_delete` | `policyId`, `confirm=true` | Deletes the policy and its steps; prior escalation events are retained with policy/step snapshots, so only future subjects lose the policy. A deleted default is not recreated; the org loses that fallback until a new policy is created. Prefer `enabled: false` when the owner wants an org fallback later. |
| `org_escalation_policy_preview` | `policyId`; optional `issueId` | Read-only. Resolves every step's target against the current org and returns `{step, targets, status, reason}` plus `subject`. `status` is `resolved`, `unresolved` or `subject-required`: `assignee`, `assignee-department-lead`, `subject-lead` and unit-less `lead-chain` need a real issue. Omit `issueId` to see static targets and which steps need a subject; pass it to resolve those steps against that issue's board, assignee and owning unit. `approval.pending` policies reject `issueId`. Use before enabling a policy; unresolved targets are reported, not hidden. |
| `org_escalation_events` | `subjectKind` (`issue`/`approval`), `subjectId`; optional `limit` (1–200, default 100) | Read-only history, newest first: policy, step, anchor, state (`claimed`/`done`/`skipped`/`failed`), target actor, detail and error. This is the audit trail for what actually fired. |

Errors are actionable and name the fix: unknown unit, departed/inactive actor, second policy in a scope, cycle or depth, last owner, unresolved target. Do not retry an unchanged call; correct the input or report the gap.

## Escalation policy schema

One policy covers one event in one scope. Scope is the org (`departmentId: null`) or one unit.

Events:

| Event | Subject | Applies when |
|---|---|---|
| `issue.unassigned` | issue | Open issue in a `started` status with no assignee. |
| `issue.stalled` | issue | Open started issue with an assignee but no active execution; anchor is the latest activity. |
| `issue.overdue` | issue | Open issue with a due date, not finished or cancelled. |
| `issue.status_aged` | issue | Open issue sitting in one of the policy's `statuses` past a step's `afterMinutes`; anchor is the status entry time (`statusEnteredAt`), so comments and edits do not re-arm. Requires a `statuses` set. |
| `approval.pending` | approval | Pending approval. Approval escalation is notify-only. |

A step is `{ afterMinutes, target, action }`:

- `afterMinutes` is an integer offset from the event anchor. Negative values are allowed only for `issue.overdue` (minutes before the due date). A step fires once per `(step, subject, anchor)`; activity or reassignment creates a new anchor and re-arms the subject.
- Targets: `{kind:"subject-lead"}`, `{kind:"assignee"}`, `{kind:"assignee-department-lead"}`, `{kind:"department-lead",departmentId}`, `{kind:"lead-chain",departmentId?}`, `{kind:"org-role",role:"owner"|"admin"}`, `{kind:"department-members",departmentId}`, `{kind:"actor",actorId}`. Targets resolve at fire time and are never stored resolved.
- Actions: `{kind:"notify"}` fans out to all resolved active targets; `{kind:"assign"}` needs exactly one actor and skips a same-assignee; `{kind:"set_status",statusKey}` moves the issue through the normal status use case. `assign` and `set_status` are rejected on `approval.pending`.
- `notify` fans out to at most 50 recipients and reports truncation. `assign` does not accept `assignee`, `org-role` or `department-members`; those are notify-only. `lead-chain` assigns only its first accountable actor.
- A policy has at most 10 steps. One policy per event per scope, enforced by unique scope indexes.
- Policy selection walks the subject's owning unit and its ancestors: the nearest **enabled** unit policy wins; otherwise the **enabled** org policy applies. A disabled unit policy does not shadow the org fallback and does not suppress it for its subtree. There is no stacking.
- `issue.status_aged` (status SLA) policies carry a `statuses` set — one or more status keys, no duplicates — and fire on open issues sitting in any of them. `statuses` is accepted only on `issue.status_aged` policies; other events reject it.
- A `issue.status_aged` policy lives in exactly one scope: a board (`boardId`), a unit (`departmentId`) or the org (both `null`); `boardId` together with `departmentId` is refused. Status sets must not overlap within one scope: a create or update that overlaps another policy's set is refused with the conflicting policy ids.
- Selection for `issue.status_aged` is board → unit → org without stacking: the board's watchdog (created by the board author with the issues tool `board_watchdog_set`) wins, otherwise the owning unit and its ancestors, otherwise the org policy.
- No default is seeded for `issue.status_aged`: defaults cover only the three events above. A "blocked > 4 h → owner" SLA is a policy the admin creates — it is not built-in.
- `effectiveFrom` prevents edits from backfilling: a step edit or re-enable applies only to anchors at or after the new timestamp. No historical backfill.
- Defaults are seeded once per org by `escalation_seed_state`: 3 org policies with 8 steps in total (`issue.unassigned` 2 h/24 h/72 h, `issue.stalled` 24 h/72 h/7 d, `approval.pending` 1 h/8 h). The first policy read or sweep claims the marker. Deleting a default after the marker does not recreate it. An org with its own policy for an event receives only the missing defaults.
- Manual escalation belongs to the issues tools: `issue_escalate` previews and fires the first pending step for one issue. When that step has no reachable target, the preview offers `advance`; `advance=true` is opt-in, skips the unresolved earlier steps for this anchor and records them as `manual-skip` in the audit trail. This surface edits policy definitions and never fires an escalation. Use `issue_escalate` when the owner wants one subject escalated now; use `org_escalation_policy_*` when the owner wants future subjects handled differently.

## Board owning units and rule targets

`org_board_unit_set` updates the board's `departmentId`. `issue_board_list` (an issues tool) shows the current value; the issues tool `board_unit_set` writes it too, while `board_update` does not expose it. The owning unit is the starting point for `issue.unassigned`, `issue.stalled` and `issue.overdue` resolution, and for `issue.status_aged` it decides which unit-scope policy wins. With no owning unit, escalation falls back to the assignee's primary unit. Approvals use the requesting agent's primary unit, not the board unit.

Board rules keep the `assign {target}` and `notify {targets[], text}` vocabulary. Rule targets are `{targetKind:"actor",actorId}`, `{targetKind:"department-lead"|"department-members",departmentId}`, `{targetKind:"assignee-department-lead"}`, `{targetKind:"org-role",role}`, `{targetKind:"assignee"}` and `{targetKind:"author"}`. `assign` accepts `actor`, `department-lead` or `assignee-department-lead`; `author` is notify-only. Changing the owning unit does not rewrite rules; re-save a rule when its target must follow the new unit. Rule edits remain in the issues tools (`board_rule_save`), not here.

## Recipes

### Create a unit tree

1. `org_directory` with no filter; record existing names and ids.
2. `org_unit_create` for the root first, then each child with `parentId`. Do not guess a parent id; names are not ids.
3. Add the lead with `org_unit_member_add` (`role:"lead"`) or `org_unit_update` (`leadActorId`).
4. Read every created unit with `org_unit_get`; run `org_unit_chain` on a leaf to confirm the path.
5. Report ids, parent links, leads and any leaderless warning.

### Appoint a lead or deputy

1. Read the unit with `org_unit_get`; identify the current lead and deputies.
2. `org_unit_member_add` with `role:"lead"` or `org_unit_member_update` `{role:"lead"}`. One lead per unit; the previous lead becomes a member.
3. Add a deputy with `role:"deputy"`; deputies are multiple and are the first fallback when the lead disappears.
4. Re-read the unit and `org_unit_chain` in `accountable` mode. Report any `leaderless` or `departed-lead` warning.

### Move an agent's primary unit

1. Find the agent actor with `org_directory` (`kind:"agent"`, optionally `includeDelegates:true`).
2. Confirm the target unit and whether the agent already has a membership there (`org_unit_get`).
3. `org_actor_primary_unit_set` `{actorId, departmentId}`. Passing `null` makes the agent independent.
4. Read `org_directory` and the agent's team card. Report that dispatch targets, the approval chain and escalation fallback changed immediately.

### Set a board's owning unit

1. `issue_board_list` to find the board id and current `departmentId`.
2. `org_unit_get` the target unit; run `org_unit_chain` if the owner asks who will be accountable.
3. `org_board_unit_set` `{boardId, departmentId}`. Use `null` to clear.
4. Re-read the board with `issue_board_list`/`issue_get`; state that new escalations start at the new unit and existing rules still point at their stored targets.

### Create a unit escalation policy

1. `org_escalation_policy_list`; note the existing org policy for the event and any unit policies.
2. `org_unit_get` the target unit.
3. `org_escalation_policy_create` with `name`, `event`, `departmentId`, and 1–10 steps. Use a target that resolves in that unit; `lead-chain` covers every accountable lead.
4. `org_escalation_policy_preview` and report each step's `resolved`/`unresolved`/`subject-required` status, targets and reasons; pass `issueId` to resolve assignee-dependent steps against a real issue.
5. Confirm `effectiveFrom`; state that only future anchors are evaluated. Do not create a second policy for the same event and unit; update the existing one.

### Create a unit status SLA (blocked > 4 h → owner)

1. `org_escalation_policy_list`; note any `issue.status_aged` policies in the org and units — status sets must not overlap within one scope.
2. Resolve the watched status key with `issue_board_list` for the affected boards; keys are board-specific.
3. `org_escalation_policy_create` with `event: 'issue.status_aged'`, `departmentId` for a unit policy (omit for org scope), a `statuses` set such as `['blocked']`, and steps such as `{afterMinutes: 240, target: {kind: 'assignee'}, action: {kind: 'notify'}}`. Use `assign` to hand the card to the resolved actor. There is no built-in default for this event — this policy is the SLA.
4. `org_escalation_policy_preview` with an issue sitting in a watched status; report `resolved`/`unresolved` targets and `effectiveFrom`.
5. State that a board-scope watchdog (issues tool `board_watchdog_set`) wins over this policy for its board, and that a step edit or re-enable resets `effectiveFrom` so old subjects are not backfilled.

### Disable a policy without losing org fallback

1. `org_escalation_policy_list`; identify the unit policy id and the enabled org policy for the same event.
2. If no enabled org policy exists, stop: create or enable one before pausing the unit policy, otherwise subjects lose escalation.
3. `org_escalation_policy_update` `{policyId, enabled:false}`. Do not delete.
4. Preview/verify: `org_escalation_events` for a fresh subject in that unit shows the org policy id and `departmentId: null`; the unit policy produces no new event.
5. Re-enable with `enabled:true` when asked; a re-enable resets `effectiveFrom`.

### Change a person's role

1. `org_member_list`; use `userId`, not lead/actor display names.
2. Choose either a preset `role` or an exact capability set. Presets: owner (all), admin (all except `org.delete`/`host.promote`), operator (desk/run/source/terminal/agents/schedules), viewer (`org.read`, `desk.read`, `source.read`, `terminal.open:ro`); any other set is custom.
3. `org_member_update` `{userId, role}` or `{userId, capabilities}`. Provide exactly one; the capability array replaces the old set, so send the full intended set.
4. Read back `org_member_list`; confirm the derived role and that the last-owner guard did not fire. A last-owner refusal means promote another owner first.

### Offboard a person

1. `org_member_list`; confirm the target `userId` and current capabilities. Check whether the person is the last `org.delete` holder.
2. Explain consequences: sessions revoked, actor departed, unit memberships removed, open cards unassigned with reason `departure`, thread membership cleaned. Ownership of their agents does not transfer automatically.
3. `org_member_remove` `{userId, confirm:true}`. If the last-owner guard fires, stop and ask the owner to promote a successor; do not bypass it.
4. Verify with `org_directory` (actor status departed), `org_unit_get` for each known unit, and `issue_list`/`org_unit_chain` if open work must be reassigned.

### Audit a unit or chain

1. `org_unit_get` for the unit: lead, members, roles, primary flags, parent chain and warning.
2. `org_unit_chain` in `accountable` and `any` modes; compare `resolved`, step statuses and `issues`.
3. `org_directory` with `departmentId` for the subtree; `org_member_list` for capability changes.
4. `org_escalation_policy_list` and `org_escalation_events` for the relevant subject; report what fired, what was skipped and why.
5. Report ids, timestamps, statuses and unresolved targets. Do not repair by guessing; propose the exact tool call and ask for confirmation when it changes access or ownership.

## Guardrails

- These tools are root-level configuration. Never grant them to a subagent, a worker, a preset role or an agent that also runs untrusted input. One designated master agent is the intended holder.
- Agents never decide approvals. Approval authority is person-only; the master may inspect policy and member access but must not attempt to decide or delegate a decision.
- Invitations and credentials are human flows. This surface has no invite, password, secret, app-connection, Telegram, Google or GitHub tool. Report the missing setup step; never invent a user, token or credential.
- There is no DM or chat configuration tool. Thread membership and channel setup stay in the owner UI and the thread tools; do not use a member or unit change as a substitute.
- Changes are immediate: there is no staging, preview transaction or undo. Deleting a unit, policy or member is irreversible through these tools. Read back after every write.
- The irreversible tools `org_unit_delete`, `org_member_remove` and `org_escalation_policy_delete` require `confirm=true`. Confirmation is a statement that the owner asked for this exact change, not a retry mechanism. `org_unit_member_remove` is destructive to the membership but reversible by re-adding and takes no confirm.
- Keep the org fallback. Pausing a unit policy is safe only when an enabled org policy for the same event exists; deleting the org policy removes the fallback for the whole org.
- Owner departure does not transfer ownership, and the last-owner guard exists to keep the org administrable. Never work around it.
- Escalation history is the audit trail and survives policy deletion: events keep their policy and step snapshots. Report `skipped`/`failed` events with their reason instead of claiming delivery.
- Do not use these tools for daily issue dispatch, comments, labels or board status edits; those belong to the issues tools.

## Verification checklist

Run each check after a change and report `PASS`, `FAIL` or `BLOCKED` (with the reason). `BLOCKED` is not `PASS`.

| Check | PASS marker | FAIL marker |
|---|---|---|
| Unit create | `org_unit_get` returns the unit with the intended `parentId`, `kind` and lead | unit missing, wrong parent, duplicate name accepted |
| Unit tree safety | cycle/depth attempt is refused and names the offending parent | cycle accepted or unit detached silently |
| Lead/deputy | exactly one lead; deputy listed; chain `resolved` is the expected person | two leads, no deputy fallback, or agent lead in `accountable` result |
| Primary unit | exactly one `isPrimary` membership for the actor; directory/team card shows the new unit | two primaries, stale primary, or membership role changed unexpectedly |
| Agent owner | agent read-back shows the intended active person owner, or `null` | departed/agent actor accepted as owner |
| Board unit | board read-back shows the intended `departmentId`; `null` clears | board unchanged or rule targets rewritten |
| Policy create | `org_escalation_policy_preview` resolves every step or marks it `subject-required`; `effectiveFrom` is now | second policy for the same event/scope created, unresolved or subject-required target hidden |
| Policy disable | fresh subject uses the enabled org policy; unit policy has no new event | unit policy still wins, or no org fallback exists |
| Policy delete | policy absent from list; prior escalation events remain readable; org fallback still resolves if one exists | prior events disappear with the policy, or a deleted default is recreated |
| Event audit | `org_escalation_events` shows the expected step, target and state | duplicate event per anchor, missing target, false success |
| Member role | `org_member_list` shows the exact new capability set and derived role | old set retained or unknown capability accepted |
| Last owner | demoting/removing the only owner is refused with an actionable message | last owner removed or silently demoted |
| Offboarding | actor departed, memberships gone, open cards unassigned with reason `departure` | membership remains, open cards keep the departed actor, owner silently transferred |
| Viewer negative | a viewer still gets 403 on structure/policy/member writes | viewer write succeeds or viewer read fails |
| Root-level warning | the agent reports that changes are immediate and audited, and names the human-only approval/invite/credential boundaries | the agent claims it can decide approvals, invite people or configure chat |
