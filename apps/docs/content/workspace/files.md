---
title: "Files and folders"
order: 2
description: "Browsing, searching, opening, creating, moving, renaming, downloading, and attaching files in workspace sources and worktrees."
---

## File tree

Open a source by expanding its row in the sidebar **Sources** section. The tree loads lazily: expanding a folder requests its children, and previously fetched folders are refreshed when the source changes. Directories are sorted before files, both alphabetically.

- For Git sources with ready non-primary worktrees, the expanded root first shows `<branch> (active)` and one folder per ready worktree, each with its own tree. Hide these extra branch folders with **Hide worktrees** in the source root context menu; **Show worktrees** brings them back.
- Git-enabled sources display per-file and aggregated folder status colors; staged paths and staged statuses are tracked separately. File decoration mode is configured in source settings under **Data → Git** (`Auto (large repo off)`, `On`, `Off`).
- Root rows show a Git sync label (`synced`, `↑N` ahead, or `no remote`), followed by the indexing indicator (spinner while indexing, database icon when indexing is enabled) as the rightmost marker.
- Empty or unavailable sources show `Preparing source...`, `Source is unavailable.`, or `Empty source.` instead of rows. The tree walks at most 20,000 entries; larger listings are returned as truncated.
- Expanding folders and the worktree visibility toggle persist in local storage. Files and folders show add-on-provided icons when a viewer declares them. Folder icon color is configured under Settings → Workspace → Appearance → **Folder color** (default warm amber; palette or custom color).

Selection and navigation:

- Click a row to select it. `Shift+click` selects a contiguous range from the anchor; `Cmd/Ctrl+click` toggles individual rows. Selecting a folder without modifier keys makes it the active directory for paste and other actions.
- Double-click a file to open it; double-click a folder to expand or collapse it. On mobile, tapping a file opens it and tapping a folder toggles it. `Enter` or `Space` on a focused directory toggles it and selects it.
- Dragging rows on a selected multi-file selection drags the whole selection. Dropping on a folder or the source root moves the selected roots; dropping onto the item itself or one of its descendants is rejected and shown as invalid.
- The Sources actions menu has **Files → Show hidden files** (toggles to **Hide hidden files**). The Sources section can be filtered with **Search** in its actions menu, which reveals a `Search sources` input that matches source names. Per-source visibility switches hide sources only in this browser.
- Right-clicking a file or folder opens its action menu: **Open** (files), **Check with Content guard** (files), **New file**, **New folder** (for a file, created in its containing folder), **Find in Files / Find in Folder**, **Replace in Files / Replace in Folder**, **Semantic Search / Semantic Search in Folder**, **Terminal**, Git actions when the file has a Git status (**Show Diff**, **Stage** / **Unstage**, **Discard changes…**), **Rename**, **Copy path** (copies the source-relative path), **Duplicate**, **Reveal in Finder**, **Download**, and **Delete**. Folder context menus show search and terminal entries without extra path arguments; worktree files show a reduced menu without Git actions.

## Finding files

### Find and replace in files

Open the text-search dialog from the Sources actions menu (**Find in files**), a source/folder context menu (**Find in Files**, **Find in Folder**, **Replace in Files**, **Replace in Folder**), or the shortcuts `Mod+Shift+F` (find) and `Mod+Shift+R` (replace). The shortcuts scope the search to the active file selection's source and selected directory, falling back to the focused source; the Sources actions menu starts with all sources. Folders selected in the tree act as the `dir` scope, shown as a removable folder chip.

The dialog title is **Find in Files** or **Replace in Files**, with a live summary such as `12 matches in 3 files` (a trailing `+` marks truncated results). Searching is debounced by 250 ms and starts only with a non-empty trimmed query. Results are grouped by file with line numbers and highlighted matches; the lower preview pane shows the selected file and match and can be resized.

| Control | Behavior |
| --- | --- |
| Query | Placeholder `Search text in files`. Cleared with the clear button. |
| **Aa** (Match case) | Off by default; enables case-sensitive matching. |
| **W** (Whole words) | Off by default; wraps the pattern with word boundaries. |
| **.\*** (Regular expression) | Off by default. Invalid patterns return a validation error from the server and are shown in place of results. |
| Scope | `All sources` (default) or one source by name. Changing the source clears the folder scope. |
| Folder scope chip | Set from a folder's context menu; cleared with its remove button. |
| File mask | Comma-separated globs such as `*.ts, *.tsx`, with a dropdown of common extensions (toggleable tokens). Masks match either the relative path or the basename. |

Entering a query searches across all visible sources in scope (respecting source visibility). Results exclude `.gitignore` matches and safety names (see [Ignored files](#ignored-files)), skip symbolic links, skip binary files (a NUL byte within the first 8 KB), skip files larger than 2,000,000 bytes, and cap the scan at 50,000 entries and 8 seconds. The default match limit is 500 (API limit up to 1,000); each line contributes at most 50 matches, and lines are clipped to 400 characters with ellipses around the match. Matching is line by line, so patterns cannot span lines. Limits on the request are 200 characters for the query and mask and 400 for the directory. A source that fails to search is reported as `<source names> unavailable` while other sources still return results.

Use arrow keys to move through hits, `Enter` to open the selected hit, or double-click a hit (the list title says `Double-click to open`). Opening a hit opens the file tab and reveals the match's line and column. In replace mode a **Replace with** field adds **Replace** (replaces the selected hit) and **Replace All**. **Replace All** first runs a dry-run preview and asks `Replace N matches in M files?` with **Replace** / **Cancel**; confirmed replacement updates matching files and refreshes caches, toasting `Replaced N matches` and `Updated M files`. Literal replacements escape `$`; regex replacements may use capture references. If results are truncated, replace-all falls back to replacing every match in the search scope rather than only the visible hits. Replacement requests accept queries up to 200 characters and replacements up to 1,000; replacement scans have a 20-second budget.

### Semantic search

**Semantic search** opens from the Sources actions menu, or as **Semantic Search** / **Semantic Search in Folder** from source and folder context menus. It searches the organization's knowledge index, not raw file text. The dialog has a query field (`Search indexed knowledge across sources`), an **All sources** / single-source scope selector, an optional folder scope chip, and results with title, URI, text snippet, and source name when searching all sources. Enter or double-click opens the hit's `uri` as a source file when present. Results are limited to 50 by default (API max 100), and per-source failures appear as `<name> unavailable`. Indexing must be configured and run for a source before its files appear; see [Knowledge indexing](/knowledge/indexing/) and [Knowledge search](/knowledge/search/).

## Opening and creating

Opening a file creates or focuses one tab per source/path (and worktree). Tabs stay mounted after first activation so editor state survives switching. The viewer depends on the file extension:

| Files | Viewer |
| --- | --- |
| Markdown (`md`, `mdx`, `markdown`), SVG, CSV/TSV, HTML (`html`, `htm`) | Text editor with preview mode. These open in view mode by default (rendered markdown, SVG, table, or HTML preview) and show **Edit source**; editing switches to Monaco with **Preview markdown / Preview SVG / Preview table / Preview HTML** buttons and **Download**. |
| Other text and unknown extensions | Monaco text editor. Binary content returned by the reader is rejected with `Binary file preview not supported` (415). |
| Images (`png`, `jpg`, `jpeg`, `gif`, `webp`) | Image viewer with zoom controls and original download. |
| Video (`mp4`, `webm`, `mov`, `m4v`), audio (`mp3`, `wav`, `ogg`, `m4a`, `flac`) | Native media player. |
| PDF | Embedded PDF viewer. |
| DOCX, XLSX/XLS | Document/spreadsheet preview. |
| DXF | Vector preview rendered from the DXF contents. |

The editor reads and writes through the content API. Read and write requests are limited to 2 MiB (`Content too large` beyond that). The editor tracks unsaved changes with a dirty indicator and saving with `Mod+S`; auto-save mode, delay, and other editor preferences live in Settings → Editor. The status bar shows path, dirty state, LSP status, language (with manual override), cursor position, size, line ending, UTF-8 encoding, and indentation. Read-only file refs (for example attachments) show a **Read-only** label. Fill in details of language features and LSP in [Editor](/workspace/editor/) and [Languages and LSP](/workspace/languages/).

Create files and folders from a source root, folder, or file context menu with **New file** or **New folder** (from a file, the new item is created in its containing folder), or from add-on viewer entries such as **New …** templates. An inline input row appears (`File name...` or `Folder name...`); `Enter` commits, `Escape` cancels, and blur commits. Empty trimmed names cancel. Creating a file opens it immediately; creating a folder expands the parent. Paths are relative to the chosen folder. Add-on template creation appends the template's extension if missing and writes the template content before opening. Creating a file sends an empty create-only write to the path; if a file or folder already exists at that path the request fails (`Destination already exists: <path>`) without modifying it. Folder creation uses recursive mkdir. Server path validation rejects absolute paths, `..` segments, NUL bytes, and symlink escapes outside the source root.

## Moving and renaming

- **Rename** — choose **Rename** in the context menu, edit the inline name (prefilled with the current name), and confirm. Names are trimmed; empty names and unchanged names are ignored. Names containing `/`, `\`, `:`, `*`, `?`, `"`, `<`, `>`, `|`, or NUL, and names `.` or `..`, are rejected with an `Invalid file name` toast. Moving onto an existing path fails with the server message `Destination already exists: <path>` and a `Move failed` toast. Successful moves remap open tabs, cached file content, and the current file/diff route.
- **Drag and drop** — drag selected rows (or a single row) onto a folder or the root row. Paths collapse to their topmost selected roots; moving a parent with nested selections moves only the parent, and dropping into the same path or a descendant is refused. Dropping on the source root moves items to the root with their original names. If the destination already contains an item with the same path, a confirmation asks to **Replace**; confirming moves the item over the existing one, while cancelling leaves both untouched.
- **Copy and paste** — `Mod+C` with files selected copies the selected paths to the in-app file clipboard. `Mod+V` pastes them into the selected folder (or the folder containing the selected file, or the root) through the copy API; the toast names the pasted path, or lists them (scrollable) when several are pasted. In a browser, pasting OS files into the focused file tree uploads them into the target folder; existing names are skipped and listed in an `Already exists` toast. Folder paste from the OS clipboard works only in the desktop app (`Folder paste works in the desktop app`); on desktop, native pasteboard file paths are imported. `Mod+Alt+A` stages selected files.
- **Duplicate** — copies the entry next to itself naming it `<name> copy`, `<name> copy 2`, and so on (extensions preserved before the suffix) and toasts `Duplicated`.
- **Delete** — **Delete** in the context menu or `Mod+Backspace` asks for confirmation listing the selected roots (long selections are truncated with `+N more`), then deletes them, closes file tabs for deleted paths, and toasts the deleted path or a scrollable list of deleted paths on success, or `Delete failed`. The source root itself cannot be removed (`cannot remove source root`).

Server-side move and copy validate up to 500 items per request: source and destination must differ, a path cannot move or copy into itself, duplicate destinations are rejected, the source must exist, the destination must not exist unless a move explicitly requests overwrite, and nested sources in one request are rejected (`move the parent only`). An overwriting move keeps a backup until the batch succeeds and restores replaced destinations if a later item fails. A failed item rolls back already-applied items in the batch. Copy/move of the source root is rejected (`cannot move source root`, `cannot copy source root`). Exports/imports preserve symlinks, and cross-device moves fall back to copy and remove. Worktree trees support the same create, rename, delete, and drag-move operations scoped to that worktree.

## Attachments and downloads

- **Download files and folders** — **Download** in the file tree context menu downloads a file as-is or a directory as `<name>.zip`; the toast `Preparing download…` appears while fetching. Both single files and zipped directories are capped at 100 MiB (`Content too large`). Download failures toast `Download failed`. The download endpoint sets `Content-Disposition: attachment`. Preview toolbars for markdown, SVG, CSV, HTML, images, and DXF also offer a **Download** control that saves the current content or original blob.
- **Reveal in Finder** — **Reveal in Finder** asks the server host to open the containing folder (`open -R` on macOS, `xdg-open` on Linux); it fails on remote-only sources.
- **Chat attachments** — attaching a file in the thread composer uploads it to the thread, limited to 20 MiB and non-empty files. File names are sanitized: path separators are stripped, characters outside letters, digits, `.`, `_`, `-`, space, `()`, and `[]` become `_`, leading dots are removed, and an empty result becomes `file`. Attachments appear as tiles in the transcript with an open action (read-only file tab) and a hover download button. Image/audio/video attachments are offered only when the selected model declares that input modality; text files and generic files are always accepted.
- **Issue attachments** — in an issue drawer, **Attachments** accepts files with the **File** button, by drag-and-drop onto the dropzone, or by paste; **From sources** browses visible sources and attaches a source file by reference without copying it. Uploads are limited to 20 MiB and non-empty. File attachments open in a read-only attachment tab; source attachments open the project file itself. Attachments can be deleted from the card. Feed attachments follow the same 20 MiB limit.
- **File picker in attachments** — the issue source picker lists sources alphabetically, then folders and files in the same directory-first order as the file tree.

## Ignored files

Directory listings always exclude safety names and `.gitignore` matches unless included explicitly:

- Safety names are `node_modules`, `.git`, `.harnesys-mirror`, `.next`, `dist`, `build`, `.turbo`, `.cache`, `coverage`, and Harnesys home/legacy data directory names.
- `.gitignore` files are read per directory, including nested layers along the walked path. Matching entries (files or directories) are ignored.
- With **Show hidden files** off, the tree hides names starting with `.` on the client and requests the tree without ignored entries.
- With **Show hidden files** on, the tree includes ignored entries, which render their whole row (chevron, icon, and name) semi-transparent with the `ignored` decoration, and `.`-prefixed entries become visible. Ignored directories are returned unexpanded; expanding one loads its children lazily in a depth-1 request. Hidden files are remembered per browser.

Search and replace always skip ignored and safety-named paths regardless of the show-hidden setting. Knowledge indexing uses its own ignore rules; see [Knowledge indexing](/knowledge/indexing/).
