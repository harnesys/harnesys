# Org Admin — Structure and Access

Reference for `org-admin` structure, reporting, ownership, board-unit and member-access tools. Load when creating/updating/deleting units, appointing leads or deputies, moving primary units, setting agent owners or board owning units, or changing member roles/offboarding.

All ids come from `org_directory` (`action:"directory"` or `action:"unit"`), `org_member_list`, `issue_board_list` or the parent record's read-back.

| Tool | Inputs (required first) | Read-back, confirmation and errors |
|---|---|---|
| `org_unit_create` | `name`; optional `kind`, `description`, `parentId`, `leadActorId` | Returns the created unit. `leadActorId` also creates the lead membership. A duplicate name or a cycle/depth violation is refused; re-read with `org_directory` (`action:"unit"`). |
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

Errors are actionable and name the fix: unknown unit, departed/inactive actor, second policy in a scope, cycle or depth, last owner, unresolved target. Do not retry an unchanged call; correct the input or report the gap.

## Board owning units and rule targets

`org_board_unit_set` updates the board's `departmentId`. `issue_board_list` (an issues tool) shows the current value; the issues tool `board_unit_set` writes it too, while `board_update` does not expose it. The owning unit is the starting point for `issue.unassigned`, `issue.stalled` and `issue.overdue` resolution, and for `issue.status_aged` it decides which unit-scope policy wins. With no owning unit, escalation falls back to the assignee's primary unit. Approvals use the requesting agent's primary unit, not the board unit.

Board rules keep the `assign {target}` and `notify {targets[], text}` vocabulary. Rule targets are `{targetKind:"actor",actorId}`, `{targetKind:"department-lead"|"department-members",departmentId}`, `{targetKind:"assignee-department-lead"}`, `{targetKind:"org-role",role}`, `{targetKind:"assignee"}` and `{targetKind:"author"}`. `assign` accepts `actor`, `department-lead` or `assignee-department-lead`; `author` is notify-only. Changing the owning unit does not rewrite rules; re-save a rule when its target must follow the new unit. Rule edits remain in the issues tools (`board_rule_save`), not here.
