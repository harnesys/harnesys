---
title: "The desk"
order: 0
description: "The main workspace shell: sections, tabs, the desk home, settings entry points, live updates, and appearance."
---

## Layout

The desk is the main workspace for one organization, served at `/o/:orgId/`. It has four layers:

- A top bar with the organization switcher, the sidebar toggle, the open tabs, an editor-group menu, an **Open preview** button, and a **Show inspector** / **Hide inspector** button.
- A narrow vertical rail on the left with one icon per workspace section. Selecting a section opens the section panel beside it.
- The main island: the active tab, or the desk home when nothing is open.
- An optional inspector on the right, for the active thread, file, dashboard, eval, preview, or workflow tab.

The left side of the shell is resizable. The sidebar width is stored in `harnesys.sidebar-width` (default 240, range 192–512) and the inspector width in `harnesys.inspector-width`. Both the rail and the inspector are hidden or shown through the shell controls; the rail and section panel also follow the **Sidebar** layout choice in Settings → Appearance.

Workspace tabs are kept per organization in the browser's local storage. Switching organizations restores that organization's workspace instead of mixing tabs across organizations. Open tabs stay mounted while their tab is open, so switching away from a thread or file preserves its local state.

The workspace section list, in default order, is:

| Section | Label | What it contains |
| --- | --- | --- |
| `inbox` | Inbox | Notifications, approvals, memory promotions, and waiting or failed threads. |
| `threads` | Threads | Active conversations grouped by agent, group, person, issue, eval, run, or workflow. |
| `issues` | Issues | Boards, columns, and issue threads. |
| `feeds` | Feeds | Activity feeds and their entries. |
| `projects` | Sources | Projects and repositories, file trees, Git status, and file actions. |
| `dashboards` | Dashboards | Dashboard list. |
| `evals` | Experiments | Eval benches, suites, and scorecards. |
| `workflows` | Workflows | Workflow library and workflow runs. |
| `automations` | Automations | Schedules, webhooks, and add-on triggers. |
| `git` | Git | Git branches, changes, and commit workflow. |
| `terminal` | Terminal | Terminal sessions. |

`Automations`, `Git`, and `Terminal` are folded by default in the section accordion; the other sections start expanded. Sections can be dragged on the rail to reorder, hidden from the sections visibility menu, and resized when docked. Their live status is reflected on the rail icon: a live dot while something is running, and a count badge for attention items or failures.

Section panels support their own search field when opened from the section actions menu (**Search** / **Hide search**). The search query is stored per section. See [Search](/desk/search/) for what each search covers.

## Desk home

With no open tabs, the main island shows the desk home surface, headed **Ready when you are** with the line "Open items from the sidebar appear here as tabs — or start something new below." The selected appearance background sits behind it.

If onboarding is incomplete, a setup banner appears above the quick-create cards with the next missing step:

- **Connect a model provider** when the organization has no provider.
- **Attach a model** when providers exist but none has an attached model.
- **Add your first agent** when no agent exists yet.

**Continue setup** navigates to the corresponding onboarding step. The quick-create cards are:

| Card | Action |
| --- | --- |
| New thread | Opens the **New chat** dialog: pick one person for a private direct message, several people or agents for a group, or one agent to reopen your latest chat with it. |
| New issue | Picks a board, offers board creation from a template when no board exists, and opens the new-issue drawer in the board's entry status. |
| Open browser | Opens a preview tab for the organization. |
| New automation | Opens the automation creation flow. |
| Ask the assistant | Opens the assistant chat panel. |
| Take the tour | Starts the guided product tour. |

### First run

A fresh installation starts with account setup or sign-in, then the onboarding wizard. The first-run gate offers **Create organization** on this machine or **Join with invite** as a worker host:

1. **Create organization** — enter **Organization name** and an optional **Working folder** (an existing absolute folder on this host; leave empty to create a workspace folder inside the app data directory).
2. **Provider** — pick a driver, enter a provider name, API key if needed, and connect. **Connect and discover** creates the provider and moves to model attachment.
3. **Models** — discovery lists models the provider serves. Attach at least one model; the first attached chat model becomes the organization default when no default exists. **Discover** retries discovery, a manual **Model name** field attaches a model when discovery is empty or a local runtime is offline, and **Skip for now** moves on.
4. **Agents** — **Genie** is created by default and always selected; choose additional presets or create the selected agents. **Skip for now** also enters the desk.

For joining an existing relay, the **Join with invite** panel asks for the relay URL, organization ID, invite code, and an optional machine name. See [Quick start](/start/quickstart/), [Accounts and sessions](/security/accounts/), and [Relay and connect](/fleet/relay/) for the installation-level flows.

## Project workspace

Every tab lives in the same shell, whether it belongs to the organization or to a project. A project route is scoped as `/o/:orgId/:projectId/...`; organization-level routes omit the project segment. Tabs can be dragged to reorder, dragged into another split group, and arranged with the group menu:

- **New page** opens the desk home surface as a tab; opening a thread, board, or browser from that page replaces the page tab with the opened item.
- **Split Left**, **Split Right**, **Split Up**, **Split Down** split the current group and move or duplicate the target tab into the new group.
- **Close Tab**, **Close Group**, and **Close All** close the corresponding scope. Closing the last tab returns to the desk home.

Splits are resizable and stay in the same workspace state as tab order. A tab bar shows the tab icon, activity dot for running threads or active workflow runs, dirty dot for unsaved editor files, the tab title, and a close button. See [Navigation and layout](/desk/navigation/) for the full tab and mobile behavior.

The inspector is controlled from the top bar or the active tab's bar. It shows different content depending on the active tab:

- Thread and subagent tabs — the agent inspector with its **Inspector** (plan, model, skills, MCP, scorecards, project), **Files**, **Memory** (including triage), **Requests**, **Graph trace**, and **Thread settings** tabs.
- File tabs — the file inspector.
- Dashboard and eval tabs — their dedicated inspectors.
- Preview tabs — the preview inspector.
- Workflow tabs — the workflow inspector.

## Settings

Settings are reachable from several places:

- The rail footer's gear button opens a quick-settings menu with common categories and **All settings…**.
- The rail footer's account avatar opens Settings → Account directly.
- `Mod+,` opens settings from anywhere in the organization workspace.
- Direct URLs use `/o/:orgId/settings/:category`.

The settings page has its own sidebar on desktop, a drawer on mobile, a breadcrumb in the header, and a **Back to desk** link. The full map of groups and panes is in [Settings overview](/desk/settings/).

## Real-time updates

The desk subscribes to Server-Sent Events from `/api/events/watch` for every organization known to the client, and keeps a per-run event stream open for active runs. The watch streams deliver framed events (`desk`, `thread-events`, `thread-log-changed`, `thread-error`, `approval`, notifications, source changes, terminal events, fleet and host changes, and others). When a stream opens after a reconnect, the client resynchronizes thread events and invalidates desk state so missed frames are repaired rather than silently dropped.

Practical effects you will see:

- User messages appear optimistically, then reconcile with the stored `threadSeq` and server events.
- Streamed text and reasoning deltas update the open run without waiting for the final journal flush.
- Run completion, failure, and parking emit toasts, update unread state, and refresh the open thread.
- Approval requests open the approval sound and toast, refresh the Inbox, and update permission rules when decided.
- Inbox and thread lists update from pushed notifications and events; the app badge follows the unread Inbox count and refreshes when the window regains focus.
- Tool output, compaction progress, subagent events, and workflow activity all arrive through the same live event path.

The server-side API for these streams is documented in [Realtime channels](/api/realtime/).

## Appearance and themes

The organization shell uses the **AppBackground** surface (the chosen appearance background) behind the desk home, thread tabs, and other empty surfaces. The theme selection controls the whole app on the current machine: dark, light, or system. The default is dark. `D` toggles between dark and light but does not run in editable inputs; the toggle resolves the system theme first when the current choice is system. The selected accent drives live/focus/chart colors, and the scale setting changes overall UI text size. All appearance choices are stored in browser local storage under `harnesys.appearance` and shared across organizations on that device.

See [Appearance and accessibility](/desk/appearance/) for every theme, layout, background, accent, and scale option.
