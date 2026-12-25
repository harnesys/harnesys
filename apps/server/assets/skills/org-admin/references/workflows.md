# Org Admin — Recipes

Reference for `org-admin` procedures. Load when executing any org change: unit tree, lead/deputy, primary unit, board owning unit, escalation policy, status SLA, policy disable, member role change, offboarding, or chain audit.

## Recipes

### Create a unit tree

1. `org_directory` (`action:"directory"`) with no filter; record existing names and ids.
2. `org_unit` (`action:"create"`) for the root first, then each child with `parentId`. Do not guess a parent id; names are not ids.
3. Add the lead with `org_unit` (`action:"member_add"`, `role:"lead"`) or `org_unit` (`action:"update"`, `leadActorId`).
4. Read every created unit with `org_directory` (`action:"unit"`); run `org_unit` (`action:"chain"`) on a leaf to confirm the path.
5. Report ids, parent links, leads and any leaderless warning.

### Appoint a lead or deputy

1. Read the unit with `org_directory` (`action:"unit"`); identify the current lead and deputies.
2. `org_unit` (`action:"member_add"`, `role:"lead"`) or `org_unit` (`action:"member_update"`, `{role:"lead"}`). One lead per unit; the previous lead becomes a member.
3. Add a deputy with `role:"deputy"`; deputies are multiple and are the first fallback when the lead disappears.
4. Re-read the unit and `org_unit` (`action:"chain"`) in `accountable` mode. Report any `leaderless` or `departed-lead` warning.

### Move an agent's primary unit

1. Find the agent actor with `org_directory` (`action:"directory"`, `kind:"agent"`, optionally `includeDelegates:true`).
2. Confirm the target unit and whether the agent already has a membership there (`org_directory` `action:"unit"`).
3. `org_unit` (`action:"actor_primary_unit_set"`, `{actorId, departmentId}`). Passing `null` makes the agent independent.
4. Read `org_directory` and the agent's team card. Report that dispatch targets, the approval chain and escalation fallback changed immediately.

### Set a board's owning unit

1. `issue_board_list` to find the board id and current `departmentId`.
2. `org_directory` (`action:"unit"`) on the target unit; run `org_unit` (`action:"chain"`) if the owner asks who will be accountable.
3. `org_board_unit_set` `{boardId, departmentId}`. Use `null` to clear.
4. Re-read the board with `issue_board_list`/`issue_get`; state that new escalations start at the new unit and existing rules still point at their stored targets.

### Create a unit escalation policy

1. `org_escalation_policy` `action:"list"`; note the existing org policy for the event and any unit policies.
2. `org_directory` (`action:"unit"`) on the target unit.
3. `org_escalation_policy` `action:"create"` with `name`, `event`, `departmentId`, and 1–10 steps. Use a target that resolves in that unit; `lead-chain` covers every accountable lead.
4. `org_escalation_policy` `action:"preview"` and report each step's `resolved`/`unresolved`/`subject-required` status, targets and reasons; pass `issueId` to resolve assignee-dependent steps against a real issue.
5. Confirm `effectiveFrom`; state that only future anchors are evaluated. Do not create a second policy for the same event and unit; update the existing one.

### Create a unit status SLA (blocked > 4 h → owner)

1. `org_escalation_policy` `action:"list"`; note any `issue.status_aged` policies in the org and units — status sets must not overlap within one scope.
2. Resolve the watched status key with `issue_board_list` for the affected boards; keys are board-specific.
3. `org_escalation_policy` `action:"create"` with `event: 'issue.status_aged'`, `departmentId` for a unit policy (omit for org scope), a `statuses` set such as `['blocked']`, and steps such as `{afterMinutes: 240, target: {kind: 'assignee'}, action: {kind: 'notify'}}`. Use `assign` to hand the card to the resolved actor. There is no built-in default for this event — this policy is the SLA.
4. `org_escalation_policy` `action:"preview"` with an issue sitting in a watched status; report `resolved`/`unresolved` targets and `effectiveFrom`.
5. State that a board-scope watchdog (issues tool `board_watchdog_set`) wins over this policy for its board, and that a step edit or re-enable resets `effectiveFrom` so old subjects are not backfilled.

### Disable a policy without losing org fallback

1. `org_escalation_policy` `action:"list"`; identify the unit policy id and the enabled org policy for the same event.
2. If no enabled org policy exists, stop: create or enable one before pausing the unit policy, otherwise subjects lose escalation.
3. `org_escalation_policy` `{action:"update", policyId, enabled:false}`. Do not delete.
4. Preview/verify: `org_escalation_policy` `action:"events"` for a fresh subject in that unit shows the org policy id and `departmentId: null`; the unit policy produces no new event.
5. Re-enable with `enabled:true` when asked; a re-enable resets `effectiveFrom`.

### Change a person's role

1. `org_member` `action:"list"`; use `userId`, not lead/actor display names.
2. Choose either a preset `role` or an exact capability set. Presets: owner (all), admin (all except `org.delete`/`host.promote`), operator (desk/run/source/terminal/agents/schedules), viewer (`org.read`, `desk.read`, `source.read`, `terminal.open:ro`); any other set is custom.
3. `org_member` `action:"update"` `{userId, role}` or `{userId, capabilities}`. Provide exactly one; the capability array replaces the old set, so send the full intended set.
4. Read back `org_member` `action:"list"`; confirm the derived role and that the last-owner guard did not fire. A last-owner refusal means promote another owner first.

### Offboard a person

1. `org_member` `action:"list"`; confirm the target `userId` and current capabilities. Check whether the person is the last `org.delete` holder.
2. Explain consequences: sessions revoked, actor departed, unit memberships removed, open cards unassigned with reason `departure`, thread membership cleaned. Ownership of their agents does not transfer automatically.
3. `org_member` `action:"remove"` `{userId, confirm:true}`; retry with `acknowledge:true` after an impact refusal lists the remaining consequences. If the last-owner guard fires, stop and ask the owner to promote a successor; do not bypass it.
4. Verify with `org_directory` (`action:"directory"`, actor status departed), `org_directory` (`action:"unit"`) for each known unit, and `issue_list`/`org_unit` (`action:"chain"`) if open work must be reassigned.

### Audit a unit or chain

1. `org_directory` (`action:"unit"`) for the unit: lead, members, roles, primary flags, parent chain and warning.
2. `org_unit` (`action:"chain"`) in `accountable` and `any` modes; compare `resolved`, step statuses and `issues`.
3. `org_directory` with `departmentId` for the subtree; `org_member` `action:"list"` for capability changes.
4. `org_escalation_policy` `action:"list"` and `action:"events"` for the relevant subject; report what fired, what was skipped and why.
5. Report ids, timestamps, statuses and unresolved targets. Do not repair by guessing; propose the exact tool call and ask for confirmation when it changes access or ownership.
