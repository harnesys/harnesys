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
- `directory` — `org_directory` (`action`: `directory`, `unit` or `chart`) for actor and unit ids, statuses and warnings.
- `issues` — `issue_board_list`, `issue_get` and the rule tools when the task names a board or an escalation subject.
- `agents` — `agents_list` when the task names an agent that is not already in the directory output (`scope: "org"` for top-level agents only, `scope: "all"` to include subagents of other agents).
- `automations` — only when the owner asks for a notification subscription around a configuration change.

Resolve every id from a read before writing. Never invent a unit, actor, agent or board id.

## References

Load a reference with `load_skill` `{ "name": "org-admin", "file": "references/<name>.md" }` only when the task needs it:

| File | Contents | Load when |
|---|---|---|
| `references/structure-and-access.md` | Tool contracts for units, leads/deputies, primary units, agent owners, member roles/removal, board owning units; board rule target vocabulary | Creating or changing org structure, reporting lines, ownership, membership access or board units |
| `references/escalation-and-audit.md` | Tool contract for `org_escalation_policy` actions (list/create/update/delete/preview/events), event/step/target/action schema, selection rules, status SLAs, defaults and `effectiveFrom` | Creating, updating, disabling, previewing or deleting an escalation policy or status SLA, or reading escalation audit history |
| `references/workflows.md` | Step-by-step recipes for every org-admin change (unit tree, lead/deputy, primary unit, board unit, policy, status SLA, policy disable, role change, offboarding, audit) | Executing any org-admin procedure; read the matching recipe before writing |
| `references/team-bootstrap.md` | Full field schema, nested trigger/condition/action/target shapes, limits, idempotency rules and example for `org_team_bootstrap` | Calling `org_team_bootstrap` to bootstrap or extend a team in one transaction |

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

All ids come from `org_directory` (`action:"directory"` or `action:"unit"`), `org_member` (`action:"list"`), `issue_board_list` or the parent record's read-back.

| Surface | Tools | Reference |
|---|---|---|
| Units and reporting lines | `org_unit` (`action`: `create`, `update`, `delete`, `chain`, `member_add`, `member_update`, `member_remove`, `actor_primary_unit_set`) | `references/structure-and-access.md` |
| Members, owners, board units | `org_member` (`action`: `list`, `update`, `remove`), `org_agent_owner_set`, `org_board_unit_set` | `references/structure-and-access.md` |
| Escalation policies and audit | `org_escalation_policy` (`action`: `list`, `create`, `update`, `delete`, `preview`, `events`) | `references/escalation-and-audit.md` |
| Team bootstrap | `org_team_bootstrap` | `references/team-bootstrap.md` |

Errors are actionable and name the fix: unknown unit, departed/inactive actor, second policy in a scope, cycle or depth, last owner, unresolved target. Do not retry an unchanged call; correct the input or report the gap.

## Before any write

1. Resolve every actor, unit, agent and board id from a read (`org_directory` with `action:"directory"` or `action:"unit"`, `org_member` `action:"list"`, `issue_board_list`) — never invent ids or use display names as ids.
2. Read the current state and chain (`org_unit` `action:"chain"` in `accountable` and `any` modes when a lead, primary unit or board unit is involved).
3. For escalation policies, run `org_escalation_policy` `action:"preview"` and report every step's `resolved`/`unresolved`/`subject-required` status before enabling.
4. Make the single write, then read it back and run the Verification checklist below.
5. For irreversible tools (`org_unit` `action:"delete"`, `org_member` `action:"remove"`, `org_escalation_policy` `action:"delete"`), confirm the owner asked for this exact change before passing `confirm=true`.

| Common request | Follow this recipe |
|---|---|
| Build or extend the unit tree | `references/workflows.md` "Create a unit tree" |
| Appoint a lead or deputy | `references/workflows.md` "Appoint a lead or deputy" |
| Move an agent's primary unit | `references/workflows.md` "Move an agent's primary unit" |
| Set or clear a board's owning unit | `references/workflows.md` "Set a board's owning unit" |
| Create or edit an escalation policy / status SLA | `references/workflows.md` escalation recipes + `references/escalation-and-audit.md` schema |
| Disable a policy safely | `references/workflows.md` "Disable a policy without losing org fallback" |
| Change a role or offboard a person | `references/workflows.md` role/offboarding recipes + `references/structure-and-access.md` tool contracts |
| Audit a unit, chain or escalation events | `references/workflows.md` "Audit a unit or chain" + `references/escalation-and-audit.md` |

## Guardrails

- These tools are root-level configuration. Never grant them to a subagent, a worker, a preset role or an agent that also runs untrusted input. One designated master agent is the intended holder.
- Agents never decide approvals. Approval authority is person-only; the master may inspect policy and member access but must not attempt to decide or delegate a decision.
- Invitations and credentials are human flows. This surface has no invite, password, secret, app-connection, Telegram, Google or GitHub tool. Report the missing setup step; never invent a user, token or credential.
- There is no DM or chat configuration tool. Thread membership and channel setup stay in the owner UI and the thread tools; do not use a member or unit change as a substitute.
- Changes are immediate: there is no staging, preview transaction or undo. Deleting a unit, policy or member is irreversible through these tools. Read back after every write.
- The irreversible tools `org_unit` `action:"delete"`, `org_member` `action:"remove"` and `org_escalation_policy` `action:"delete"` require `confirm=true`. Confirmation is a statement that the owner asked for this exact change, not a retry mechanism. `org_unit` `action:"member_remove"` is destructive to the membership but reversible by re-adding and takes no confirm.
- Keep the org fallback. Pausing a unit policy is safe only when an enabled org policy for the same event exists; deleting the org policy removes the fallback for the whole org.
- Owner departure does not transfer ownership, and the last-owner guard exists to keep the org administrable. Never work around it.
- Escalation history is the audit trail and survives policy deletion: events keep their policy and step snapshots. Report `skipped`/`failed` events with their reason instead of claiming delivery.
- Do not use these tools for daily issue dispatch, comments, labels or board status edits; those belong to the issues tools.

## Verification checklist

Run each check after a change and report `PASS`, `FAIL` or `BLOCKED` (with the reason). `BLOCKED` is not `PASS`.

| Check | PASS marker | FAIL marker |
|---|---|---|
| Unit create | `org_directory` (`action:"unit"`) returns the unit with the intended `parentId`, `kind` and lead | unit missing, wrong parent, duplicate name accepted |
| Unit tree safety | cycle/depth attempt is refused and names the offending parent | cycle accepted or unit detached silently |
| Lead/deputy | exactly one lead; deputy listed; chain `resolved` is the expected person | two leads, no deputy fallback, or agent lead in `accountable` result |
| Primary unit | exactly one `isPrimary` membership for the actor; directory/team card shows the new unit | two primaries, stale primary, or membership role changed unexpectedly |
| Agent owner | agent read-back shows the intended active person owner, or `null` | departed/agent actor accepted as owner |
| Board unit | board read-back shows the intended `departmentId`; `null` clears | board unchanged or rule targets rewritten |
| Policy create | `org_escalation_policy` `action:"preview"` resolves every step or marks it `subject-required`; `effectiveFrom` is now | second policy for the same event/scope created, unresolved or subject-required target hidden |
| Policy disable | fresh subject uses the enabled org policy; unit policy has no new event | unit policy still wins, or no org fallback exists |
| Policy delete | policy absent from list; prior escalation events remain readable; org fallback still resolves if one exists | prior events disappear with the policy, or a deleted default is recreated |
| Event audit | `org_escalation_policy` `action:"events"` shows the expected step, target and state | duplicate event per anchor, missing target, false success |
| Member role | `org_member` `action:"list"` shows the exact new capability set and derived role | old set retained or unknown capability accepted |
| Last owner | demoting/removing the only owner is refused with an actionable message | last owner removed or silently demoted |
| Offboarding | actor departed, memberships gone, open cards unassigned with reason `departure` | membership remains, open cards keep the departed actor, owner silently transferred |
| Viewer negative | a viewer still gets 403 on structure/policy/member writes | viewer write succeeds or viewer read fails |
| Root-level warning | the agent reports that changes are immediate and audited, and names the human-only approval/invite/credential boundaries | the agent claims it can decide approvals, invite people or configure chat |
