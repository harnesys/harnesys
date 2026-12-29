---
title: "Projects and sources"
order: 1
description: "How sources work in the workspace: attaching folders, remote Git repositories, SSH folders, and add-on repositories; default and visibility rules; detaching, relocating, and deleting."
---

## Project vs source

In Harnesys, a **project** is a **source**. There is no separate project entity in the server registry: the web client still uses project-shaped names (`projectQuery`, `projectId`, `BridgedProject`), but `listProjects()` maps `listSources()` one-to-one, renaming a project calls `PATCH /orgs/:orgId/sources/:sourceId`, and deleting a project calls `DELETE /orgs/:orgId/sources/:sourceId`. The sidebar section is labelled **Sources**, and source settings is titled **Source settings**.

A source record contains:

| Field | Meaning |
| --- | --- |
| `name` | Display name. Renaming changes the label only; the folder path does not move. |
| `distribution` | Where files live: `host-bound` (folder or cloned Git repository on a host), `ssh` (folder over an SSH connection), or `addon-cloud` (mirror of an add-on source such as a cloud drive or add-on Git repository). |
| `uiVisibility` | `org` (default) or `host`. |
| `isDefault` | Marks the organization's default source. |
| `vcs` | Git metadata when the source is a Git repository (`engine: git`, remote URL, optional credential reference, default branch). |
| `availability.hostIds` | Fleet nodes explicitly allowed to clone the source (in addition to the origin host). |
| `path`, `pathKind` | Current folder path on the queried surface and whether it is `local` or `remote`. |
| `capabilities` | `files`, `watch`, `git`, `lsp`, `knowledge`, `agentRuns`, `terminal` flags computed from the distribution and VCS. |

Every organization has a default source. If none exists, listing sources runs workspace provisioning and creates a managed, host-bound **Workspace** source on the current machine, marked `isDefault` and `uiVisibility: org`. `POST /api/orgs/:orgId/workspace/ensure` performs the same check explicitly.

## Creating a project

Open the **Sources** actions menu and choose **Add source** (or **Add source** on the empty state). The dialog shows tabs depending on the selected host and enabled add-ons:

| Tab | When it appears | What it does |
| --- | --- | --- |
| **Folder** | Always | Registers an existing folder on the host. With this machine or a fleet node selected, the folder is attached in place (`host-bound`). With an SSH host selected, the source is created over SFTP (`ssh`). |
| **Remote Git** | Host is not an SSH connection | Clones a repository URL (or account-bound repository) to a host and records Git metadata. |
| **Add-on cloud** | Enabled add-ons expose non-Git source kinds | Mounts a folder from an add-on provider (for example a cloud drive). Runs on this machine only. |
| **Add-on Git** | Enabled add-ons expose Git source kinds | Registers an add-on-hosted Git repository. Host choices exclude SSH connections. |

Fields shared by the dialog:

- **Name** — optional; defaults to the folder basename, repository name derived from the URL, or the selected add-on folder name. The Git fallback when no name can be derived is `Git`.
- **Host** — **This machine**, fleet nodes, or configured SSH hosts (listed as `<name> (SSH)` or `<name> (fleet node)`). For Folder, the host owns the files; `Folder path` must already exist on it. For Git tabs, the host is restricted to this machine and fleet nodes.
- **Folder path / Destination folder** — for Folder this is required and must be an absolute path (`Folder path required`; over SSH `Use an absolute path on the SSH host`). For clone/add-on sources it is optional and defaults to the managed sources folder on that host; a suggested path is shown once a name is present. Any non-empty destination must start with `/` (`Destination must be an absolute path`).
- **Visibility** — **Entire org** (default) or **This host only** ("Host-only hides this source from other machines in the org").
- **Add to content guard allow list** — on by default. After a source is added, its path is sent to the content guard trust list; if that call fails, a toast says `Source added, but content guard trust failed` and suggests adding the path on the Content guard page.

For **Folder** sources, the dialog notes that the selected folder itself becomes the source and its absolute path stays where it is. Use the browse button to open the folder browser, navigate directories on the host (over SFTP for SSH), type a path, or create a folder from the browser. For **Remote Git**, fill **Repository URL** (placeholder `https://github.com/org/repo.git`; the form expects a public HTTPS URL and says no token goes in config), optional **Branch** (empty uses the remote default branch), and optional **Credential reference** for private repositories. Add-on tabs let you pick an add-on source kind, an account when the kind supports several, and a folder or repository; source kinds that require a connection display `Bind an account first` when nothing is bound.

Submit with **Add source** (`Adding...` while pending). On success the client invalidates the source list, closes the dialog, and shows `Source added`. The server validates the target path before writing rows:

- Paths must be absolute for the host: a `/...` path on macOS and Linux, and on Windows also a drive path (`C:\...` or `C:/...`) or a UNC path. The add-source form still rejects a destination that does not start with `/` (`Destination must be an absolute path`). The server rejects relative paths, drive-relative paths (`C:folder`), `..` segments, NUL bytes, and an empty basename (`source path must be absolute`, `path must be absolute`, `source path contains a parent segment`, `source path contains a NUL byte`, `source path has an empty basename`) and requires an existing parent directory (`Parent folder does not exist`). Trailing separators are stripped. `\` and `/` are the same path after identity normalization, and the comparison is case-insensitive, so `C:\Repo` and `c:/repo` are one root.
- The target must not itself be a symbolic link (`source path is a symbolic link`). Resolving a missing path through a symlink loop fails with `source path contains a symbolic link loop`. An existing folder is reused only when empty for clone targets; an existing non-directory file is rejected as taken.
- A path cannot be used by another source or worktree of the organization, or claimed by another organization (`Path is already used by another source`, `Path overlaps another source or worktree`).
- Protected locations (the user's home directory, app home, organization data/sources directories, run directory) are rejected.
- Attaching a local folder that is itself a Git repository rejects linked worktrees (`.git` file), bare repositories, detached HEAD, and unborn branches. For remote Git, an offline target fleet node fails with `Host offline (<hostId>)`.
- Folder and Git attach default `uiVisibility` to `org` and allow choosing `host`; SSH attach rejects `host` visibility with `SSH sources are visible to the organization. Host visibility requires a fleet node.`, and add-on attach rejects `host` with `Add-on sources are visible to the organization. Host visibility requires a host-bound source.`. The add-source dialog locks visibility to **Entire org** for SSH and add-on tabs, and the General pane disables host-only visibility for SSH and add-on sources.

If attaching fails, the dialog stays open with `Source failed: <message>`, the attempted path, **Retry**, and **Detach**. **Detach** becomes enabled once the failed source appears in the source list, then opens the normal detach dialog.

## Attaching and detaching sources

Existing sources are configured from **Settings…** in the source root context menu. The **Source → General** pane shows:

- **Name** with save/discard; an empty or whitespace-only name is invalid (`Name is required` / invalid state) and the server trims names.
- **Folder path** read-only with a browse button labeled **Relocate source to another folder**. If the folder is missing (`SOURCE_PATH_MISSING`), a `Folder not found: <path>` error appears and Git/add-on sources offer **Retry** to start materialization again.
- **Default source** switch (`Make this the default`). Runs and issues that do not specify a source use the default. Once default, the switch is disabled.
- **Distribution** and **Host** read-only labels (`On this computer`, `Over SSH`, or `Cloud mirror`; host resolves to `This machine`, the fleet node name, or the SSH host name).
- **Visibility** select; changes are saved immediately with a `Visibility updated` toast.
- **Detach** button, hidden for the default source.

Below it, **Availability by node** lists each known node for the source with path, host/role, materialization state (`absent`, `materializing`, `ready`, `failed`, possibly marked `stale`), primary worktree, last confirmation time, detail, **Allowed** switch, and actions.

- The origin host is always allowed and its switch is locked.
- Other hosts can be allowed in the **Allowed** column only when the source is Git with a remote or is an add-on cloud mirror (the UI hint: `The origin host is always allowed. Other hosts can clone only when a git remote is set — toggle them in the Allowed column.`). Changes call `PATCH /orgs/:orgId/sources/:sourceId/availability` with the full host id list.
- **Prepare** appears for online nodes whose state is `absent` or `failed` when the source supports Git and is either mirrored or has a remote. The dialog asks for a **Destination folder** on that host and starts (`Materialization started`) either Git prepare or add-on cloud prepare.
- **Relocate** appears per row when the source has a path. See below.
- Mirrored add-on sources show `Mirrored copies follow the add-on that serves the source. Refresh pulls provider changes; conflicts keep both versions.` Refresh calls the add-on source refresh and reports `Synced with conflicts` with the number of conflict copies saved next to originals.

### Detaching a source

**Detach** is available from the General pane, the **Danger** section (`Detach source`), and failed-attach panels. The dialog asks `Detach <name> from this organization?` and shows a hint that depends on the source type:

- Add-on cloud: only the local mirror can be deleted; the remote cloud folder stays untouched.
- SSH or remote path: the remote folder is never deleted; registry rows, index entries, and terminals are removed.
- Local: registry rows, index entries, and terminals are removed; files stay on disk unless opted in.

The dialog lists the source path and any non-primary worktrees. For non-remote sources it offers **Also delete files from disk** (irreversible; removes the source root and every stored worktree path listed), followed by `Type <basename> to confirm deleting files` when files exist. Confirm becomes possible only after the typed name matches the basename; the UI also notes that paths outside the app data directory require this confirmation. On the server, deletion sends `confirmedPaths` and requires an exact match with the sorted paths when any path is outside the organization data directory (`SOURCE_DELETE_CONFIRMATION_MISMATCH`); protected paths are rejected, and remote hosts must be online for remote deletion.

The default source cannot be detached (`The default source cannot be detached. Choose another default source first.`). Detaching also fails while a materialization is in progress, a worktree has an active run, an active issue execution exists, or a concurrent source operation (attach, materialize, worktree creation/switch/removal, relocation, provisioning) holds the source path lock. On success the server stops terminals whose working directory is under the source paths, releases containers and write leases, stops source watching, cancels indexing, deletes knowledge entries and backup selection for the source, removes worktrees/materializations/source rows, and emits a registry event. If **Also delete files from disk** is off on the local host, partial transfer directories are removed but source files remain. SSH detach only stops source watching and removes rows. Add-on sources are detached through the add-on source endpoint (its dialog toast reads `Add-on source detached`); other detaches toast `Source detached`. The client then closes source settings and navigation leaving the removed source.

## Relocating sources

Relocation changes the folder path while preserving source identity, knowledge index, issue bindings, and worktree rows. Open it from the folder browse button in Source settings or from **Relocate** on an availability row.

- **Mode** — `Move source and worktrees` (default for non-SSH sources) or `Adopt an already-moved folder`. SSH sources show an **Adopt only** banner: `SSH sources can only adopt an already-moved folder on the remote host.`
- **Host** — relocation targets the current server host. Requests for another fleet node return `SOURCE_MUTATION_UNSUPPORTED` (`remote relocation needs the SOURCE_RELOCATE worker command`); the dialog offers only **This machine** for non-SSH sources and disables submit with `Relocation only runs on the server host where this source is materialized...` when the source is materialized on another host. SSH sources need a fleet node linked to that SSH host; otherwise the dialog shows `This SSH source is not linked to a fleet node. Relocation needs a fleet node on that host.` and disables submit.
- **Destination** — labelled **New folder path** in move mode and **Moved folder path** in adopt mode. It must be absolute and non-empty. In adopt mode the folder must already exist (`directory does not exist`). In move mode the destination must not exist yet or must be an empty directory, and its parent folder must exist; the move-mode helper text says so. In move mode the target must not overlap the current source path (`target overlaps the current source path`), and destination validation rejects non-empty existing targets; an existing empty destination directory is removed before moving. A cross-device move copies to `<dest>.harnesys-partial-<operationId>` then renames. On failure, moves are rolled back and Git worktrees are repaired back at the old path.
- **Adopt validation** — Git adopt requires a Git checkout whose normalized remote URL matches the source remote and whose checked-out branch matches the primary worktree (`target is not a git checkout`, `remote URL does not match`, `checked-out branch does not match`). Non-Git adopt recomputes the folder fingerprint: when the source has a stored fingerprint it must match; when it has none, the folder must contain `.harnesys-mirror` or the request must pass `confirmAdopt` (`folder adopt requires explicit confirmation`). In adopt mode for non-Git sources the dialog shows **Confirm adopting this folder** and sends `confirmAdopt: true` only after it is checked.
- **Quiescence** — relocation is refused while a worktree has an active run/execution or a terminal session is open under the source or worktree paths; source watching is stopped and running indexing is cancelled. Worktree rows are updated to new paths; missing adopted worktrees are marked failed with `RELOCATE_MISSING_WORKTREE`; if worktree repair fails, rows fail with `RELOCATE_WORKTREE_REPAIR_FAILED`. Legacy layout sources without a `pathKey` are rejected (`LEGACY_LAYOUT_UNSUPPORTED`).
- **SSH relocate** — only adopt is accepted; move fails with `SSH_RELOCATE_MOVE_UNSUPPORTED`. The server rewrites `remotePath` to the new absolute POSIX path without `..` segments.

Success toasts `Source relocated`.

## Visibility and access

`uiVisibility` is stored per source:

- `org` — listed for every surface.
- `host` — listed only when the request carries `X-Surface-Host-Id` equal to the source's `host-bound` distribution host id. The browser sends the current node id automatically. Host-only therefore applies only to host-bound sources; SSH and add-on sources reject it on attach and visibility changes, and a host-only source with no matching bound host is hidden.

The same visibility filter is applied to source lists, content search, replace, and semantic search. Sources hidden from a machine are omitted from those endpoints for that surface. Separately, the sidebar can hide sources locally per browser without changing server visibility: the Sources actions menu has per-source switches and **Show all sources**; hidden sources stay connected and simply disappear from the tree. Organization permissions and membership govern who can read or write; see [Security overview](/security/) and [Members](/security/members/).

## Deleting projects

There is no separate "delete project" command in the UI: removing a project means **detaching** its source as described above.

- The default source cannot be deleted until another source is made default in Source settings.
- Files are kept on disk by default; choose **Also delete files from disk** and type the folder basename to remove the source root and worktrees.
- Remote and SSH folders are never deleted; add-on cloud detach only removes the local mirror.
- Detaching removes registry rows, knowledge index entries, backup selection, and terminals under the source. Detaching from the **Danger** section also closes all tabs for that source and navigates to the remaining active tab or the desk route.
- If you need to remove a single file or folder inside a source, use the file tree **Delete** action or `Mod+Backspace`; that is a file operation, documented in [Files and folders](/workspace/files/).
