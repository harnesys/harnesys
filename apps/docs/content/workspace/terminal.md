---
title: "Terminal"
order: 5
description: "Local and SSH terminals in Harnesys: creation, sessions and tabs, working directories, clipboard behavior, APIs, and the permission and ticket model."
---

## Local terminals

A local terminal runs an interactive PTY shell on the machine hosting the source. Open the **Terminal** section in the workspace sidebar and choose **New terminal** (or the section menu). The picker has two groups:

- **Sources** — one entry per source in the organization; sources distributed over SSH show an `SSH` chip.
- **Hosts** — SSH hosts that have a connection, with a connection status dot.

Choosing a source calls `POST /api/orgs/:orgId/sources/:sourceId/terminals` (empty body unless a `cwd` is supplied). The server checks the `terminal.open` capability, loads the source, and verifies that its distribution supports terminals. Local host-bound sources, add-on cloud sources, and SSH sources support terminals; a host-bound source owned by another machine does not, and the request fails with `Terminals are not available for this source. Open a shell on the host that owns it from the Hosts menu.`

For a source on this machine, the working directory is the source root (or a relative `cwd` inside it), and the session starts in a PTY with the shell resolved by the organization toolchain: the pinned/selected shell from toolchain settings, otherwise `$SHELL` or the default login shell. The child environment receives the toolchain's effective `PATH` and `SHELL`, so pinned runtime versions and extra PATH directories apply. Interactive shells start as login shells (`-l`), so their own rc files may adjust the environment further.

The new session appears in the sidebar and opens as an IDE tab. Its default title is `Terminal`, then `Terminal 2`, `Terminal 3`, and so on per project; a supplied title that is already in use gets a numeric suffix on creation, while renaming to an existing title fails with `Terminal title already in use: <title>`. Sessions created by agents or automations appear in the same list with origin badges (see [Sessions and tabs](#sessions-and-tabs)).

## Remote terminals over SSH

SSH terminals exist in two forms:

- **SSH source terminals** — choosing an SSH-backed source from **Terminal → Sources**. The source's `distribution.connectionId` must resolve to a configured host connection; otherwise creation fails with `The SSH connection behind this source is not configured. Open Hosts to reconnect it.` The shell opens on the remote host inside the source's remote path, and the tab is tagged `ssh`.
- **Host terminals** — **Terminal → Hosts**, or the **Terminal** button on a host card in **Settings → Hosts**. The request is `POST /api/orgs/:orgId/terminals` with `{ "connectionId": "<uuid>", "cwd"?: "...", "purpose"?: "logs" }`. The session is titled with the host connection name and recorded with `hostId`. A host terminal opens an interactive login shell over SSH (`ssh -tt ...`). From the host card menu, **Open service logs** opens a terminal with `purpose: "logs"` that runs `tail -f "$HOME/.harnesys/logs/host.log"` on macOS or `journalctl` for `harnesys-host` on Linux instead of a shell.

Before starting, the server ensures an SSH ControlMaster connection (`SshMasterPort.ensure`) and uses its socket for the PTY. Helper SSH invocations run with `BatchMode=yes`, `StrictHostKeyChecking=accept-new`, `ConnectTimeout=10`, and `ControlPersist=600`; sockets live under `<harnesys home>/run/ssh` and stale sockets older than 11 minutes are swept. Local `PATH` and `SHELL` are stripped from the remote environment; other environment variables can be passed by the process backend but are not set by the terminal UI.

Authentication, host-key, and connection failures surface as host terminal errors with codes such as `AUTH_FAILED`, `HOST_KEY_UNTRUSTED`, `HOST_KEY_CHANGED`, and `SECRET_MISSING`; the UI shows the error in a toast with an **Open Hosts** action. Opening a host terminal records a `host.terminal-opened` organization audit event.

SSH sources support files and terminals only; they do not support git, LSP, knowledge indexing, or agent runs unless the host is a fleet node (see [Hosts](/fleet/hosts/)).

## Sessions and tabs

The sidebar **Terminal** section lists every terminal and background job the server reports for the organization, including sessions opened by you, agents (`agent`), and automations (`automation`). Rows show the title, origin badge when not `user`, an `ssh` badge for SSH sessions, the recorded working directory, and either a running indicator or `Exited`. Search filters by title and internal session name.

Row actions:

| Action | Effect |
| --- | --- |
| Click row | Opens (or focuses) an IDE tab for the session |
| **Stop session** | Kills the running process; the session record remains with status exited |
| **Kill terminal** | Removes the session record and closes its IDE tabs; a running process is killed |
| **Rename terminal** | Shows an inline input (also opened by double-click); trims whitespace; empty input cancels; conflicts show `Terminal title already in use` |
| **Archive terminal** | Stops a running process and hides the session from the normal list; archived terminals appear when the section switches to the archived view |
| **Restore terminal** | Clears the archive timestamp; exited sessions remain exited |

Archived terminals remain stored until deleted or cleaned up by archive retention. Output-only stream sessions (such as trigger script runs) are pruned once more than 20 settled streams exist for an organization.

Each terminal opens as an IDE tab (`kind: 'terminal'`, keyed by project and session id). IDE tabs, tab groups/splits, and the active tab are persisted per organization in browser `localStorage` through the desk chrome, so terminal tabs reopen on reload (the WebSocket reattaches to the existing session if it is still running). Multiple terminals are separate tabs, not a built-in tiling terminal manager. Opening a mounted terminal reconnects and requests a fresh node ticket; there is no automatic reconnect loop when the socket closes — the pane shows `Terminal disconnected` and you can reopen the tab.

On attach, the server sends the session's scrollback history. Both the PTY job registry and stream sessions keep the last 1,000,000 characters of output; when older output was dropped, the pane shows the banner `Earlier output was trimmed`. The xterm.js view keeps 10,000 lines of local scrollback (font size 13, monospace stack, 80×24 default until fitted). When the process exits, the server sends its exit code and the pane prints `[Process exited with code <n>]`.

The terminal status bar shows the origin badge (`user` / `agent` / `automation`), an `ssh · <title>` badge for host/SSH targets, the title, the working directory (click to copy), `R/W` or `Read-only`, terminal size (`cols x rows`), uptime, and connection state (`Connecting...`, `Live`, `Exited (code)`, `Error`).

Session APIs (all scoped by project `/orgs/:orgId/sources/:sourceId/terminals` or organization `/orgs/:orgId/terminals`):

| Method and path | Purpose |
| --- | --- |
| `GET .../terminals?includeArchived=true` | List sessions; project scope filters by `projectId`, org scope returns all org sessions |
| `POST .../terminals` | Create a session: project body `{ cwd? }`; org body `{ connectionId, cwd?, purpose?: "logs" }` |
| `PATCH .../terminals/:sessionId` | Rename with `{ title }` (trimmed, 1–80 characters) |
| `PATCH .../terminals/:sessionId/archive` / `unarchive` | Archive or restore |
| `POST .../terminals/:sessionId/stop` | Stop the process (204) |
| `DELETE .../terminals/:sessionId` | Remove the session (204) |

Streaming uses a WebSocket at `/api/terminals/:sessionId?cols=<n>&rows=<n>&ro=1&ticket=<ticket>` (see [Security notes](#security-notes)). Client messages are `{ "type": "in", "data": "..." }` and `{ "type": "resize", "cols": n, "rows": n }`; server messages are `history`, `out`, and `exit`.

Agent-facing terminal management (`terminal` tool: spawn, write, read, kill, list, port forwarding) is documented in [Shell tools](/tools/reference/shell/); agent PTY sessions are shared in the same sidebar list.

## Working directory

The UI does not have a directory picker: a terminal starts in the source root (local or SSH source) or the remote host's login home (host terminal), and subsequent movement happens inside the shell. The directory is fixed in the session record when the session is created: running `cd` updates the shell prompt but not the sidebar metadata or status bar path. Clicking the status bar directory copies it.

APIs that accept `cwd` constrain it:

- **Local source**: `cwd` is resolved relative to the source root and must stay inside it (`Terminal cwd must be inside the source root`); absolute paths are rejected by the same resolution rule unless they resolve inside the root. An empty value or `.` means the root.
- **SSH source**: the source's remote path is the base. A relative `cwd` is joined with POSIX rules and must not contain `..`; an absolute `cwd` is rejected by the source-terminal path; the final path must be absolute without `..` (`Terminal cwd must be an absolute remote path without ".." segments`). The remote PTY command is `cd '<path>' && exec "${SHELL:-/bin/sh}" -l`.
- **Host terminal**: the session record stores the Harnesys host layout home as `cwd`. If the API request includes `cwd`, the remote PTY command changes into that absolute directory before starting the login shell; the UI never sends `cwd` for host terminals.

Relative `..` escapes are rejected; errors are HTTP 422 validation errors with details containing the attempted path and root.

## Copy and paste

Harnesys registers no terminal-specific copy/paste commands, toolbar buttons, or key bindings, and does not suppress the browser context menu. Text selection, clipboard shortcuts, and pasting are handled by the browser and xterm.js inside the terminal pane. The status bar provides click-to-copy for the working directory (with a brief checkmark confirmation); the editor status bar offers the same pattern for file paths.

In read-only sessions the terminal does not send input or resize messages to the server and the cursor stops blinking; selection and scrolling still work. The server ignores `in` and `resize` messages for read-only attachments even if a client sends them.

## Security notes

Terminal access is governed by capabilities, not just UI visibility:

- `terminal.open` allows creating local and host terminals and attaching read/write. Owners, admins, and operators have it by default.
- `terminal.open:ro` allows attaching read-only. Viewers have only this capability (plus read access), and a user with `terminal.open` implicitly has read-only access too.
- Creating a terminal, including a host terminal, checks `terminal.open` and returns `terminal.open capability is required` otherwise. Listing, renaming, stopping, archiving, and deleting require an authenticated session and the org/project scoping described above, but do not check `terminal.open` separately.

The WebSocket is authenticated with a single-use node ticket, not a session cookie:

1. The browser calls `POST /api/session/ticket` requesting action `terminal.open` (or `terminal.open:ro` for read-only session records, and as a fallback when `terminal.open` returns 403). Tickets are issued only to user sessions, are signed for a specific organization and node, and expire after 60 seconds.
2. The ticket is passed as the `ticket` query parameter (or `X-Harnesys-Ticket` header for other consumers). On WebSocket open the server verifies the ticket signature, expiry, node id, and required action (`terminal.open` for R/W, `terminal.open:ro` when `ro=1`), then consumes its `jti` so it cannot be replayed. Invalid or missing tickets close the socket with code 1008.
3. With `ro=1`, or when the session record itself is read-only, the attachment is read-only and the server drops `in` and `resize` messages. Stream-backed sessions (trigger script runs) default to read-only.

Other boundaries:

- **Credentials and SSH**: host terminals reuse saved SSH connections and their ControlMaster socket. Host key changes and auth failures are surfaced rather than bypassed. Remote commands are shell-quoted (`escapeShSingleQuoted`); `..` segments in remote paths are rejected.
- **Audit**: opening a host terminal writes `host.terminal-opened` to the organization audit log with the actor and connection id; ticket issuance is audited as `ticket_issued`. See [Audit](/security/audit/) and [Members](/security/members/).
- **Resource limits**: each process-job registry allows at most 16 running jobs per working directory and keeps 1,000,000 characters of scrollback per job; output log files for background jobs truncate at 64 MiB. Stream sessions prune settled entries beyond 20 per org. Terminals only start for sources whose distribution advertises the `terminal` capability (local, add-on cloud, SSH); other host-bound sources require opening a shell on the owning host from Hosts.
- **Output rendering**: xterm.js receives plain text frames over the WebSocket; HTML previews are separate from terminal rendering and follow the sandbox rules in [Previews](/workspace/previews/).
