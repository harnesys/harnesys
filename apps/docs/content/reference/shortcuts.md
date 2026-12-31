---
title: "Keyboard shortcuts"
order: 7
description: "Complete keyboard shortcut catalog for the Harnesys WebUI and desktop shell, plus interaction keys in chat, editor, dialogs, and terminal."
---

# Keyboard shortcuts

Harnesys registers global shortcuts through a single catalog (`apps/webui/src/shared/config/shortcuts.ts`) compiled into key matchers on window `keydown`. Matching uses `KeyboardEvent.code` and modifier flags, ignores IME composition (`event.isComposing`), respects already-handled events (`event.defaultPrevented`), and resolves `Mod` to **Cmd (⌘)** on macOS/iOS and **Ctrl** elsewhere. On macOS the shortcuts dialog is displayed as `⌘/`.

The in-app **Keyboard shortcuts** dialog (grouped **General**, **Tabs**, **Files**, **Editing**, with a search field) lists only shortcuts registered in the current view. Open it with `Mod+/` or `?`; pressing either again closes it (unless focus is in an editable field). A shortcut button also sits in the rail footer. The [Desk shortcuts](/desk/shortcuts/) page describes the same catalog from a user-interface perspective.

## Global

| Action | macOS | Other | Behavior |
| --- | --- | --- | --- |
| Keyboard shortcuts | `⌘/` or `?` | `Ctrl+/` or `?` | Opens/closes the shortcuts dialog; disabled while an input/editor is focused |
| Open settings | `⌘,` | `Ctrl+,` | Navigates to Settings |
| Lock screen | `⇧⌘L` | `Ctrl+Shift+L` | Locks the desk when a screen-lock code is set; allowed in editable fields and modals |
| Toggle theme | `D` | `D` | Flips light/dark (from system when set to system); suppressed in editable fields and modals |
| Toggle sidebar | `⌘B` | `Ctrl+B` | Expands/collapses the sidebar (opens the mobile drawer on small screens); suppressed in editable fields |

Shortcut registration rules (`useShortcut`): handlers default to `allowInEditable: false`, `allowInModal: false`, `allowRepeat: false`, `preventDefault: true`; a shortcut definition or call option can relax them (`tab.close` and `save` allow editable; issue-drawer save allows modal; tab cycling allows repeat). When no handler is registered for the current view, the key combo is not consumed. `files.copy` registers with `preventDefault: false` so native copy can also work.

## Desk

### Tabs and workspace

| Action | macOS | Other | Scope |
| --- | --- | --- | --- |
| Next tab | `⌥⌘]` | `Ctrl+Alt+]` | Project workspace with more than one tab; repeats while held |
| Previous tab | `⌥⌘[` | `Ctrl+Alt+[` | Project workspace with more than one tab; repeats while held |
| Close active tab | `⌘W` | `Ctrl+W` | Project workspace with at least one open tab; allowed from editable targets |

### File explorer and source control

| Action | macOS | Other | Conditions |
| --- | --- | --- | --- |
| Find in files | `⇧⌘F` | `Ctrl+Shift+F` | Project focused; searches selected directory or selected project/source |
| Replace in files | `⇧⌘R` | `Ctrl+Shift+R` | Opens Replace in Files for the same target |
| Stage selected files | `⌥⌘A` | `Ctrl+Alt+A` | Explorer file selection active and not scoped to a worktree |
| Delete selected files | `⌘⌫` | `Ctrl+Backspace` | Explorer file selection active and not worktree-scoped; confirms the deletion, closes affected tabs, and toasts the deleted paths |
| Copy selected files | `⌘C` | `Ctrl+C` | Explorer selection active; stores project/path clipboard without preventing native copy |
| Paste files | `⌘V` | `Ctrl+V` | Explorer selection active; pastes internal project clipboard, desktop pasteboard paths (`pasteboard_paths`), or browser-pasted files |
| Create inline item | — | — | `Enter` submits, `Escape` cancels inline create inputs in the sidebar |
| Git project panel search | — | — | Plain key presses filter; modified keys are ignored |

Pasting folders from the OS works in the desktop app only; in a browser, folder paste is rejected with a toast and files can still be pasted. Navigate into folders with single click; modified-click or checkbox toggling extends selection.

### Chat, composer, and thread transcript

| Key | Where | Behavior |
| --- | --- | --- |
| `Enter` | Chat composer | Sends the message when no slash/file/mention suggestion menu is active; `Shift+Enter` inserts a newline; while IME composing, Enter does nothing |
| `↑` / `↓`, `Enter` | Composer suggestion menus (slash commands, files, mentions) | Moves selection and accepts; `Escape` closes the picker menu |
| `Escape` | Composer drag overlay, voice input | Cancels overlay / stops voice input recording |
| `Enter` / `Shift+Enter` | HITL prompt textarea | `Enter` submits the answer (when submittable); `Shift+Enter` newline |
| `Escape` | User message edit box | Cancels editing |
| `⌘Enter` / `Ctrl+Enter` | User message edit box | Saves and retries the edited message |
| `Enter` / `Escape` | Agent bullet-list inline editor | `Enter` commits, `Escape` cancels |

Slash/file/mention pickers also support type-to-filter and menu navigation; the mention and file menus use `ArrowDown`/`ArrowUp`/`Enter` (no Shift).

### Issues, dialogs, and navigation

- **Issue drawer:** `Mod+S` saves the open issue drawer (`enabled` while the drawer is open, allowed in modal). The footer shows `⌘S`/`Ctrl+S`.
- **Dialogs and popovers:** `Escape` closes; `ArrowDown`/`ArrowUp` move through lists; `Enter` selects. Find-in-files, semantic search, model comboboxes, and skill registry search implement these keys; `Home`/`End` jump to first/last in combobox lists.
- **Resizable panels/separators:** focused separators respond to `ArrowLeft`/`ArrowRight` (board flow panel, roadmap panel) or `ArrowUp`/`ArrowDown` (graph trace map); double-click resets to the default height where supported.
- **Board/list cards, virtual lists:** `Enter` or `Space` activates the focused card/row.
- **Approval chime:** the first user `keydown` unlocks audio playback (`approval-chime`).
- **Preview browser address bar:** `Enter` submits the address in the current tab; `Mod+Enter` opens it in a new tab; invalid URLs show the address error instead of navigating.

## Editor

The editor is Monaco with a custom context menu; shortcuts cover both Harnesys commands and standard Monaco editing.

| Action | macOS | Other | Notes |
| --- | --- | --- | --- |
| Save changes | `⌘S` | `Ctrl+S` | Registered via the `save` shortcut (allowed in editable, repeat suppressed) and as a Monaco command (`KeyMod.CtrlCmd + KeyS`); saves the active text editor, image edits, or open issue drawer |
| Command palette | `F1` or `⇧⌘P` | `F1` or `Ctrl+Shift+P` | Opens the custom Editor Command Palette with all Monaco actions, keybindings, and recent commands; `ArrowUp`/`ArrowDown` navigate, `Enter` runs, `Escape` closes |
| Go to definition / open link | `Mod+click` | `Ctrl+click` | Relative imports and HTML `src`/`href` open the target file; symbols open the references/usages peek |
| Hover peek | Hold `Mod` over a navigation target | Hold `Ctrl` | Underlines link/candidate; release hides |
| References peek | `ArrowDown`/`ArrowUp`, `Enter`, `Escape` | same | Navigates and closes the peek list |
| Context menu | Right-click | Right-click | Custom menu with definitions, references, symbol search, peeks, rename, format, cut/copy/paste, and command palette |
| Standard editing | Monaco defaults | Monaco defaults | Undo/redo, find/replace, multi-cursor, word navigation, `Tab`/`Shift+Tab`, etc. are Monaco built-ins; Harnesys does not override them beyond listed commands |

Find in files support: `ArrowDown`/`ArrowUp` navigate hits, `Enter` opens the selected hit; `Escape` closes dialogs/peeks. Editor settings (font, tab size, word wrap, minimap, etc.) are configured in **Settings → Editor**; autosave defaults to `onFocusChange` (options include delay with default `1000 ms`, and off). Editor read/write limit is 2 MiB per file; see [Code editor](/workspace/editor/) and [Limits](/reference/limits/).

## Terminal

The terminal pane uses xterm.js (`TerminalView`) with a fit addon, 10,000-line scrollback, and a WebSocket to the host. It has no Harnesys-specific keybindings; keystrokes are sent to the shell PTY:

- Standard terminal control keys (`Ctrl+C`, `Ctrl+D`, `Ctrl+L`, `Ctrl+R`, `Tab` completion, arrow history, bracketed paste) are handled by the remote shell and xterm defaults.
- When the session is read-only (the user lacks `terminal.open` and receives the `terminal.open:ro` ticket fallback), keyboard input is not sent; output and status (`read-only`) remain visible.
- Terminal status bar shows connection state, exit code, and truncation warning; scrollback/output history is truncated at server limits. See [Terminal](/workspace/terminal/).
- On a TTY the CLI's hidden password prompt uses Backspace to delete and Ctrl+C to abort; that behavior is separate from the WebUI terminal.
