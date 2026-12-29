---
title: "Git and version control"
order: 6
description: "Repository detection, sidebar changes and diffs, staging and commits, branches and worktrees, model-generated commit messages, credentials, diagnostics, and VCS settings."
---

# Git and version control

## Repository detection

Git targets sources with a stored `vcs` record (`engine: "git"`, `remoteUrl`, `credRef`, `defaultBranch`, optional `accountId` and `credentialKey`). The sidebar Git section and project `hasGit` flag derive from it. A source gains VCS data when a repository is attached (`POST /api/orgs/:orgId/sources/git` or the add-source dialog) or a probe finds `.git` in a materialized local source. `POST .../sources/:sourceId/refresh-vcs` re-probes and updates or clears `vcs`; the workspace refreshes through `POST .../git/refresh`. Source attachment and worktrees are covered in [Projects and sources](/workspace/projects/).

Git capability is local-host bound: only a source on this host with a ready, materialized primary worktree reports `capabilities.git`. Other-host and SSH sources report `git: false`. A non-origin host can materialize a Git source only when `remoteUrl` is set; the origin host is always allowed, and the availability host list controls others.

For a local non-repository source, **Git actions** shows **Initialize repository** and **Refresh**. Initialization runs only on the origin host, local server, with a ready layout-version-2 materialization: it runs `git init`, probes the branch, records `engine: git` with no remote, and creates or updates the primary worktree. Active repositories get commit, push, **Update**, **Fetch**, **Show History**, **Add**/**Unstage**, discard, **New Branch…**, **Refresh**, and branch lists.

## Status and diff

Each Git checkout appears in the sidebar **Git** section: the primary checkout plus a section per ready non-primary worktree, showing branch, dirty count, and ahead/behind, with org totals in the header. One checkout fills the section; several become collapsible groups with their own changes list, composer, and source menu. The empty state reads **No Git repositories** with a hint to initialize Git from the source menu. The panel header has the branch switcher, **Fetch**, **Pull**, **Push**, and history buttons; Pull and Push are disabled without a remote.

Status comes from `git status --porcelain=v1 -z --untracked-files=all` plus branch or detached `HEAD`, `noCommits`, dirty counts, ahead/behind, remote URL, local branches sorted by committer date (newest five as **Recent**), Git version, and `user.name`/`user.email`. The org loads a bulk summary and file-status snapshot once, then subscribes to `git-summary` and `git-file-status` watch events. File-watch events trigger coalesced full or per-path refresh; `.gitignore` changes force a full refresh.

The changes list shows non-ignored files sorted by path with letters: `U` untracked, `M` modified, `A` added, `D` deleted, `S` staged, `C` conflicted, `R` renamed. Ignored files appear only in the explorer tree. Worktree file trees use the same git decorations and file context actions, and their diffs and history stay scoped to that worktree. Checkboxes or **Select all** choose commit files; new untracked files start unchecked, existing checks persist. **Stage all** sends an empty path list (`git add -A`); **Stage** adds a path. **Unstage all** runs `git restore --staged -- .`; per-file unstage restores that path. **Discard** asks confirmation, warning when untracked files are deleted from disk; the server unstages indexed paths, restores tracked files from `HEAD`, and removes untracked paths with `git clean -fd`.

Clicking a changed file opens the diff page; Cmd/Ctrl/Shift-click selects multiple rows instead. The page shows path, status badge, **Stage** or **Unstage**, **Discard…**, **Open**, and **Split** / **Unified** toggles. The Monaco diff uses the same theme as the code editor, highlights changed lines and the overview ruler, and the working-tree side uses the project language server. A gutter revert on a hunk writes that region back to the working tree; typing in the diff is blocked. A fully staged file is staged again after a revert. Diffs compare against `HEAD`; untracked/added files render as all-added, binary files show **Binary file not shown**, empty files show **Empty file**, and large content is truncated (original around 500,000 characters; current read limit 1 MB).

## Staging and commits

The composer has a **Commit message** textarea (placeholder **No changes to commit** when empty and amend off). Cmd/Ctrl+Enter commits. Drafts persist locally per source; a successful commit or leaving amend resets them. Controls are **Amend HEAD**, a selected/total counter, **Commit · N**, and **Commit & Push** (disabled without a remote). Commit requires a non-empty message and checked files or, while amending, a changed message compared with `head-message`; the server rejects blank messages.

The browser sends checked paths. The server stages them (`git add -- <paths>`) and runs `git commit -m <message> -- <paths>`, handling already-staged deletions. Amend runs `git commit --amend -m <message>` after staging selected paths; a message-only amend leaves unrelated changes alone. An empty path list stages all changes except during amend. Nothing to commit returns `nothing to commit`. Failures surface toasts such as **Stage failed**, **Commit failed**, **Push failed**, **Pull failed**, and **Discard failed** with the server message.

Push runs `git push`, retrying `git push -u origin HEAD` when no upstream exists. **Pull** (`POST .../git/pull`, called **Update** in the menu) fetches `origin --prune` and merges `origin/<branch>` with `--ff-only`; diverged history fails rather than rebasing. **Fetch** runs `git fetch --prune`.

## Branches

The header branch button opens **Switch branch** with **Search branches**, **Recent** and **Local** lists, the current branch marked **Current**, and a typed-name **Checkout '<name>'** entry. If the name exists only on the remote, checkout creates a local tracking branch; otherwise the server switches to an existing local branch or creates a tracking branch when `origin/<name>` exists, failing with branch-not-found. A branch checked out elsewhere shows **Open in <path>** with **Open** and cannot be selected. Switching is blocked by tracked blocking changes (modified, staged, added, deleted, renamed, conflicted), an active run, a branch open elsewhere, or an issue reservation; a reservation requires **Release reservation for <title> and switch**. Files may change under running shells; terminal working directories do not move.

Row actions are **Checkout**, **Merge into current**, **New Branch from '<branch>'…**, and **Delete '<branch>'…** with **Confirm delete**; the current branch cannot be merged or deleted. Delete runs `git branch -D` and refuses branches checked out in any worktree. Merge runs `git merge <branch>` and reports conflicts. The source menu lists branches with search and the same actions; an unmatched typed name opens the switcher prefilled.

**New Branch…** asks for **Branch name**, a read-only **From** when started from a branch or commit, and **Checkout after create** (checked by default). Names must be non-empty, at most 255 characters, exclude whitespace and `~^:?*[\`, and contain neither `..` nor `//`; the server runs `git check-ref-format --branch` and rejects existing local names. Unchecked checkout creates only the `refs/heads/<name>` ref, optionally at `from`. Checked checkout calls the worktree switch endpoint with `branch` and `createFrom`: `from` when given, otherwise the current branch, or `HEAD` on a detached checkout, so creating and checking out a new branch from the current state works. Checking out from an explicit commit SHA or non-local branch is still blocked. The dialog also blocks unresolved worktrees, tracked changes, active runs, branches open elsewhere, and unreleased issue reservations.

Branch switching goes through worktrees (`POST .../worktrees/:worktreeId/switch`), updating the worktree row and optionally releasing an issue reservation. Worktree creation, deletion, and branches live in the source worktrees view; the worktree API also accepts `createBranch` and `from`. Each worktree root menu and Git section exposes the same Git actions and branch lists scoped to that worktree (plus Reveal in Finder, Copy branch, and Delete worktree), and its history and diff tabs are scoped to the same worktree.

## Git hooks

Every checkout in the sidebar **Git** section has its own **Git hooks…** item in the source actions menu and a hooks button in the panel header. The dialog is scoped to that source (showing its name and branch) so multiple Git sources can keep different hook setups; hooks live in the repository and `core.hooksPath` is stored in its local git config, so linked worktrees share them.

The **Run git hooks** switch disables every hook by setting local `core.hooksPath=/dev/null` (saving the previous custom path in local `harnesys.savedHooksPath`) and restores the previous location when turned back on. When enabled, **Hooks directory** shows the repository default `.git/hooks`; **Use shared folder** sets a repository-relative folder such as `.githooks` (stored in local `core.hooksPath`), **Use path** applies it, and **Use default** clears it. Paths must stay inside the repository; absolute paths, drive paths, `..`, `~`, and `/dev/null` are rejected.

The **Hooks** list shows files in the active hooks directory (ignoring `*.sample`), marks standard Git hook names, and gives each row an enable switch (executable bit), edit, and delete with confirmation. **New hook** picks a template (`pre-commit`, `commit-msg`, `prepare-commit-msg`, `pre-push`, `pre-rebase`, `post-checkout`, `post-merge`, or custom), validates the hook name (letters, digits, hyphens, underscores; starting with a letter or digit), and saves an executable shell script. Hooks run through real `git` on commit, push, and other operations; hooks written into a tracked folder such as `.githooks` appear as normal Git changes.

API: `GET/PUT .../git/hooks-config` (`mode`: `default`, `custom` with `path`, or `disabled`), `GET .../git/hooks`, and `GET/PUT/DELETE .../git/hooks/:name`, all taking `hostId` and `worktreeId`; mutations require `SourceWriteGuard`, and hook content is capped at 64 KiB.

## Commit messages with models

The composer sparkle button (**Generate commit message**) is enabled only with checked files and no generation running. The client streams SSE deltas into the message field. The server rejects empty selections and files with no non-ignored changes, collects up to 200 files with statuses, gathers the selected diff, reads the last three commit subjects as style examples, and loads VCS settings. The diff is capped at 20,000 characters after clamping lines to 256 characters. Noisy paths (lockfiles, `dist`, `build`, `out`, `coverage`, `node_modules`, `vendor`, `target`, `__snapshots__`, `*.min.*`, `*.map`, and common binary extensions) are omitted from the diff but stay in the file list; selected untracked text files are included as added diffs.

The prompt adds **Instructions**, recent commit messages as style examples, the file list, and the compressed diff. The model is `commitModelId`; when empty, the first chat model of the first enabled provider is used. A pinned model must exist and have kind `chat`, otherwise generation fails with **model … is not a chat model**, **commit message model not found, pick another in settings**, or **attach a chat model to generate commit messages**. Generation uses reasoning effort `none` and records ledger usage under purpose `source.commit_message`. Output is cleaned of code fences, surrounding quotes, leading labels, and leading/trailing `**`, then trimmed to 2,000 characters.

## Credentials and diagnostics

Private repositories can use a stored credential reference (`credRef`), resolved from the secrets store (or Vault key) during clone and refresh on the host. A source tied to an account (`accountId`) uses the credential helper flow: the local server stores an opaque `credentialKey` on `vcs`, configures `credential.<origin>.helper` on the clone for HTTPS remotes, and the helper requests a token from `/api/orgs/:orgId/sources/:sourceId/git-credential?key=…`. That endpoint has no session auth; it returns the account token only on an exact key match (otherwise 404) and supplies `username=x-access-token` with the token as password. UI copy asks for public HTTPS URLs with no token and points private repositories to a credential reference. Agents can attach Git sources through the `sources` pack's `attach_git` action and run git via shell tools under [Permissions](/tools/permissions/).

Project settings **Git** is read-only diagnostics ("Branch actions live in the source root menu in the sidebar"). For Git sources it shows the branch label (including `(no commits)` and `detached at <sha>`), `clean` or `dirty • N`, **Sync** (Ahead, Behind, Remote, Git version), **Author** (`user.name`, `user.email`), and branch counts. Non-Git sources show **This source is not a git worktree** plus the Git version or **Git not found on server**. **File decorations** offers **Auto (large repo off)**, **On**, **Off**, written to localStorage key `git-decorations` and read by the explorer: **On** always colors rows, **Off** disables file/folder status coloring (context menu Git status still works), and **Auto** disables per-file colors when the `git status` request takes more than 800 ms.

Git commands run locally with a 5-second timeout; missing Git and timeouts map to Git source errors, other failures return the underlying message. Source host status exposes materialization state, default worktree, last error, conflict paths, and refresh-required flags.

## VCS settings

Organization **VCS** settings (Settings → VCS) contain:

- **Commit message** — **Model** (empty is **Automatic (first chat model)**; lists chat models) and **Instructions** (max 4,000 characters; default asks for Conventional Commits with types `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`, imperative lowercase summary, optional short body, plain text). **Save** persists; **Discard** resets the draft.
- **Git on this machine** — reads and writes global Git config `user.name` and `user.email` on the workspace host, showing the Git version or **Git not found on this host**.
- **Git status colors** — pickers for working tree (Modified, Deleted, Untracked, Ignored) and index (Added, Staged, Renamed, Conflicted), with defaults (`#6997bb`, `#6c6c6c`, `#d1665a`, `#838505`, `#629755`, `#3a8484`, `#d5756c`) and **Reset to defaults**. Colors live in browser localStorage under `studio-git-status-colors` and apply to explorer file rows (including aggregated folder status), the changes list status letters, and history file status letters.
