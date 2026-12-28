---
title: "Code editor"
order: 3
description: "The Monaco-based file editor: features, language detection and overrides, LSP-backed diagnostics and navigation, editor settings, markdown file links, and size limits."
---

## Monaco features

Files open as IDE tabs and stay mounted while open, so switching tabs preserves editor state. Text files use a standalone Monaco editor; binary formats (images, PDF, video, audio, DOCX/XLSX, DXF) open in dedicated previewers described in [Previews](/workspace/previews/). Files opened from thread attachments, issue attachments, or feed attachments are read-only snapshots (`Read-only` in the status bar); source files and thread files are writable.

Monaco uses two custom themes, `harnesys-dark` and `harnesys-light`, chosen from the app theme. `links: false` is set on the editor, so Monaco's own link handling is replaced by Harnesys navigation (below). The editor context menu is also custom and lists only supported actions:

- **Go to Definition**, **Go to References**, **Go to Symbol...**
- **Peek** submenu: **Peek Definition**, **Peek Declaration**, **Peek Type Definition**, **Peek Implementation**, **Peek References**
- **Rename Symbol**, **Change All Occurrences**, **Format Document**, **Format Selection**
- **Cut**, **Copy**, **Paste** (Cut and Paste are hidden for read-only files)
- **Command Palette**

The command palette searches every action Monaco reports for the current model, including keybindings and command ids. Open it from the context menu or with `F1` / `Mod+Shift+P`; recently used commands are listed first. `Mod+S` saves the current file (see [Editor settings](#editor-settings)).

Markdown, SVG, and CSV/TSV files start in a rendered preview (Markdown and SVG scrollable with a Container/Full width toggle; CSV searchable and sortable with 100-row pages). HTML files and empty documents start in edit mode instead. The toolbar switches between preview and source (**Show source** / **Edit source**) and offers **Download**. HTML previews of clean project files use a static preview session; otherwise the HTML is rendered with `srcDoc` in a sandboxed iframe. Other extensions open directly in the editor, including `.mdx` and `.htm`.

The status bar at the bottom shows:

- unsaved-change dot, and the file path (click to copy)
- **Read-only** when applicable
- LSP status menu for the file
- language selector (current language id, with a dot when manually overridden)
- cursor position (`Ln n, Col n`), UTF-8 byte size, line separator (`LF` or `CRLF` based on `\r\n`), literal `UTF-8` label, and detected indentation (`Tabs`, `Spaces: 2`, or `Spaces: 4`)

Keyboard shortcuts are listed in [Shortcuts](/reference/shortcuts/); the save shortcut is `Mod+S`.

Preview interactions, HTML preview sessions, and non-text viewers are documented in [Previews](/workspace/previews/) and [Files](/workspace/files/).

## Language support

Language detection is extension-based using the bundled editor language table. It does not detect extensionless filenames such as `Dockerfile`; the table's `dockerfile` entry matches files whose extension is `.dockerfile`.

| Label | Extensions |
| --- | --- |
| Plain Text | none |
| TypeScript | `ts`, `tsx`, `cts`, `mts` |
| JavaScript | `js`, `jsx`, `mjs`, `cjs` |
| JSON | `json`, `jsonc` |
| Markdown | `md`, `mdx`, `markdown` |
| CSS | `css` |
| SCSS | `scss` |
| Less | `less` |
| HTML | `html` |
| XML | `xml`, `svg` |
| Shell | `sh`, `bash`, `zsh` |
| Python | `py` |
| Rust | `rs` |
| Go | `go` |
| Java | `java` |
| C | `c`, `h` |
| C++ | `cpp`, `cc`, `cxx`, `hpp`, `hh`, `hxx` |
| SQL | `sql` |
| YAML | `yaml`, `yml` |
| TOML | `toml` |
| Dockerfile | `dockerfile` |
| INI | `ini` |

The language selector in the status bar (`File type`) has **Auto (<detected>)** plus every language above. Choosing a language sets a manual override for that file only; it is stored in browser `localStorage` (`harnesys.editor-languages`) under `<projectId>/<path>` and the status bar marks it with a dot. Selecting **Auto** removes the override. The override changes Monaco's language id (for example Shell maps to `shell`, C and C++ map to `c`/`cpp`) and is also the language id passed to the LSP bridge.

Harnesys adds several editor-side language features beyond Monaco's built-ins:

- **Semantic highlighting** for TypeScript and JavaScript (including JSX tags and function calls), enabled through `editor.semanticHighlighting.enabled`.
- **Relative import links** in TypeScript/JavaScript string literals: `./` and `../` specifiers resolve to project files by trying the source file's extension first, then `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.json`, `.css`, `.scss`, `.md`, plus `/index` variants.
- **HTML path links** in `src` and `href` attributes: relative paths resolve beside the file; root-relative paths resolve against the file's ancestor directories and their `public/` directories (nearest web app public root first); external schemes and `//` URLs are ignored; `?query` and `#hash` are stripped before resolution.
- **Module hover cards**: hovering a detected import specifier or HTML path shows a `module` card with its resolved location; `Mod+click` opens the target file.

Holding `Mod` (Cmd on macOS, Ctrl elsewhere) over a linkable path or a symbol that has a navigation target underlines it. `Mod+click` on an import/HTML link opens the target file directly. For ordinary symbols, `Mod+click` opens the usages peek described below instead of Monaco's default definition link.

Monaco's built-in TypeScript/JavaScript worker provides baseline syntax features when no project server is active. When an **intelligence** LSP server is active for the file, Harnesys temporarily disables the built-in TypeScript service's semantic validation and its completion, hover, definition, and reference providers for TypeScript/JavaScript so answers and diagnostics come from the project server; the original configuration is restored when the bridge detaches. See [Languages and LSP](/workspace/languages/).

## Diagnostics and navigation

The LSP status segment and its dropdown show whether the project has a usable server for the current file. Segment labels are `LSP` (live), `LSP...` (starting), `LSP error`, and `LSP off`, with hints `Connected`, `Connecting...`, `Server start failed`, and `No server for this file`. The dropdown lists:

- **This file** with path, language, hint, an install/enable icon when a catalog candidate exists, a **Restart LSP / linters** button, and each matching server with role (`Language server` or `Linter`) and state (`ready`, `starting`, `error`, `disabled`, `needs approval`, `not installed`, `install manually`, `command not found`, `configured`). Servers managed by the organization also have per-server **Restart** and **Stop/Enable** buttons in the dropdown; the action updates the config, refreshes the file's sessions and diagnostics, and shows a toast.
- a gap message when no usable server exists, with an inline **Install** / **Enable** / **Add** link
- **Running sessions (n)** across the project with per-file status and messages

Restart calls the restart endpoint for every enabled server that matches the file's extension, then reattaches the editor bridge. When a file has no usable server, the gap message explains why (no server for the extension, disabled, needs plugin approval, command missing, manual install hint) and a toast offers the install/enable action when the catalog has a candidate.

Diagnostics from all configured servers for the extension (the owning intelligence server plus every linter) are merged into Monaco markers owned by `lsp`. The browser subscribes to the org LSP event stream (`/api/orgs/:orgId/lsp/events`) and applies pushed frames for the open file; detaching or disabling a server clears its markers. Hover cards show diagnostics at the hovered position (over a word, link, or diagnostic marker). There is no separate project-wide Problems panel.

Navigation behaviors:

- **Hover card**: after a 320 ms dwell over a word, link, or diagnostic marker (no modifier keys), Harnesys queries hover and definition providers and shows the longest Markdown hover result, matching diagnostics (Error/Warning/Info/Hint), and a source footer with language badge and path. Diagnostics appear immediately on dwell and refresh in place when markers change; the longest hover result replaces them when available. For import/path links the card is labeled `module` and shows the resolved file info. It closes on `Escape`, click outside, scroll, edit, or mouse leave (with a short grace period while the pointer is over the card).
- **Go to Definition**: use the context menu or Monaco's definition action; the editor opener opens the target project file in an IDE tab and reveals the target line/column. Locations in other files are loaded on demand through the source content API.
- **Usages peek**: `Mod+click` on a non-link symbol opens a draggable, resizable dialog titled with the word (`role="dialog"`, `Usages of <word>`). It requests references including declarations, sorts by path/line/column, lists usages with file icons, and shows a read-only Monaco preview with the usage highlighted. `ArrowUp`/`ArrowDown` select, `Enter` opens the selected location, `Escape` closes. The list shows `Finding usages…`, `No usages found.`, or `Could not load usages for this symbol.` as appropriate.
- **Completion**: an LSP completion provider is registered for the file's language when the LSP bridge is attaching. Trigger characters are ``. " ' ` / \ @ # < : ( [ { = - >``. Before querying, it flushes pending document changes, then sends trigger kind/character and resolves lazy completion items (`resolveCompletionItem`) through the server. Queries are aborted on cancel or a 10-second timeout. Completion is disabled unless an intelligence server is active for the file.

For source files in the primary checkout or a ready worktree, the bridge syncs the Monaco model to the server (`POST /lsp/documents`): an initial full snapshot, then incremental changes based on acknowledged versions, debounced 250 ms, with snapshot fallback and exponential retry up to 8 s. Worktree requests carry `worktreeId`, so document sync, diagnostics SSE, hover, definition, references, and completion run against that worktree root and its files. The bridge resolves per-source `lsp_json` entries together with organization `lsp.json` and plugin servers. It is not attached to non-project file refs (thread files and attachments); those open with Monaco's built-in behavior only, and the status menu hint reports that the file is not attached to an LSP server.

## Editor settings

Open **Settings → Workspace → Editor**. Preferences are stored in browser `localStorage` under `studio-editor-preferences` and apply to file editors in this browser. **Reset to defaults** restores the defaults below; it is disabled when already at defaults.

| Section | Setting | Default | Options / notes |
| --- | --- | --- | --- |
| Font | Font size | `13 px` | 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24 |
| Font | Font family | `Monaco, IBM Plex Mono, ui-monospace, monospace` | CSS font stack; clearing falls back to the default |
| Font | Font ligatures | Off | boolean |
| Indentation | Tab size | `4` | 1, 2, 4, 8 |
| Indentation | Insert spaces | On | boolean |
| Indentation | Detect indentation | On | boolean; infers tab size/spaces from file content when opening |
| Completion | Show suggestions while typing | On | boolean |
| Completion | Suggest on trigger characters | On | boolean |
| Completion | Accept suggestion on Enter | On | On, Smart (only when explicitly selected), Off |
| Completion | Accept suggestion with Tab | On | On, Off, Snippets only |
| Completion | Snippet suggestions | Inline | Top, Inline, Bottom, Off |
| Completion | Word-based suggestions | Current document | Current document, Matching documents, All documents, Off |
| Display | Word wrap | Off | boolean |
| Display | Line numbers | On | boolean |
| Display | Minimap | Off | boolean |
| Display | Sticky scroll | Off | boolean |
| Display | Render whitespace | Selection | None, Boundary, Selection, All |
| Saving | Auto save | On focus change | Off, After delay, On focus change, On window change |
| Saving | Save delay | `1 s` | 0.5 s, 1 s, 2 s, 5 s; shown only when Auto save is After delay |

Auto-save behavior:
- **Off** keeps edits local until you press the save shortcut (`Mod+S`).
- **After delay** writes the file after the configured idle delay following a change, when the draft differs from the server text.
- **On focus change** writes the outgoing file when switching to another file tab and when the editor loses focus.
- **On window change** writes the active file when the window loses focus or the page becomes hidden.
- Closing/unmounting an editor also flushes its draft. Read-only files are never saved. Saves write through the source content API (or thread file API) and update the tab's dirty state.

Other fixed editor options include padding top 12/bottom 64, smooth scrolling, fast scroll sensitivity 5, always-consuming scrollbars (8 px, no shadows), `unicodeHighlight.ambiguousCharacters: false`, no hover popups from Monaco itself, and a custom context menu.

## File links in markdown

Thread transcript Markdown renders `a` elements through a file-link component. It intercepts links whose target is an absolute host path (`/...`) or a `file://` URL, and parses an optional trailing `:line` suffix (1-based). For each project source it looks up the source's host location, picks the longest project root that contains the absolute path, converts it to a project-relative path, and opens it in an IDE tab (`openFile`); when a `:line` suffix was present, the editor jumps to and centers that line. If no connected source root contains the path, it shows the toast `File is outside connected sources`. Links outside that pattern (relative URLs, `http(s):`, etc.) fall through to ordinary anchor behavior. This interception applies to chat/thread Markdown; the Markdown file preview renders standard links without it.

## Large files

Editor and file-preview reads use the source content read endpoint, which enforces `MAX_EDITOR_BYTES` = 2 MiB (2,097,152 bytes) per file; writes enforce the same limit. Larger text files fail to load in the editor with `Failed to load file`; larger preview blobs fail with `Could not load file.`. Binary content (a file returned as base64 that contains a NUL byte) cannot be opened as text and shows `Binary content cannot be shown as text`; non-UTF-8 text without NUL bytes is decoded using a UTF-16 BOM or the Windows-1251 fallback.

Download from the file tree uses the separate download path with a 100 MiB limit (`MAX_DOWNLOAD_BYTES`). There is no streaming or read-only large-file mode in the editor, and Monaco's load happens only after the content API accepts the file.

CSV/TSV preview parses up to 100,000 rows; when the limit is hit it shows `Truncated to first <n> rows`. The table itself paginates at 100 rows per page and infers column types from up to 1,000 rows.
