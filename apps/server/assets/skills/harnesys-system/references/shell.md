# Shell — commands, background jobs and remote targets

Load when calling `shell` or `shell_check`, choosing between `shell`, `shell_check` and `terminal`, handling a timeout handoff, reading or feeding a background job, or targeting an SSH host or container. The tool's own description and schema are the live contract; this reference holds the detailed behavior, formats and examples.

## Choosing the tool

- `shell` runs one shell command line in a fresh non-interactive shell in the run working directory (its absolute path is named by the `<working-directory>` context block), or controls a background job with `job_id` + `action` (`kill` | `write`). Self-sufficient: no other tool is needed to read, stop or feed a job.
- `shell_check` previews how a command would be gated for this agent without running it: parsed segments, nested payloads, argv suffixes, verdict (`allow` / `deny` / `ask`), matched pattern and reason. `deny` blocks; `allow` passes shell rules without extra shell policy approval; `ask` falls through to the shell tool policy gate (`tool:shell` or action override). Never spawns anything or requests approval.
- `terminal` manages persistent terminal sessions and REPLs (`spawn`, `write`, `read`, `kill`, `list`). Long interactive work belongs in `terminal` (action `spawn`), not in background-shell tricks.

## Input contract and validation

Provide exactly one of `command` or `job_id` + `action`, never both.

| Field | Type | Meaning |
|---|---|---|
| `command` | string | Shell command line to run. |
| `job_id` | string | Background job id returned by an earlier call; requires `action`. Only jobs of this organization are visible; another organization's id is treated as missing. |
| `action` | `"kill"` \| `"write"` | With `job_id`: `kill` stops the job (a finished job returns `ok:false` with its current status); `write` sends `data` to its stdin (or PTY). Required with `job_id`. |
| `data` | string | For `action:"write"`: raw data written to stdin. In a PTY, `0x03` = Ctrl+C and `0x04` = EOF. Required for `write`. |
| `timeout_ms` | integer ≥ 1 | Max wait in ms for a blocking command. Default is the pack's configured timeout (120000 ms by default); values are clamped to 600000 ms. Ignored for background jobs and job actions. |
| `run_in_background` | boolean | Start the command as a background job and return immediately. `timeout_ms` does not apply. For an interactive PTY combine with `open_in_terminal`, then use `action` `write`/`kill`. |
| `open_in_terminal` | boolean | Run the command in a PTY (login shell on Unix that sources login rc files, or the platform shell on Windows). The session appears in the user sidebar and is shared with the user. Not supported for container targets. |
| `target` | object | Where to run the command: omit or `{ "kind": "host" }` for the local machine, `{ "kind": "ssh", "host": "<name>", "user"?, "port"? }` for a remote host, or `{ "kind": "container", "containerId": "<id>" }` for a Docker container. `kind` is required. |

Validation errors (the tool throws or returns an error result instead of running):

- `shell requires command to run, or job_id with action "kill" | "write"` — no `command` and no job action.
- `provide either command or job_id, not both` — both `command` and `job_id` were sent.
- `job_id requires action "kill" or "write"` — `job_id` without `action`.
- `action requires job_id` — `action` without `job_id`.
- `unknown shell job action: <value>; valid actions: kill, write` — invalid `action`.
- `action "write" requires data` — `write` without `data`.
- `job is not running` — `write` to a finished job; `job stdin is not writable` when stdin cannot accept data.
- `unknown job: <id>` with `status:"missing"`, `ok:false` — unknown or cross-organization job.
- `background jobs are unavailable in this runtime` — `job_id` action when no job registry is wired.
- `shell background jobs unavailable: ProcessJobRegistry not wired` — background start when no job registry is wired.
- `container mode does not support open_in_terminal (host profile required)` — `open_in_terminal:true` with a container target; `jobId` is `""`.
- `container target requires containerId`, `ssh target requires host`, `unknown target kind "<value>", valid kinds: host | container | ssh` — invalid `target`.
- `shell aborted` — the run was aborted while a blocking command was running.

`kill` on an already finished job returns `{ jobId, status, ok:false }` with its current status. Jobs are scoped to the organization: an id from another organization behaves as unknown.

## Shell runtime (non-interactive)

- Each call starts a fresh non-interactive shell with `cwd` set to the run working directory (named by the `<working-directory>` context block). `cd`, exports, aliases and functions do not persist between calls, so do not prefix commands with `cd <dir>` or an absolute path prefix: run commands directly in that working directory.
- `exitCode` is the shell's exit status for the line (the last command run). There is no `set -e` by default: chain steps with `&&` (or start the command with `set -e`) so a failed step stops the chain. A bare `;` continues after failures, and anything after it (such as `; echo $?`) becomes the last command and therefore `exitCode`.
- Unix-like commands use the shell in `SHELL` from the run environment (the organization Toolchain Shell, for example bash or zsh), falling back to bash from `PATH` when `SHELL` is unset. Check `$0` and its version before using shell-specific syntax because bash 3/4/5 and zsh differ.
- Windows uses PowerShell (`pwsh` when available, else `powershell.exe`).
- Non-interactive calls load no login rc files or user aliases/functions; only the shell's own built-in aliases remain.
- Local host runs get the organization's effective Toolchain `PATH` and shell.
- Limit output inside commands (for example `... | tail -n 100`) to save calls and tokens.

## Targets

- **Local** — omit `target` or use `{ "kind": "host" }`. Runs on the local machine; the run's process target is used when `target` is omitted.
- **SSH** — `{ "kind": "ssh", "host": "<name>", "user"?, "port"? }`. Runs `/bin/sh -c` on the remote host in its default directory; local cwd/PATH/SHELL are not forwarded. File tools keep operating on the run host.
  - A registered Harnesys host name from `hosts_list` is matched exactly (after trimming whitespace) and reuses the saved connection, credentials and shared ControlMaster; `user` and `port` are ignored for a registered host.
  - An unknown name is attempted as an ad-hoc ssh destination and goes through the `ssh-host` approval rules.
  - `host` is required for `kind:"ssh"`.
- **Container** — `{ "kind": "container", "containerId": "<id>" }`. Runs `/bin/sh -c` inside the container with `cwd` set to the run directory and the container environment. `containerId` is required. PTY / `open_in_terminal` is not supported.

## PTY and `open_in_terminal`

- `open_in_terminal: true` sets PTY mode. On Unix it uses a login shell that sources login rc files (startup may be slower while it loads them); on Windows it uses the platform shell; on SSH it uses `ssh -tt` with remote `/bin/sh -c`.
- The session appears in the user sidebar and is shared with the user. It supports `job_id` actions `write` and `kill`; in a PTY, `0x03` sends Ctrl+C and `0x04` sends EOF.
- PTY output is merged into `stdout`, includes terminal echo of input, and uses CRLF line endings (`\r\n`).
- For an interactive PTY, pass `open_in_terminal: true` together with `run_in_background: true`, then feed input with `action:"write"` and stop it with `action:"kill"`. A container target cannot use `open_in_terminal`.

## Blocking, background and timeout handoff

- Blocking calls wait up to `timeout_ms` (default = configured pack timeout, clamped to 600000 ms; ignored for background jobs and job actions).
- With a job registry, a blocking command that exceeds `timeout_ms` is not killed: it moves to a background job and returns a handoff with `jobId` and `outputFile`. Without a job registry it is killed (the bare host runner errors with `shell timed out after <n>ms`).
- `run_in_background: true` returns immediately with `{ jobId, mode, status, title, outputFile }`; `outputFile` is readable while the job runs and `timeout_ms` does not apply.

Result shapes:

- Blocking: `{ exitCode, stdout, stderr, durationMs, truncated?, outputFile? }`.
- Background: `{ jobId, mode, status, title, outputFile }`.
- Timeout handoff: `{ kind: "handoff", jobId, mode, status: "running", outputFile, hint }`. The `hint` names the job and file and says not to start a duplicate.
- Kill: `{ jobId, status, ok, error? }`.
- Write: `{ jobId, ok, status, error? }`.
- Start failure: `{ jobId: "", error }`.

Background and handoff jobs report their exit, with an output tail, into this thread when exit reporting is wired: continue independent work or end the turn instead of polling. Stopping a job with `action:"kill"` does not send an exit report. Read a running job's `outputFile` with normal shell commands.

## Output contract and budget

- Output streams as plain text to `outputFile` (under the thread's `tool-outputs/` directory, or `.harnesys/job-outputs` when no thread directory exists). Stdout and stderr are both appended as received; relative ordering between the two streams is not guaranteed. The file is capped at 64 MiB, with a truncation marker when full.
- Inline `stdout`/`stderr` are separate previews sharing one tool-output budget (default 30000 characters total across both streams, counted on the serialized tool result and configurable per agent). Each preview keeps head and tail.
- When clipped, a blocking result sets `truncated: true` and includes `outputFile`, and the marker names the file. Read the rest with normal shell commands such as `tail` or `sed`.
- Blocking output within budget returns inline and omits `outputFile`; background and handoff results always include `outputFile`.
- PTY output is merged into `stdout` and includes input echo and CRLF line endings.
- `run_in_background` returns immediately and `outputFile` is readable while the job runs.

## Gating and paths

Commands are gated by the shell security rules but not path-restricted: stay inside allowed workspace paths and never use the shell to bypass a file-tool denial. Shell rules are available at agent and organization scope. Deny patterns (`blocklist`) and the shell floor match every argv suffix of each operator-split segment, so wrappers such as `sudo`, `env FOO=1`, `command`, `xargs` or a flag form `--flag=value` cannot hide a denied payload; `sh -c`, `bash -lc`, `eval`, `$()` and backticks are extracted before matching, and a dynamic command with no deny verdict falls through to the shell tool policy gate (`tool:shell` or action override). Use `shell_check` to preview the verdict without running the command.

## Examples

Blocking command with bounded output:

```json
{ "command": "bun test 2>&1 | tail -n 100" }
```

Background job, then read or stop it:

```json
{ "command": "npm run dev", "run_in_background": true }
```

Read `outputFile` with a normal shell call (or wait for the exit report), and stop it with:

```json
{ "job_id": "<jobId>", "action": "kill" }
```

Interactive PTY, then feed input and stop it:

```json
{ "command": "bash", "open_in_terminal": true, "run_in_background": true }
```

```json
{ "job_id": "<jobId>", "action": "write", "data": "ls\n" }
```

Long command with a bounded blocking wait:

```json
{ "command": "long-task", "timeout_ms": 60000 }
```

If it times out, the result is a handoff (`kind:"handoff"`, `jobId`, `outputFile`, `hint`): do not start a duplicate; read the file or kill the job.

Remote host and container targets:

```json
{ "command": "uptime", "target": { "kind": "ssh", "host": "rig" } }
```

```json
{ "command": "pwd", "target": { "kind": "container", "containerId": "dev" } }
```

Preview gating without running:

```json
{ "command": "git status && rm -rf /" }
```
