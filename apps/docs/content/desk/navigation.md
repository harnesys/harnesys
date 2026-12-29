---
title: "Navigation and layout"
order: 1
description: "How the section rail, docked sidebar, workspace tabs, headers, and mobile layout work."
---

## Section rail

The rail is the narrow vertical strip at the left edge of the shell. It is not a list of projects; it holds the workspace sections in the order stored in the sidebar accordion state (`harnesys.sidebar-accordion`). The default order is Inbox, Threads, Issues, Feeds, Sources, Dashboards, Experiments, Workflows, Automations, Git, Terminal.

Each rail button has a tooltip with the section name and, when present, a status line such as "working now" or a count of waiting items. A live dot marks sections with activity; a badge shows the attention count or failure count. The active section uses its tint color. The rail remembers the last selected section in `harnesys.sidebar-rail-section`; if that section is hidden, it falls back to Threads, then to the first visible section.

Rail buttons can be dragged to reorder when more than one section is visible. The sections visibility menu in the rail (the sections visibility icon just above the rail footer) toggles each section on or off; hidden sections still keep their state, and the menu shows an attention badge if a hidden section needs attention, and each hidden section with activity shows its indicator in the menu list. The rail footer contains, from top to bottom:

- The assistant toggle (opens the floating assistant chat).
- The product tour trigger.
- Sections visibility.
- The quick settings menu (gear), with a curated set of categories and **All settings…**.
- Keyboard shortcuts.
- The account avatar, which opens Settings → Account.

In **Compact** sidebar layout the rail shows icons only. In **Labeled** layout the section names appear under the icons. Both layouts keep the docked section panel beside the rail.

## Sidebar

Selecting a rail button opens the section panel to the right of the rail and docks it as a resizable column (default width 240 px, range 192–512 px). Clicking the active rail button does not toggle the panel closed; collapsing is done from the shell toggle or `Mod+B`. The panel can be resized with the drag handle between the panel and the main island.

Each panel has a header with the section title, optional status badges, and a menu button with section-specific actions. Sections with a search field also show a search icon button in the header, and sections with a primary create action (new chat, board, feed, dashboard, experiment, workflow, automation, or source) show a plus button; both duplicate the matching menu item. The default panel contents are:

| Section | Panel |
| --- | --- |
| Inbox | Grouped Inbox entries with search, filters, unread/history/archived views, and mark/archive/delete actions. See [Inbox](/desk/inbox/). |
| Threads | All non-hidden threads grouped by kind (Agents, Groups, People, Issues, Experiments, Runs, Workflows) with view, unit, section, and sort controls. |
| Issues | Board list filtered by the section search. |
| Feeds | Feed list filtered by the section search. |
| Sources | Project file trees and Git decorations. Folder and project context menus open files, diffs, history, find-in-files, and semantic search. |
| Dashboards | Dashboard list. |
| Experiments | Eval benches and eval threads. |
| Workflows | Workflow library and run rows. |
| Automations | Automation list with filters. |
| Git | Source-control panel for the active project. |
| Terminal | Terminal sessions for the organization. |

Searching in a panel is local to that panel: the Threads search filters thread titles and agent/issue/eval grouping text, Inbox search matches Inbox item titles, body text, and fields, and other panels match their own row labels. Queries are persisted per section in `harnesys.sidebar-section-search`. Use **Find in files** or **Semantic search** from the Sources menu for file content and indexed knowledge searches.

## Tabs

Open items become tabs in the top tab bar. Each tab is keyed by its kind and entity:

| Kind | Opened by | Tab label |
| --- | --- | --- |
| `thread` | Threads sidebar, search, inbox item, link | Thread title, or "Thread". |
| `spawn` | Clicking "open" on a subagent line | "Subagent · <agent>" or the parent agent name. |
| `file` | File tree, find hit, file tool artifact | File base name, plus `· <branch>` for worktree files. |
| `diff` | Source control or Git change | File base name. |
| `terminal` | Terminal section, tool result | Session title or "Terminal". |
| `board` | Issues section, inbox issue subject | Board name. |
| `dashboard` | Dashboards section | Dashboard name. |
| `feed` | Feeds section, inbox feed subject | Feed name. |
| `automation` | Automations section | Automation label. |
| `eval` | Experiments section | Eval title. |
| `workflows` | Workflow section | "Workflows". |
| `workflow` | Workflow library | Workflow name. |
| `preview` | **New page** → **Open browser**, preview links | Preview title, path, or `Preview :port`. |
| `git-history` | Git panel | "Git History". |

Tabs show an icon and may show an activity dot (running thread, completed/queued state, or active workflow run status `running` / `waiting` / `waiting_capacity` / `paused`). File tabs show a live dot when the editor buffer differs from the saved file.

Tab operations:

- Click a tab to activate it and navigate to its canonical route. Thread tabs also focus the thread so the sidebar highlights it.
- Drag a tab within the bar to reorder it; drop it on another group to move it there. The target tab shows an insertion ring.
- Use the tab close button, `Mod+W`, or the group menu to close tabs. Closing the active tab selects the next tab in the group; closing the last tab returns to the desk home.
- `Mod+Alt+]` and `Mod+Alt+[` cycle to the next and previous tab in the active group; the shortcuts are enabled when the workspace has more than one tab and repeat while held.
- Split a group from the group menu: **Split Left**, **Split Right**, **Split Up**, **Split Down**. Drag the split handle to change the ratio.
- The group menu also has **New page**, **Close Group**, and **Close All**. Double-clicking an empty area of the tab bar opens a new page in that group.

The workspace layout, tabs, groups, and split ratios are persisted per organization in the desk chrome storage. Preview tabs additionally persist their port/path or URL.

## Breadcrumbs and headers

The main workspace does not use a global breadcrumb trail; it uses page headers inside each tab and an explicit breadcrumb in Settings:

- **Settings** — the header breadcrumb shows the settings group, the active pane, and, for addon or app detail pages, the addon or provider name. The pane name links back to the settings root for that category. **Back to desk** returns to `/o/:orgId/`.
- **Thread tabs** — the thread header shows the thread icon or agent avatar, title, status badge (`Idle`, `Running`, `Queued`, `Waiting`, `Error`), optional `Automation`, `Eval`, `Read-only`, or `Archived` badges, and a subtitle with issue code, member count or agent name, thread kind, entry count, and last update. The menu holds Thread settings, Agent config, New prompt, Copy link, Refresh, archive/restore, mute, feedback-in-context, and delete actions.
- **Editor and source control** — file previews and diff pages show the file path relative to the project or worktree; the editor status bar shows language, LSP, and save state.
- **Workflows** — drill paths inside subflows and workflow runs use breadcrumbs with clickable ancestors.

On mobile, the page header collapses into the mobile chrome: a sidebar trigger, a tappable title that opens the pages sheet, and the inspector toggle.

## Mobile layout

Below the 768 px breakpoint the shell switches to a mobile layout:

- The desktop top bar is replaced by a compact header with a sidebar trigger on the left, a **tab switcher** in the middle, and a **Show inspector** action on the right.
- The tab switcher shows the active tab's icon, activity dot, and title, or "Desk" when nothing is open. Tapping it opens a bottom sheet titled **Tabs** listing the tabs in the active group with a **Close all** action and per-tab close buttons. Tapping the page title opens the **Pages** sheet for the active group.
- The rail and section panel live in a left `Sheet` drawer opened by the sidebar trigger. Selecting a section opens the drawer panel and closes the drawer after a row is chosen. The drawer header includes the organization switcher and a close button.
- The inspector opens as a full-width right drawer labeled **Inspector** with a close button; it is not docked beside the content.
- Splits remain in the workspace state, but the mobile top bar shows only the active group's tab switcher.
