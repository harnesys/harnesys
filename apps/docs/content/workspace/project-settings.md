---
title: "Project settings"
order: 11
description: "The Source settings dialog for a project source: General, Git, and Knowledge tabs, including worktrees, LSP overrides, and the knowledge index."
---

## Opening source settings

In the workspace file tree, open the source root menu (the menu on the project root) and choose **Settings…**. The dialog is titled **Source settings** (with the source name prefix, `<name> · Source settings`) and shows the node line `<name> · <path>`. Its navigation has two groups:

- **Source → General** — name, folder, visibility, lifecycle, worktrees, and LSP overrides.
- **Data → Git** and **Data → Knowledge** — shown only when the source's capabilities include `git` or `knowledge`. If a tab is opened for a source without the capability (or without `lsp`, `agentRuns`, etc.), the pane says `This source does not support Git.` or `This source does not support knowledge indexing.`

If the source record is not available on this surface (for example it lives on another machine), the dialog shows **Source is not available on this surface** with a note that it may live on another machine in the organization. The footer has a single **Close** button. Other product settings (models/providers, plugins, MCP, mode presets, skills) are not tabs in this dialog; they live in organization Settings and are linked below.

## General

The **General** tab contains several sections, each saving independently.

**Source.** Name is editable and saved with **Save**/**Discard**; renaming changes only the display label, not the folder path, and an empty name is invalid. Folder path is read-only and stores the filesystem identity for agents and files. The folder button opens **Relocate source** ("Move the source and its worktrees, or adopt a folder moved outside the app."). If the path is missing, the field shows `Folder not found: <path>` and sources backed by Git or an add-on show a **Retry** button that re-prepares or refreshes the source. **Default source** is a switch; every organization has exactly one default source used by runs and issues that do not name a source, so the switch is disabled on the current default and enabled elsewhere. **Distribution** and **Host** are read-only and display values such as `On this computer`, `Over SSH`, or `Cloud mirror`, and `This machine`, the node name, or `Unavailable`. **Visibility** switches between **Entire org** and **This host only**; host-only hides the source from other machines in the organization. A non-default source has a **Detach** button here as well as in the Danger section.

**Availability by node.** This table lists each node's materialization of the source: path, host, state, primary worktree (`branch · path`), confirmation time, detail, an **Allowed** toggle, and actions (**Prepare**/**Refresh**/**Relocate** depending on state). The origin host is always allowed. For Git-backed sources, other hosts can clone the source only after a remote exists (`Add a git remote to allow other hosts`); allowed-host changes are saved immediately. Add-on mirror sources follow the add-on and show **Refresh** instead of allow-list toggles; conflicts keep both versions. When the source is attached over SSH to a host that is not a fleet node, a notice lists missing capabilities (`Git`, `LSP`, `knowledge indexing`, `agent runs`) and says to make the host a fleet node to enable them.

**Standalone worktrees.** Shown when the source has Git and the `git` capability. **Branch** selects an existing branch (or tick **Create new branch from selected** and enter a new branch name); **Preview path** shows the target path before creation, and creating a worktree reports conflicts when the branch is already checked out elsewhere, with an **Open** button for the existing worktree. Created worktrees can be bound to the current chat or deleted when clean. Repository-level actions like branches, commits, and remotes are covered in [Git and version control](/workspace/source-control/).

**LSP override.** Shown when the source supports LSP. A JSON textarea holds the per-source `lsp_json` override (stored in the organization database, not in a sidecar file); **Save** validates the document with the LSP server parser and rejects invalid server or runtime entries, while **Discard** restores the saved text. A top-level `{ "servers": … }` shape or a bare server map is accepted. Entries override organization `lsp.json` entries with the same server id and add servers for this source's editor and HTTP LSP queries; runtime limits stay organization-wide. For server configuration and organization-wide LSP settings, see [Languages and LSP](/workspace/languages/).

**Danger.** The default source cannot be detached (`The default source cannot be detached. Choose another default source first.`). For other sources, **Detach** removes registry rows, index entries, and terminals; files remain on disk unless you opt in during the detach dialog.

## Git

The **Git** tab is read-only diagnostics; branch actions live in the source root menu in the sidebar rather than here.

- If the folder is not a Git worktree, the pane says so and either reports the server's Git version or `Git not found on server.`, and points to **Initialize repository** in the source menu or attaching a Git URL for multi-host agents.
- For a Git repository it shows the current branch label (including `<branch> (no commits)` and `detached at <sha>`), a `clean` badge or `dirty · <count>` badge, sync values (**Ahead**, **Behind**, **Remote**, **Git** version), author configuration (`user.name`, `user.email`), and branch counts (`<n> local, <n> recent`).
- **File decorations** selects how the file tree colors Git states: **Auto (large repo off)**, **On**, or **Off**. The preference is stored per browser in `localStorage` under `git-decorations`. Auto disables per-file colors when `git status` takes more than 800 ms on a large repository; folders still load lazily when expanded.

Staging, diffs, commits, branch operations, and commit-message models are described in [Git and version control](/workspace/source-control/). Commit-message model configuration is in [VCS settings](/workspace/source-control/) and [Models settings](/models/settings/).

## Knowledge

The **Knowledge** tab renders the knowledge index for this source. It combines settings, index status, a file inventory, and a semantic search box:

- **Entire source** indexes every text file under the source root. Turning it off switches to explicit roots with **Add root** (relative path such as `docs`, enabled toggle) and a remove button per root.
- **Watch** reindexes when watched files change.
- **Backend** is **FTS** (full-text) or **Vector**. Vector requires an **Embed model**; choosing vector without one marks the field red with `Pick an embed model before saving the vector backend.` and disables **Save**. **Reset** discards unsaved edits.
- Indexing respects `.gitignore` and `.harnesysignore`; if either file is missing, the field can create an empty one (`create-gitignore` / `create-harnesysignore`).
- **Status** shows the current state (`idle`, `running`, `error`), progress (`processed/total`, chunk count, phase, current URI, elapsed time), and **Reindex all** or **Cancel**. Completion emits a toast such as `Indexing finished — <indexed> indexed · <skipped> skipped · <error> error · <pending> pending`. Vector indexing notes that Ollama loads the model on first batch (~20 s cold start, `keep_alive=10m`), warns when the embedding model changed since indexing (stale vectors require **Reindex all**), and shows the last error if the run failed.
- **Files** filters by **Indexed**, **Skipped**, **Error**, and **Pending**, showing each URI with its chunk count and skip/error reason.
- **Semantic search** runs a debounced query against this source's index and lists matching chunks.

Settings saved here are stored per organization and source. For how indexing works and how agents query it, see [Knowledge indexing](/knowledge/indexing/), [Project knowledge](/knowledge/project/), [Knowledge roots](/knowledge/roots/), [Knowledge sources](/knowledge/sources/), and [Knowledge search](/knowledge/search/). Organization-wide memory behavior is in [Memory](/knowledge/memory/) and [Organization memory](/knowledge/org-memory/).

## Related settings elsewhere

Several panes in the codebase are named for projects but are surfaced in organization Settings or agent screens, not in the Source settings dialog:

- **Providers** (LLM/embedding endpoints, default model for new agents, export/import) — [Providers](/models/providers/) and [Model settings](/models/settings/).
- **Plugins** (`Installed`, `Discover`, `Marketplaces`) — [Plugins](/integrations/plugins/).
- **MCP** and **Skills** (organization `mcp.json`, organization skills, source skills, policies) — [MCP servers](/integrations/mcp/) and [Project skills and MCP](/workspace/project-extensions/).
- **Mode presets** (instructions, skills, tools, permissions shared across agents) — [Mode presets](/agents/presets/) and [Agent modes](/agents/modes/).
- **LSP** (language servers, linters, runtime limits) — [Languages and LSP](/workspace/languages/).
- **Editor** preferences (font, tabs, wrapping, minimap, whitespace) — [Code editor](/workspace/editor/).

For creating, attaching, relocating, and deleting sources in general, see [Projects and sources](/workspace/projects/).
