---
title: "Issue board overview"
order: 0
description: "How issue boards organize cards into columns and connect cards, people, agents, and automation."
---

# Issue board overview

## Boards

An issue board is an organization-scoped workspace for cards. A board carries a name, description, icon, color, owning unit (`departmentId`), an active or archived status, columns, rules, a board-default run cap (`maxRunsPerStatus`, default 10), and a board-level concurrent-run limit (`maxConcurrentRuns`, unlimited when null). Boards can be created from one of four templates (**Dev**, **Simple**, **CRM**, **Blank**), from a saved board preset, or by importing a `harnesys.board` JSON export with remapping for actors, agents, labels, units, execution profiles, and workflows. The board list and settings are covered in [Boards and columns](/work/boards/).

Opening a board shows a header with view segments:

| View | What it shows |
| --- | --- |
| **Board** | Columns as a kanban; drag cards between columns, quick-create in non-closed columns, per-column rule footer. |
| **List** | Cards sorted and filtered as rows. |
| **Automation flow** | The flow canvas and side panel for columns, settle edges, rules, scripts, workflows, warnings, and a dry run on a card. |
| **Roadmap** | Scheduled cards placed by start and due dates. |

Header actions include **Export JSON**, **Filter**, **Columns** (hide/show columns), **Sort**, and **Board settings**; the header search icon expands into **Search issues**. On desktop, the board view tabs, search, and **Filter** appear as icon buttons in the header toolbar and **Filter** opens a popover; on mobile all actions and view modes stay in the header menu and **Filter** opens a bottom sheet. Epic filtering shows a rail of parent issues of type `epic`. The board settings dialog holds board identity, owning unit, board concurrent runs, shared labels, archiving, deletion, export, board presets, and a shortcut to **Open Automation flow**.

## Cards

Cards are issues. An issue holds a title, markdown description, status column, priority `1`–`4` (Critical, High, Medium, Low), type (`initiative`, `epic`, `story`, `task`, `bug`, `research`, `feature`, `improvement`, `review`), labels, one assignee actor, optional parent and subtasks, dependencies, start and due dates, source binding (`sourceId`, branch, `workspaceSubpath`, `worktreeOnStatus`), attachments, comments, an execution journal, fire trail, verdict, and optional `clientKey`. The WebUI new-issue draft, REST endpoint, and tool create all default priority to `3` (Medium) and type `task`; the draft starts in the board entry column. Full field behavior and validation are in [Issues](/work/issues/).

Cards render on the board with type icon, issue code (`ISSUE-<first 8 hex>`), priority dot, title, labels, assignee, due date, attachment and comment counts, thread chip when an issue thread exists, and status indicators such as **Waiting for a free run**, **Last run failed**, and a no-rule warning when a started column has no matching assign rule. Dragging a card between columns moves it; the issue drawer opens from any card and edits fields, comments, attachments, dependencies, subtasks, source/worktree, escalation, script/workflow runs, and fires.

## Columns

Columns are board statuses with a key, label, color, order, category, entry flag, and optional run limits:

- **backlog** — cards wait; runs do not start here and there are no settle edges.
- **started** — cards work; only this category starts agent runs, and settle edges leave started columns.
- **finished** — terminal; entering closes the issue and stops an active run.
- **cancelled** — terminal; entering closes the issue and stops an active run.

Exactly one column is the **entry** column where new issues land. A board needs at least two columns, and status keys are immutable. Columns, their order, and their settings are edited on the Automation flow canvas or with the board status API/tools; see [Boards and columns](/work/boards/).

## Agents and people

People and agents share one actor id space. An issue's assignee can be a person or an agent (or an assignment target that resolves to one, such as a unit lead). **People own cards; agents run them.** Assigning an agent in a started column starts a run (subject to guards, blockers, run cap, and capacity); assigning a person records the owner and starts nothing. When an agent runs a card, the issue carries an execution with its agent, execution profile, run id, and dispatch state (`queued`, `running`, `needs_input`, `waiting`, `handoff`, `blocked`, `failed`, `idle`). Issue conversations with an agent live in issue threads linked to the card.

Agents interact with cards through the `issues` pack tools (`board_*`, `issue_*`, `label`, `issue_verdict`, `issue_escalate`, `board_watchdog_set`, etc.); REST controllers expose the same resources under `/api/orgs/:orgId/boards`, `/issues`, `/labels`, `/issue-assignments`, `/issue-dispatch`, and escalations. Tool batching and exact fields are listed in [Work and automation tools](/tools/reference/work/) and the [Boards, issues, and dispatch API](/api/rest/boards/).

## Automation

Board automation has four connected layers:

1. **Rules** — triggers (`status_entered`, `issue_created`, `run_settled`, `script_settled`, `workflow_settled`), ANDed conditions, guards, and ordered actions (`assign`, `redispatch`, `set_status`, `notify`, label changes, `unassign`, `stop`, `run_script`, `run_workflow`). See [Board rules and scripts](/work/rules/).
2. **Flow** — settle edges derived from `run_settled` rules with `set_status`, column executors from `status_entered` assign rules, verdict branches, script/workflow steps, warnings, and a declared-vs-performed view of card movement. See [Board flow](/work/flow/).
3. **Dispatch and escalation** — one execution per card, reconciler passes, capacity queue, run caps, nudge/redispatch, level-triggered escalation policies, board watchdogs, approval escalation, and escalation event history. See [Dispatch and escalation](/work/dispatch/).
4. **Organization automation** — board rules can start workflows, publish to activity feeds through events, and pair with schedules, webhook triggers, and platform event subscriptions. See [Automations overview](/automation/), [Workflows](/automation/workflows/), and [Activity feeds](/automation/feeds/).
