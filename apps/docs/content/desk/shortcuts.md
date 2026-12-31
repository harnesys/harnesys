---
title: "Keyboard shortcuts"
order: 10
description: "The keyboard shortcuts registered by the Harnesys desk, how Mod maps on macOS and other platforms, and when each shortcut applies."
---

## How shortcuts work

The desk uses a small shortcut catalog compiled per platform. `Mod` resolves to Command (`⌘`) on macOS and Control (`Ctrl`) on other platforms. Shortcuts are matched by physical key code (`KeyF`, `BracketRight`, `Slash`, and so on), so they work regardless of keyboard layout character. For example `Mod+Shift+KeyF` is `⇧⌘F` on macOS and `Ctrl+Shift+F` elsewhere.

On macOS the display uses `⌃`, `⌥`, `⇧`, `⌘` with no separator, while other platforms join tokens (`Ctrl`, `Alt`, `Shift`, `Meta`) with `+`.

Shortcut dispatch has context rules:

- Shortcuts are ignored while typing in an input, textarea, select, contenteditable element, textbox role, or Monaco editor unless the shortcut specifically allows editable targets.
- Shortcuts are ignored while a modal dialog is open unless the shortcut allows modals.
- Held keys do not repeat a shortcut unless it allows repeat.
- A shortcut handler may decline by returning `false`; then the event is not consumed and can reach the browser or editor.
- The shortcuts dialog lists only the actions currently registered in the current view, grouped under **General**, **Tabs**, **Files**, and **Editing**. The dialog has a **Search shortcuts** field and shows "No shortcuts match this view." when nothing matches.

Open the dialog with `Mod+/` or `?` (`Shift+/`), or by clicking the keyboard button in the rail footer. Pressing `Mod+/` again closes it when focus is not in an editable field.

## Global

These shortcuts are available across the organization workspace unless a more specific context rule blocks them.

| Action | macOS | Windows / Linux | Notes |
| --- | --- | --- | --- |
| Keyboard shortcuts | `⌘/` or `?` | `Ctrl+/` or `?` | Opens and closes the shortcuts dialog. |
| Open settings | `⌘,` | `Ctrl+,` | Opens Settings on the default category (Appearance); registered while an organization is active. |
| Lock screen | `⇧⌘L` | `Ctrl+Shift+L` | Locks the desk when a screen-lock code is set. Works in editable fields and while a dialog is open. |
| Toggle theme | `D` | `D` | Switches between dark and light; from System it uses the opposite of the current system theme. Ignored in editable fields. |
| Toggle sidebar | `⌘B` | `Ctrl+B` | Opens or closes the docked section panel. Ignored in editable fields. |

## Tabs

Tab shortcuts are registered on the project workspace page and only appear in the shortcuts dialog while tabs exist.

| Action | macOS | Windows / Linux | Notes |
| --- | --- | --- | --- |
| Next tab | `⌥⌘]` | `Ctrl+Alt+]` | Cycles through tabs in the active group; enabled when the workspace has more than one tab and repeats while held. |
| Previous tab | `⌥⌘[` | `Ctrl+Alt+[` | Cycles backward; same enablement and repeat behavior. |
| Close active tab | `⌘W` | `Ctrl+W` | Allowed inside editable fields; closing the last tab returns to the desk home. |

## Files

File shortcuts apply when the Sources explorer has an active file selection for the project, or the workspace has a focused project.

| Action | macOS | Windows / Linux | Notes |
| --- | --- | --- | --- |
| Find in files | `⇧⌘F` | `Ctrl+Shift+F` | Opens **Find in Files** scoped to the focused project, or to the selected folder when files are selected. Does nothing if there is no project context. |
| Replace in files | `⇧⌘R` | `Ctrl+Shift+R` | Opens **Replace in Files** with the same scope resolution. |
| Stage selected files | `⌥⌘A` | `Ctrl+Alt+A` | Stages the selected paths in the Sources explorer when the file selection is active (not scoped to a worktree). |
| Delete selected files | `⌘⌫` | `Ctrl+Backspace` | Asks for confirmation, deletes the selected file/folder roots from the project, and closes affected tabs. Only when the file selection is active. |
| Copy selected files | `⌘C` | `Ctrl+C` | Copies selected paths into the internal file clipboard; the event is not consumed so the system clipboard also receives the normal copy. Only when the file selection is active. |
| Paste files | `⌘V` | `Ctrl+V` | Pastes internal clipboard files within the same project, or pastes from the system pasteboard in the desktop app. Only when the file selection is active. |

## Editing

| Action | macOS | Windows / Linux | Notes |
| --- | --- | --- | --- |
| Save changes | `⌘S` | `Ctrl+S` | Saves the active text editor or edited image. Allowed inside the editor and inside the issue drawer when it is open; does nothing when there is no saveable active editor or image. |

## Composer hints

The chat composer also shows key hints inline below the input:

- `Shift+Enter` inserts a newline.
- `/` opens the slash-command menu (`/compact`, `/prompt`, `/skills`, `/workflow`).
- `#` opens the file attachment picker.

These are composer key bindings, not global keyboard shortcuts, so they are not listed in the shortcuts dialog.
