---
title: "Shell tools"
order: 9
description: "Reference for shell, shell_check, terminal, hosts_list, port_forward and remote_copy."
---

# Shell tools

Tools in this page come from the `shell` pack: `shell`, `shell_check`, `terminal`, `hosts_list`, `port_forward`, `remote_copy`. Most have group `core`, operations `process`, side effect `write`, and default gate `ask`; `shell_check` and `hosts_list` are `read` and derive `allow`.

## Gating and approvals

Every command-bearing tool (`shell`, `terminal` spawn, `port_forward`, `remote_copy`) passes a call gate before the permission policy:

1. **Shell floor and blocklist** — `evaluateShellCommand` normalizes whitespace, splits the line into operator segments, extracts nested payloads (`sh -c`, `bash -lc`, `eval`, `$()`, backticks), and computes argv suffix candidates for every segment. The shell floor (`rm -rf /*`, `rm -rf ~*`, `mkfs*`, `dd *of=/dev/*`, fork bomb, `chmod -R 777 /*`, `*~/.ssh/*`, `curl *| sh`, `wget *| sh`, `sudo rm -rf /*`, `mkswap *`, `shutdown*`, `reboot*`, `poweroff*`, `halt*`) and any `blocklist` pattern are matched against the full line, segments, nested payloads and suffixes. A match returns `deny` with `command blocked by shell floor (<pattern>): <candidate>` or `command blocked by shell blocklist (...): ...`; the tool never runs.
2. **Taint** — a segment containing dynamic or nested command constructs (`isTainted`, e.g. variable expansion in command position) returns `ask` with `dynamic or nested command requires manual approval`.
3. **Allowlist** — an exact normalized allowlist entry (no wildcards) allows the whole line. If every segment matches an allowlist pattern or program, the command is allowed unless a redirect target points outside `cwd` or the thread dir (including `~`), in which case it asks (`redirect target outside the thread workdir requires manual approval`).
4. **Fallthrough** — no match returns no gate result (`ask` in `shell_check` terms), and the tool permission policy applies (`tool:shell` default `ask`). A shell gate `allow` passes the shell rule layer and skips only the derived default tool-policy prompt; explicit `tool:shell: ask` and `tool:shell: deny` policies still apply.

`shell_check` returns the same evaluation without running anything: `{ command, verdict: 'allow' | 'deny' | 'ask', reason, matchedPattern, matchedSuffix, segments, nested, suffixes }`. `deny` blocks, `allow` passes shell rules, `ask` falls through to the tool policy.

SSH targets also consult the `ssh-host` rules: a registered Harnesys host whose saved connection is approved passes; an unknown/ad-hoc host asks unless allowed by an `ssh-host` allow rule or no rules restrict hosts. `terminal` action `spawn` and the forward tools return `ask` from their gate when the host is not approved.

Shell is **not path-gated**: file access rules do not restrict `shell`. Core conduct and the system prompt tell agents not to use shell to reach paths file tools refuse.

## `shell`

Group `core`; operations `process`; side effect `write`; default gate `ask`; policy key `tool:shell`. Input:

| Field | Type | Meaning |
| --- | --- | --- |
| `command` | string | Shell command line to run in the run cwd. Provide exactly one of `command` or `job_id` + `action`. |
| `job_id` | string | Background job id from an earlier call; requires `action`; scoped to the organization. |
| `action` | `"kill" \| "write"` | With `job_id`: `kill` stops the job; `write` sends `data` to stdin/PTY. |
| `data` | string | Raw stdin for `write`. In a PTY, `0x03` sends Ctrl+C and `0x04` sends EOF. |
| `timeout_ms` | integer ≥ 1 | Max blocking wait; default = pack `timeout` (120,000 ms built-in; configurable 1..600,000), clamped to 600,000. Ignored for background/job actions. |
| `run_in_background` | boolean | Start as a background job and return immediately. |
| `open_in_terminal` | boolean | Run in a PTY (Unix login shell sourcing login rc files; platform shell on Windows), shared in the user sidebar. Not supported for container targets. |
| `target` | object | `{ kind: "host" }` (default), `{ kind: "ssh", host, user?, port? }`, or `{ kind: "container", containerId }`. `kind` is required. |

Execution details: each call starts a fresh non-interactive shell in the run cwd (named by `<working-directory>`); `cd`, exports, aliases and functions do not persist between calls. `exitCode` is the last command's status; there is no `set -e` by default. Unix uses `SHELL` (organization Toolchain Shell, falling back to bash from `PATH`) and non-interactive calls load no login rc. SSH runs `/bin/sh -c` on the remote host in its default directory (local cwd/PATH/SHELL are not forwarded; file tools keep operating on the run host). Containers run `/bin/sh -c` with the run cwd and container env. Blocking calls wait up to `timeout_ms`; with a job registry, a timeout moves the process to a background job instead of killing it. On macOS and Linux the host, SSH, and container processes start detached in their own process group, and a kill signals that group. On Windows they stay in the parent job and a kill runs `taskkill /PID <pid> /T /F`.

Result shapes:

- Blocking: `{ exitCode, stdout, stderr, durationMs, truncated?, outputFile? }`. `stdout`/`stderr` snippets share one tool-output budget (default 30,000 chars of serialized result, per-agent configurable), keeping head and tail. If output is clipped, `truncated: true` and `outputFile` are set and the marker names the file. Blocking output within budget omits `outputFile`.
- Background: `{ jobId, mode, status, title, outputFile }` (title is the command prefix when unnamed).
- Timeout handoff: `{ kind: "handoff", jobId, mode, status: "running", outputFile, hint }`; do not start a duplicate.
- Kill: `{ jobId, status, ok, error? }` (finished job returns `ok: false` with status). Write: `{ jobId, ok, status, error? }`. Start failure: `{ jobId: "", error }`.

Output streams as plain text to `outputFile` under the thread's `tool-outputs/` directory (or `.harnesys/job-outputs` when no thread dir), capped at 64 MiB with a truncation marker; PTY merges stdout/stderr into `stdout` with echo and CRLF. Background and handoff jobs report exit with an output tail into the thread when exit reporting is wired; `kill` sends no exit report. Validation errors include `shell requires command to run, or job_id with action "kill" | "write"`, `provide either command or job_id, not both`, `job_id requires action "kill" or "write"`, `action requires job_id`, `unknown shell job action: ...`, `action "write" requires data`, `job is not running`, `unknown job: <id>`, `background jobs are unavailable in this runtime`, `container mode does not support open_in_terminal (host profile required)`, `container target requires containerId`, `ssh target requires host`, `unknown target kind "<v>", valid kinds: host | container | ssh`.

## `terminal`

Group `core`; operations `process`; side effect `write` (`sideEffectFor`: `read`/`list` are read); default gate `ask`; policy key `tool:terminal`, per-action `tool:terminal:<action>`. Input always requires `action` (`spawn`, `write`, `read`, `kill`, `list`); other fields are action-specific. `session` is the org-scoped name or id (aliases `sessionId`, `jobId`).

| Action | Fields | Result |
| --- | --- | --- |
| `spawn` | `command` (required), optional `name`, `mode` (`pty` default or `pipes`), `sticky`, `target` | `{ sessionId, name?, mode, status, outputFile?, reused?, error? }`. Named sessions are unique per org while the job exists; a running name with `sticky: true` is reused (`reused: true`), otherwise `session name already in use`. Default PTY is a login shell with rc files; pipes has no PTY. Container + PTY is rejected (`container mode does not support pty sessions`). Agent sessions report exit into the thread when reporting is wired. |
| `write` | `session`, `data` | `{ sessionId, ok, status?, error? }`. Sends raw stdin; 0x03 Ctrl+C, 0x04 EOF. Finished jobs are not writable; unknown/cross-org sessions return `ok: false` with an error. |
| `read` | `session`, optional `since` (character offset, default 0), `until` regex, `timeout_ms` (0..30,000, default 0) | `{ sessionId, status, exitCode, output, since, nextSince, truncated, matched?, error? }`. Non-destructive; page with `since = previous nextSince`. Output is clipped to the tool-output budget with a marker naming the output file and `since` offset. `until` blocks up to `timeout_ms` until raw output since `since` matches, the session exits, or timeout; matching includes echoed input and ANSI sequences. Repeated unchanged reads while running return `poll_loop_denied`. Invalid regex returns `error: invalid until pattern: ...`. |
| `kill` | `session` | `{ sessionId, status, ok }`; `ok: false` with `status: "missing"` for unknown/cross-org; killing a user-opened session terminates the user shell (prefer write 0x03 to stop just the foreground command). |
| `list` | none | `{ sessions: [{ sessionId, name?, title, status, mode, origin, target, createdAt }] }` for the org, including user-opened sessions (`origin: "user"`); repeated unchanged listings while a job runs return `poll_loop_denied`. |

## `hosts_list`

Group none; operations `read`; side effect `read`; default gate `allow`; policy key `tool:hosts_list`. Input: none. Returns `{ hosts: [{ name, host, port, username, state, fleetNode }] }` for registered SSH hosts. `name` is the exact connection name to use as `target: { kind: "ssh", host: "<name>" }` or `host` in forward/copy tools. Empty means no hosts are registered (owner manages them in Settings → Hosts). An SSH source on a non-fleet host supports only files and terminal, not git, LSP, knowledge or agent runs.

## `port_forward`

Group `core`; operations `process`; side effect `write`; default gate `ask`; policy key `tool:port_forward`. Input: `mode` (`local` −L, `remote` −R, `dynamic` −D), `spec` (SSH forward spec like `"18080:localhost:80"`), `target` (SSH target with `host`). Gate: `sshAskGate` on the target host. Starts an SSH forward as a background job with a startup probe of roughly 2 seconds. Returns `{ sessionId, status: "running", spec, outputFile? }` while the tunnel stays up, or `{ sessionId, status: "failed", exitCode, tail, spec, outputFile?, error }` if SSH exits during the probe. Full output streams to `outputFile`; exit reports into the thread when available.

## `remote_copy`

Group `core`; operations `process`; side effect `write`; default gate `ask`; policy key `tool:remote_copy`. Input: `direction` (`push` local→remote or `pull` remote→local), `local_path` (relative to run workdir or absolute inside allowed roots), `remote_path` (remote destination directory for push, source directory for pull), `host` (registered Harnesys host name preferred, or raw hostname/IP), optional `user`, `port`. Gate combines the SSH host check with the file access gate on `local_path` (`read` for push, `edit` for pull). Push accepts a file (lands at `remote_path/<basename>`) or directory (contents sent into `remote_path`); pull requires a directory target or a missing path to create and extracts into it. Copies via a tar pipe as a background job. Returns `{ sessionId, status: "completed" | "failed", exitCode, tail, outputFile?, error? }` if it settles within roughly 2 seconds, otherwise `{ sessionId, status: "running", outputFile? }` and reports exit into the thread when wired. Local path errors: `local path not found: ...`, `remote_copy pull requires a directory target: ...`.
