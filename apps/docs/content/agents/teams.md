---
title: "Teams, departments, and structure"
order: 13
description: "How agents and people are organized into units with leads, reporting lines, assignments, escalation policies, and team bootstrap."
---

## Organization structure

Structure lives under **Settings → Structure** ("Units, leads, members, and reporting lines."). The chart shows units (departments) as a tree, with counts of units, agents, and people, and a warning banner listing units without an active lead. People and agents share the actor directory; units group both. Organization membership, roles, and capabilities are covered in [Members](/security/members/).

Each unit (`DepartmentPublic`) has:

- `name` — unique in the organization (`department name taken in org`);
- `kind` — `division`, `department`, `team`, or `squad` (UI labels from department kind options; default `department`);
- `description` — free text ("What this unit owns and how accountability works.");
- `parentId` — optional parent unit; roots have no parent;
- `lead` — a single actor (person or agent) with membership role `lead`, or none;
- `members` — actors with membership role `lead`, `deputy`, or `member`, a `isPrimary` flag, and `joinedAt`.

Structure rules:

- Managing units requires `member.manage`; reading structure requires organization read access. Without `member.manage` the pane is read-only ("Read-only. Managing units requires the member.manage capability.").
- **Nesting.** A unit cannot be moved under itself or a descendant (cycle) and depth cannot exceed 20 (`DEPARTMENT_CYCLE`, `DEPARTMENT_DEPTH_EXCEEDED`). Moving is done from the unit sheet or by dragging on the chart.
- **Deletion.** A unit with child units cannot be deleted (`Department X still has N child unit(s); move or delete them first`). Deleting a leaf unit removes its memberships and unit-scoped escalation policies; members and their agents stay. The confirmation states this explicitly.
- **Name conflicts.** Names are unique, trimmed, non-empty.
- **Membership changes** require active actors (`Only active actors can join a unit`; departed or inactive actors are refused). Adding an existing member with a new role or primary flag reconciles instead of duplicating.

## Units and leads

A unit sheet has three tabs: **Overview**, **Members**, and **Accountability**.

- **Leadership.** The **Overview** tab shows the current lead (avatar, name, "Agent · unit lead" or "Person · unit lead") or "No lead assigned". A lead picker accepts active people or agents; **Clear** removes the lead. Setting a lead upserts a membership with role `lead` and demotes the previous lead to `member`; clearing the lead demotes the current lead to `member` and runs lead repair. If a lead departs, the unit shows as departed-lead until a new lead is set.
- **Members.** **Add a person or agent** opens an actor picker (only actors not already members, stale actors disabled) with role (Lead / Deputy / Member) and a **Primary unit** switch. Each member row shows kind badge (Person or Agent), status badges, a **Primary** chip, a role selector (changing to Lead sets the unit lead), a menu with **Message** (disabled for unavailable actors), **Make primary unit / Unset primary unit**, and **Remove from unit**. Removing a member keeps their other memberships and assignments.
- **Single lead, single primary.** Each unit has at most one `lead` (assigning a new one demotes the old one). Each actor has at most one primary unit: setting `isPrimary` clears the flag on the actor's other memberships. Multiple deputies are allowed; the accountability chain uses the earliest active deputy when no lead resolves.
- **Agents.** Creating an agent with a `departmentId` adds its actor to that unit as a primary member. Changing the agent's **Primary unit** in Identity calls `setPrimary` for the agent actor. Secondary memberships are managed from Structure. The agent's `departmentId` reflects its primary unit; the directory lists each actor's memberships and roles.
- **Agents and owners.** Unit membership grants no ownership. An agent's owner is a person; a unit's lead can be a person or another agent. An agent leading a unit does not own the agents in that unit.

## Reporting lines

Reporting lines are parent links on units plus membership roles. The **Accountability** tab previews the chain from the selected unit up to the root, with two modes:

- **Accountable** — walks up the chain and resolves the nearest active **person** lead or deputy, skipping agent leads. This is the mode used for "who answers for this unit" and for lead-chain escalation resolution.
- **Any lead** — accepts the first active lead or deputy of either kind (person or agent).

Each chain step shows unit name, kind, lead, deputy, and status: `active`, `leaderless`, `departed-lead`, or `cycle`. The response includes issues for cycles, leaderless units, and departed leads; the preview lists them in a warning banner ("Nobody resolves for this mode. Set an active lead or deputy." when unresolved).

The same chain drives:

- the **Team card** injected into an agent's runtime context: which unit the agent belongs to, unit lead and status, the agent's owner and presence, teammates with roles, parent unit, and open inbox summary;
- escalation targets such as `subject-lead` (lead of the subject's owning unit, walking up ancestors), `department-lead`, `lead-chain` (returns the active people found across chain steps in accountable mode), and `assignee-department-lead` (lead of the assignee's primary unit);
- the structure warning banner counting units without an active lead. Accountability and escalation need an active person somewhere up the chain.

## Assignments

Agents and people are both assignable actors on issue boards and in threads:

- **Issue assignment.** Issues carry an assignee actor (person or agent). When an issue triggers an agent run, that run belongs to the issue thread and the assignee's context. Board rules can assign an agent or a person role (with optional execution profile mapping); the board's unit and the assignee's primary unit determine escalation ownership. See [Issues](/work/issues/), [Boards](/work/boards/), and [Dispatch](/work/dispatch/).
- **Work visibility.** An agent's open assignments appear in its inbox summary and are counted in deletion impact. Deleting or departing an actor calls the assignment service to depart the actor from assignments; the deletion impact view reports open assignments, units, own and group threads, active runs, subagents, and escalation steps that reference the actor before deletion.
- **Threads.** Group threads have multiple actor members with optional responder mode; personal/issue threads belong to one agent. Thread membership is separate from unit membership; see [Threads](/threads/).
- **Escalation actor targets.** A policy step can target a specific actor by id; if that actor is departed or inactive, the card warns that the step will not reach them.

## Escalations

Escalation policies live under **Settings → Escalation policies** ("Decide who is notified, and when, if an event goes unanswered. Policies are set for the whole organization or per unit; the nearest enabled policy wins."). Reading requires `desk.read`; creating, updating, and deleting requires `org.update`.

- **Scope and inheritance.** A policy belongs to the organization (`departmentId: null`) or to one unit. For an event, the closest enabled policy wins: start at the subject's owning unit, walk up ancestors, then fall back to the organization policy. The UI shows policies inherited from a parent unit or "the organization"; creating an own policy overrides an inherited one. Policies have an `effectiveFrom` timestamp; when a policy changes or is re-enabled, it becomes effective from now and existing subjects are not backfilled (manual escalation reports "the policy changed after this subject entered the state; it re-arms at the next activity or reassignment").
- **Events.** `issue.unassigned`, `issue.stalled`, `issue.overdue`, `approval.pending`, and `issue.status_aged` (board watchdog, scoped to a board and a set of board statuses; configured through `board_watchdog_set`, not the general escalation page). The general page lists the four issue/approval events. Status-keyed watchdogs in the same scope must not overlap status sets.
- **Steps.** Each policy has 1–10 ordered steps: `afterMinutes` (whole minutes; must be ≥ 0 except for `issue.overdue`, where negative offsets mean before the due date), a target, and an action. Steps run while the event stays unresolved.
- **Targets.** `subject-lead`, `assignee`, `assignee-department-lead`, `department-lead` (unit chosen), `lead-chain` (optional start unit), `org-role` (`owner` or `admin`), `department-members` (unit chosen), and `actor` (specific actor). Approval events reject assignee-based targets.
- **Actions.** `notify` (in-app/notification), `assign` (assign the issue), and `set_status` (move the issue to a board status key). Approval policies may only `notify`. `assign` requires a single-actor target (subject-lead, assignee-department-lead, department-lead, lead-chain, actor). `set_status` requires a status key.
- **Resolution errors.** If a step's target cannot resolve (no owning unit, leaderless chain, departed actor, missing owner, missing role holder), the policy preview marks the step unresolved with a reason. Manual escalation returns a preview and can advance past unresolved steps only with `advance=true`; skipped steps are recorded with a `manual-skip:` detail. An in-flight step blocks advancing past it (`ESCALATION_STEP_IN_FLIGHT`). A card can also be escalated manually with `issue_escalate`.
- **Execution and retries.** Fired steps create escalation events with states `claimed`, `done`, `skipped`, `failed`; claims expire after 10 minutes; failed steps retry up to 3 attempts. Delivery and notification details are described in [Notifications](/desk/notifications/) and [Issues](/work/issues/).

## Team bootstrap

Agents can create a whole team in one transaction with the `org_team_bootstrap` tool (`TeamBootstrapBody`):

- an `idempotencyKey` (8–128 characters) makes the call replay-safe: a repeated key returns the stored result with `mode: "replayed"` instead of creating duplicates;
- up to 20 units nested up to depth 20, referencing existing units or new unit keys, with optional lead by agent key or actor id;
- 1–20 agents, each either referencing a preset id or supplying name, role, and instructions, with unit assignment, membership role, primary flag, owner, sources, skills, MCP servers, tools, packs, budget, graph, permissions, and color;
- one board with 2–20 statuses and up to 50 rules (the same board rule schema as presets);
- up to 10 escalation policies with up to 10 steps each, scoped to units, validated against the bootstrap board's status keys.

Planning rejects duplicate unit/agent/policy keys and names, missing leads, cycles, unknown units/sources/owners, conflicting lead definitions, and invalid escalation steps before anything is written. The result lists created units, agents (with actor ids), board, policies, and warnings (for example units without a lead or agents without an owner).
