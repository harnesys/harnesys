---
title: "Workspace overview"
order: 0
description: "The workspace shell that combines sources, file browsing and editing, terminals, previews, source control, tabs, and settings in one project view."
---

## Projects and sources

The workspace is organized around **sources**: folders, Git repositories, SSH directories, or add-on-backed repositories registered in the current organization. The sidebar section that lists them is labelled **Sources**, and the legacy name "project" still appears in some APIs and UI strings (for example `ProjectFileEntry` and `projectId`). Source files are browsed, edited, searched, and committed inside the workspace shell.

Each source has a distribution type, a host, a folder path, a visibility setting, and a capability set (`files`, `watch`, `git`, `lsp`, `knowledge`, `agentRuns`, `terminal`). Every organization also has one default source; if none exists, listing sources provisions a managed source named **Workspace** on the local machine. The Sources section shows only sources visible on the current machine: sources with **Entire org** visibility, plus host-only sources bound to this host. See [Projects and sources](/workspace/projects/) for adding, configuring, detaching, and relocating sources.

To add a source, open the **Sources** actions menu and choose **Add source**, or use the empty-state **Add source** button. The same menu contains **Semantic search**, **Find in files**, per-source visibility switches, **Show all sources**, and the **Files → Show hidden files** toggle. Right-clicking a source root opens its context menu (new file/folder, search, terminal, copy path, reveal, refresh, Settings).

## Layout

The shell has five regions:

| Region | Contents |
| --- | --- |
| Top bar | Organization header, sidebar toggle, tab strips for each editor group, group menu, **Show inspector / Hide inspector** |
| Navigation rail | Section icons in user-defined order: Inbox, Threads, Issues, Feeds, Sources, Dashboards, Experiments, Workflows, Automations, Git, Terminal; assistant button at the bottom |
| Sidebar panel | Content of the selected section, with a resizable width and section-specific actions |
| Main area | Active tab group, split groups, or the home screen when no tab is open |
| Inspector | Context panel on the right for the active tab (file details, agent details, preview inspector, dashboard or experiment inspector, workflow inspector) |

Sections can be reordered by dragging rail icons and shown or hidden from the **Sections visibility** menu. The selected rail section is remembered per browser; the default is **Threads**. When the sidebar is collapsed the panel hides, and on mobile the rail opens as a sheet with the section panel beside it.

Opening an item from the sidebar opens a tab. Tabs are persisted and grouped: each group has its own tab strip, and the group menu offers **New page**, **Split Left**, **Split Right**, **Split Up**, **Split Down**, **Close Tab**, **Close Group**, and **Close All**. **New page** opens the home surface as a tab and replaces that tab when you start a thread, board, or browser from it. Split panes resize by dragging the divider, and tabs can be dragged between groups or reordered. The available tab kinds include threads, files, diffs, terminal sessions, previews, boards, dashboards, feeds, automations, experiments, workflows, Git history, and spawned runs.

With no open tabs, the main area shows the home screen with creation cards (**New thread**, **New issue**, **Open browser**, **New automation**, **Ask the assistant**, **Take the tour**) and an optional setup banner pointing to the next onboarding step (connect a model provider, attach a model, add an agent).

Keyboard shortcuts cover opening shortcuts, settings, toggling the theme and sidebar, cycling and closing tabs, find/replace in files, staging/deleting/copying/pasting files, and saving. See [Keyboard shortcuts](/reference/shortcuts/).

## Files and editor

Expand a source root to load its tree. Git sources that have ready worktrees show an active-branch folder (`<branch> (active)`) and one folder per ready worktree; non-Git sources and sources without extra worktrees show the tree directly. Trees load directories lazily, remember expanded folders, and display Git status decorations per file and folder. Right-clicking a file or folder offers open, new file/folder, find/replace, semantic search, terminal, rename, duplicate, reveal, download, and delete where applicable. See [Files and folders](/workspace/files/) for selection, create/move/rename, paste, download, and search behaviour.

Clicking or opening a file creates or focuses a file tab. Text files open in Monaco with save/auto-save, language detection and overrides, LSP status, hover/definition/reference navigation, and editor settings from the Settings window. Markdown, SVG, and CSV/TSV files open in a rendered preview mode with a toggle to edit the source; HTML files and empty documents open in edit mode with a toggle to preview. Images, PDF, DOCX/XLSX, DXF, video, and audio files use dedicated viewers. Language support and LSP configuration are covered in [Languages and LSP](/workspace/languages/), editor options in [Editor](/workspace/editor/), and add-on file creators/viewers in [Add-ons](/integrations/addons/).

Content search has two tools: **Find in files / Replace in files** does text or regex search across visible sources, and **Semantic Search** queries indexed knowledge (source, folder, or all sources) through the knowledge index; see [Knowledge search](/knowledge/search/).

## Terminal and preview

Terminal sessions can be created from the sidebar **Terminal** section (source or SSH host shells) or from a source/folder context menu (**Terminal**). Each terminal opens in a tab with an xterm.js view, live WebSocket connection, and status bar; read-only access is used when the user lacks `terminal.open` but holds `terminal.open:ro`. The sidebar lists active and archived terminals with rename, stop, archive, and delete actions. Details are in [Terminal](/workspace/terminal/).

A preview tab opens from **Open browser** on the IDE home screen or a **New page** tab, or from preview links. Previews proxy a local dev-server port on the current host or load an external URL, with an address bar, viewport controls, page inspector, console log, and element insertion into a thread composer. Preview port validation, proxy behaviour, and inspector features are in [Previews](/workspace/previews/).

## Source control

Git actions live only in the sidebar **Git** section: change lists, commit composer, fetch/pull/push, history, and the branch and action menu opened from the branch selector above each checkout's commit field (update, commit, push, fetch, new branch/worktree, checkout tag/revision, history, hooks, stage/unstage all, refresh, add remote, and branch/remote/tag lists and actions). The Git section header **Git actions** menu lists **Initialize repository** for non-Git sources. Source, folder, file, and worktree context menus keep file and worktree management actions without Git operations. Diffs and commit history open as tabs. Commit message generation, diagnostics, and status colors are configured under Settings → VCS. Full workflows are documented in [Source control](/workspace/source-control/).

## Settings

There are two settings surfaces:

- **Source settings** — right-click a source root and choose **Settings…**. The dialog is titled `<source name> · Source settings` and contains **Source → General** (name, path, default source, distribution, host, visibility, detach), plus **Data → Git** and **Data → Knowledge** when the source supports them. See [Project settings](/workspace/project-settings/).
- **Workspace settings** — the gear menu at the bottom of the navigation rail, the `Mod+,` shortcut, or **All settings…**. Window-level categories under **Workspace** include Appearance, Chat, Editor, VCS, Notifications, Updates, and Install app; organization categories cover membership, structure, usage, limits, audit, content guard, skills, MCP, add-ons, plugins, LSP, toolchain, providers, hosts, and execution profiles. Appearance stores theme, background, sidebar layout, accent, folder color, text size, and modal blur locally per browser; folder color defaults to warm amber and accepts palette or arbitrary `#rrggbb` colors (muted toward neutral for consistent contrast).

Editor preferences (font, tab size, wrapping, minimap, whitespace, auto-save mode and delay, suggestions) are stored locally and documented in [Editor](/workspace/editor/). Attachment and content-guard behaviour follow the organization's guard configuration; see [Content guard](/security/guard/).
