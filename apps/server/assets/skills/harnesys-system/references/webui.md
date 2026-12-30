# WebUI — navigation map

Routes come from `apps/webui/src/app/routes.tsx` and `apps/webui/src/shared/config/routes.ts`. Every org route is prefixed with `/o/<orgId>`; the app redirects `/` to the desk of the active org.

## Top-level routes

| Route | Screen |
|---|---|
| `/login`, `/signup`, `/accept` | Sign in, create the first owner account, accept an invite. |
| `/onboarding/choose` | First run: create an organization or join an existing relay. |
| `/onboarding/create` | Organization name and optional working folder. |
| `/onboarding/provider/:orgId` | Connect a model provider (name, driver, API URL, key) and discover models. |
| `/onboarding/models/:orgId` | Attach models the org may use; the first attached chat model becomes the project default; manual model name fallback; can skip. |
| `/onboarding/presets/:orgId` | Add agents from presets; Genie is pre-selected; preset model nodes are seeded from the project default; then enter the desk. |
| `/onboarding/join` | Join a relay as a worker (relay URL, org id, invite code). |
| `/o/<orgId>/` | Desk. |
| `/o/<orgId>/inbox` | Inbox page (approvals). |
| `/o/<orgId>/settings/<category>` | Settings page, defaulting to `appearance`. |
| `/o/<orgId>/settings/addons/<addonId>` | Add-on detail page. |
| `/o/<orgId>/settings/apps/<providerId>` | Provider-app detail (applications and connected accounts). |
| `/worker` | Worker relay view for accounts whose role is `worker`. |

Desk tabs are addressed under the desk route: `thread/<threadId>`, `board/<boardId>`, `dashboard/<dashboardId>`, `spawn/<threadId>/<spawnId>`, `terminal/<sessionId>`, `attachment/<issueId>/<attachmentId>`. File and diff tabs always carry a project id: `/o/<orgId>/<projectId>/file/*` and `/o/<orgId>/<projectId>/diff/*`.

## Desk shell

- **Left sidebar** (`widgets/project-sidebar`, or the modern rail in `widgets/project-rail`): org header, product tour trigger and assistant toggle in the header/rail footer; then sections Inbox, Threads, Issues, Sources, Dashboards, Experiments, Workflows, Automations, Git, Terminal. Sections can be reordered, collapsed, hidden and resized; a collapsed sidebar becomes an icon rail. Footer holds the app version (links to Updates), the section visibility/config menus and account access.
- **Center**: an IDE-style tab area. Opening a thread, board, dashboard, file, diff or terminal adds a tab; with no tabs the desk shows the “Nothing open” home with actions to start a thread or an issue.
- **Right inspector**: for a thread it shows the agent inspector (Inspector, Files, Memory, Requests tabs), for a dashboard it shows the widget constructor, for a file it shows file details. Width is resizable.

## Sidebar sections

| Section | Lists | Actions |
|---|---|---|
| Inbox | Unread assignment, mention and escalation notifications, plus pending approvals with counts/badges. | Open the item; bell opens the Inbox page. |
| Direct messages | Person-to-person `direct` threads. | `+` opens New chat; a person starts a DM, several people a group, an agent an agent chat. |
| Agents | Top-level agents, with their threads nested; delegates shown under parents. | `+` opens the preset marketplace; gear opens Configure agent. |
| Channels | Group threads (`kind: group`). | `+` opens the new-channel dialog (members, agent responders). |
| Issues | Boards, sorted by last update; each row shows its owning unit when set. | `+` creates a board from a template; gear opens board settings. |
| Sources | Attached folders and git repositories with file trees and index state. | `+` attaches a folder, a remote git source, or a folder on a saved SSH host; visibility/index controls. SSH sources support files and terminal until the host becomes a fleet node. |
| Dashboards | Org dashboards. | `+` creates a dashboard; gear edits name/icon/color or deletes. |
| Automations | Installed add-on trigger automations with status and label. | `+` opens the trigger picker (only kinds whose add-on is connected); gear configures thread/mode/workspace and the **Scripts** block (pre/post commands, gate, Test, recent runs), the same values an agent sets through the add-on's trigger tools. |
| Git | Changed files per source. | Commit, Push, Update, Add all/selected, New Branch, branch checkout/delete, initialize repo, refresh. Clicking a file opens its diff tab. |
| Terminal | Terminal sessions (host, ssh, REPL). | `+` offers the local shell and saved SSH hosts; sessions appear in the sidebar and can be shared with agents. |

## Boards and issues

Open a board from Issues; it becomes a tab. The board surface (`features/manage-issues/ui/board-surface.tsx`) has columns for each status, filtered and sorted views, and a card per issue. The board header shows the owning unit when set (`Unit: <name>`). A **Roadmap** view shows the board's issues on a timeline with drag/resize date editing, grouping, and blocker links.

- **Board templates** (`packages/contracts/src/board-templates.ts`): `dev` (Backlog → Todo → In Progress → In Review → Done / Cancelled), `simple` (Todo/Doing/Done), `crm` (Lead → Qualified → Negotiation → Won/Lost), `blank` (Backlog/Done).
- **Statuses** carry `category` (`backlog`, `started`, `finished`, `cancelled`), a color and an optional entry flag. Transitions are free; moving an issue is drag-and-drop or the move dialog.
- **Rules** fire on `status_entered`, `issue_created` or `run_settled` (required `outcomes`, optional source-column `statusKey`), with conditions (`has_label`, `has_not_label`, `has_priority`, `has_type`, `has_open_blockers`, `assignee_kind`, `attempts`) and actions (`assign`, `set_status`, `notify`, `add_label`, `remove_label`, `unassign`, `stop`, `wake_agent`, `redispatch`). `assign` takes an actor, unit-lead or assignee-unit-lead target and may pin an execution profile. `notify` fans out to actor, unit, org-role, assignee or author targets. Skipped targets report `unresolved-target`, `departed-target` or `unsupported-target`. Rules cascade up to 5 transitions and preview before save. A `run_settled` rule pinned with `statusKey` plus a `set_status` action is a board edge: the platform moves the card when a run settles in that column.
- **Issue drawer**: title and Markdown description, status, priority (1–4), type (`initiative`, `epic`, `story`, `task`, `bug`, `research`, `feature`, `improvement`, `review`), assignee actor (person or agent; units resolve to their lead), assigned-by/time, labels, planned start and due dates, parent issue/subtasks, dependencies (`blocks`, `relates`, `duplicate`), attachments (uploaded file or source-file reference), comments, fire trail, dispatch state, and the source/branch/worktree binding when the issue runs against a repo. `assigneeAgentId` is a transitional derived field; the canonical values are `assigneeActorId`/`assigneeKind`.
- **Dispatch**: an assigned issue entering a `started` status fires that agent in an issue thread (`kind: issue`). Only one active execution per issue; a fresh dispatch is blocked by an active run, uncommitted changes or unpushed commits (a self-handoff move by the run's own agent is accepted and the next run waits for settle). “Nudge” re-fires the assignee after edits.
- **Board settings** (gear): board name, description, owning unit (unit picker, clearable), color, icon; statuses editor (add/rename/reorder/remove, entry status); rules editor with preview; danger zone (archive/delete board). The owning unit drives escalation resolution for the board's issues; without one, rules use the assignee's primary unit.

## Dashboards

Open from the Dashboards section; each dashboard is a tab with a pixel canvas and a right-hand inspector.

- Create via `+`: name, icon and color.
- Widgets are `WidgetDoc` JSON. The inspector edits the selected widget: layout rect, sources, props, derived values, state, bindings, events/actions, refresh; there is a raw JSON editor and a template gallery.
- Agent-authored widgets land as **drafts**. A human reviews the widget’s effects (sources, API calls, external invocations, vault entries) in the approve dialog, then activates it.
- Dashboard settings (gear) rename, recolor, change icon or delete; widgets can be moved on the 8 px grid, resized and deleted.
- Full authoring contract lives in the bundled `widget-creator` skill; the dashboard tools (`dashboard`, `dashboard_template`, `dashboard_widget`) are the agent surface. Templates include core starters (for example **Proactive pulse**) plus templates contributed by enabled add-ons (`<addonId>:<templateId>`); add-on catalog entries appear as `<addonId>:<entryId>`.

## Chat

The New chat dialog (`features/create-chat`) starts one of three conversations: one person opens a private
`direct` thread, several people a `group` channel, one agent a `chat` thread. New agent chats are
private by default (`members`, owner plus agent); the thread settings popover offers **Share with
org** (`PATCH /threads/:id/visibility`), mute/read state, members and roles, context files,
responder mode and leave/delete. A `group` channel lists every member actor; a person-to-person DM
is idempotent by `dm_key`. Legacy `chat` and `issue` threads stay org-visible; old `schedule` and `webhook` rows are migrated to `chat`.
The composer sends explicit `mentionedActorIds` with the `@handle` text; a mention of a person lands
in their inbox, a mention of an agent wakes that agent. Direct messages and Channels are separate
sidebar sections; agent threads stay under the agent row.

## Inbox

The bell opens `/o/<orgId>/inbox`: tabs **All**, **Assignments**, **Mentions**, **Approvals** and
**Escalations**, with Pending/History on the list tabs. Notifications are personal (assignment,
mention, escalation, structure) and org notices appear read-only in All; approvals are decided in
the Approvals tab and are not duplicated as notification rows. Each card links to its subject;
updates arrive over SSE. The sidebar Inbox section and the bell show the personal unread count.

## Agents

- Agents section `+` opens the Presets modal (`features/preset-marketplace`): filter All / Mine / System / Registry, inspect a preset, create an agent/board from it, import or export presets, duplicate, and start a new agent from scratch. Import accepts a portable `.agent-preset.zip` agent archive (or `.board-preset.json`); Registry is a UI placeholder for now.
- Agent configuration has one preset action: **Save as preset** (captures the whole agent tree into a user preset). There is no separate Export bundle action.
- Gear on an agent opens **Configure agent** with categories: Identity, Capabilities (packs), Access (sources, MCP, secrets), Execution (host/profile), Limits (budget, spend), Context (compaction), Memory, Graph, Subagents, Hooks, Modes. Model, effort and generation knobs live only in the Graph node inspector; the composer shows the default node's model read-only.
- Threads are opened from the agent row; the thread view carries the journal (run events, tool calls, approvals). The right inspector has four tabs: Inspector (agent details and this thread’s plan), Files, Memory (pins and semantic facts), Requests (raw model requests).

## Assistant panel

`widgets/assistant-chat` renders a floating chat over the whole org layout (`AssistantChat` in `app/routes.tsx`).

- The sparkles button in the sidebar header toggles the panel; the collapsed form is a draggable launcher with unread and run-status dots.
- The header switches **agent** (every top-level agent in the org) and **thread** (that agent’s chat threads, plus “New chat”). The choice is remembered per agent in local storage.
- With no thread yet it starts one automatically. The empty state offers three generic starter prompts.
- Position, size and open state persist across reloads.

## Settings pages

`/o/<orgId>/settings/<category>` — the sidebar groups and each pane:

| Group | Category | Configures |
|---|---|---|
| Workspace | `appearance` | Theme, scale, accent. |
| Workspace | `vcs` | Commit message model and format instructions, git version and author on this host, git status colors. |
| Workspace | `chat` | Chat font size, follow mode, detail mode, detailed stats. |
| Workspace | `editor` | Editor font, tabs, wrapping, minimap, whitespace. |
| Workspace | `notifications` | Sound alerts for approval requests. |
| Workspace | `updates` | Version, release notes, auto-update. |
| Account | `account` | This user’s password and sessions on this host. |
| Agent setup | `skills` | Org, system, host, plugin and source skills; create, install, update, delete, reset system skills, reload, source auto-load. |
| Agent setup | `mcp` | Org MCP servers (`mcp.json`), check/toggle/remove. |
| Agent setup | `modes` | Mode presets: tool policies (`tool:<toolName>` and per-action `tool:<toolName>:<action>`), pack preload, disabled tools, exposure, instructions, skills. |
| Agent setup | `plugins` | Org plugins under `pluginsDir` / `plugins-data`. |
| Agent setup | `packages` | Capability packs and the org tool catalog. |
| Agent setup | `lsp` | Org language-server defaults (`lsp.json`). |
| Agent setup | `toolchain` | Binary PATH resolution: shell, node version, extra dirs. |
| Agent setup | `addons` | Installed add-ons, install package, open add-on detail (activation, permissions, knowledge sources, diagnostics, logs). |
| Agent setup | `browser` | Browser engines per host and the org default engine. |
| Infrastructure | `hosts` | Machines this org can reach: add and trust SSH hosts (password, Vault key, key file), open terminals, attach and edit SSH sources, run the doctor, and turn a host into a fleet node with the provisioning wizard (update, restart, logs, uninstall). |
| Infrastructure | `profiles` | Execution profiles: pools of hosts where agents may run. |
| Integrations | `apps` | Provider applications and connected accounts shared by add-ons. |
| Integrations | `providers` | LLM and embedding providers, model discovery/attach, project default model for new agents, import/export. |
| Integrations | `secrets` | Org secrets and variables for MCP, integrations and SSH host credentials; secret values keep newlines, so pasted private keys stay valid. |
| Organization | `general` | Org name/description, leave, delete. |
| Organization | `structure` | Unit tree, kind, lead, members, primary unit, reporting lines and escalation policies. |
| Organization | `members` | People and agents directory with unit/status/owner filters, access, members and invite codes. |
| Organization | `usage` | Token and cost usage, budgets. |
| Organization | `audit` | Security and fleet events. |
| Support | `support` | Ways to support the project. |

## First run

1. `/onboarding/choose` — create or join.
2. Create → provider → models → agents. Each step auto-skips when its signal is already satisfied (a provider exists, a model is attached, an agent exists); models also offers “Skip for now”.
3. Entering the desk the first time starts a guided **product tour** (`features/onboarding/ui/product-tour.tsx`). It dims the interface and spotlights, in order: the org menu, the sidebar sections overview, Inbox, Threads, Issues & boards, Sources, Dashboards, Workflows, Automations, the Home quick-create actions, the assistant toggle and the settings menu, then closes on a summary card. Arrow keys navigate, Left/Right step back and forward, Escape or Skip closes.
4. The tour runs once per organization (completion stored in browser local storage under `harnesys.tour.v1`). It can be replayed from the compass button in the sidebar header or modern rail footer, from the organization menu → **Product tour**, or from the Home **Take the tour** action card.
5. No boards, issues, rules or other demo content are seeded for a new organization. Empty sidebar sections offer their own create actions (for example **New board** in Issues, **New dashboard** in Dashboards, **Add source** in Sources).
6. On a fresh desk, the Home **New issue** action opens the board preset dialog first when no board exists, then creates the issue on that board. The assistant’s empty thread offers three generic starter prompts.
