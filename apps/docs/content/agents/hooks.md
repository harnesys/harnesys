---
title: "Agent hooks"
order: 11
description: "Lifecycle hooks on an agent: supported events, handlers, matchers, permissions, verdicts, timeouts, dry-run testing, and run logs."
---

## Lifecycle events

Hooks are stored on the agent record in `hooks` (an array of at most 50 entries). Each hook names one of 19 supported events. The event list is closed: unsupported names are rejected with `unsupported hook event`.

| Event | Phase | Fires | Matcher subject | Can block / ask / context / stop |
| --- | --- | --- | --- | --- |
| `SessionStart` | Session | When a run session opens, before the first model call | session source (`startup`, `resume`, `clear`, `compact`, `fork`) | context |
| `SessionEnd` | Session | When the run session closes | session end reason | — |
| `UserPromptSubmit` | Prompt | When the user prompt is sent | none (matcher rejected) | context |
| `PreToolUse` | Tool | Before a tool executes | tool name | block, ask, update input |
| `PostToolUse` | Tool | After a tool succeeded | tool name | update output |
| `PostToolUseFailure` | Tool | After a tool failed | tool name | update output / replace error |
| `PostToolBatch` | Tool | After a batch of tool calls finished | tool name | — |
| `PermissionRequest` | Tool | When a tool asks for permission | tool name | block |
| `PermissionDenied` | Tool | When a tool call was denied by permissions | tool name | — |
| `Stop` | Session | When the agent tries to finish | none (matcher rejected) | block, stop |
| `SubagentStart` | Agent | When this agent spawns a subagent | subagent type | context |
| `SubagentStop` | Agent | When a spawned subagent finished | subagent type | block, stop |
| `PreCompact` | Compaction | Before history is compacted | compaction trigger (`manual`, `auto`) | — |
| `PostCompact` | Compaction | After history was compacted | compaction trigger (`manual`, `auto`) | — |
| `Notification` | Session | When the agent emits a notification | notification type | — |
| `PreModelCall` | Model | Before the model is called | model name | block |
| `PostModelCall` | Model | After the model answered | model name | — |
| `NodeStart` | Session | When a graph node starts executing | node type | — |
| `NodeEnd` | Session | When a graph node finished executing | node type | — |

The UI groups events by phase label: Session, Prompt, Tools, Model, Subagents, Compaction. `Notification` belongs to the Session phase label. Plugin hooks can also bind to these events.

## Hook types and config

Each hook has this shape:

```json
{
  "id": "optional-stable-id",
  "event": "PreToolUse",
  "matcher": "Bash",
  "handler": { "type": "command", "command": "./scripts/check.sh", "shell": "bash" },
  "enabled": true,
  "timeoutS": 30
}
```

- `id` — optional; if omitted, the runtime derives `agent:event:index`. Duplicate ids are rejected (`duplicate hook id`).
- `matcher` — optional and only valid on events with a matcher subject (`matcher does not apply to event ...`). Omitted, empty, or `*` matches all. A value containing only letters, digits, `_`, `,`, `-`, `|`, and spaces is split on `,` or `|` and each term must equal the subject exactly; any other value is treated as a regular expression. A regex that fails to compile matches nothing.
- `enabled` — defaults to true; `false` stores the hook disabled.
- `timeoutS` — hook-level timeout in seconds, validated as an integer 1–600.

Handler types (UI labels in parentheses):

| Type | Fields | Required validation | Behavior |
| --- | --- | --- | --- |
| `command` (Run command) | `command`, `args?`, `shell?: "bash" \| "powershell"`, `timeoutS?`, `async?`, `env?` | `command` non-empty; env keys match `^[A-Z_][A-Z0-9_]*$` | Runs a local process with the event payload JSON on stdin. Without `args`, a shell syntax line needs `shell: "bash"` or `"powershell"`; with `args`, the command is an executable path and args are argv. `async: true` is fire-and-forget (never blocks the event; its effects are deferred). |
| `http` (Call url) | `url`, `headers?`, `timeoutS?` | `url` must be an `http` or `https` URL | POSTs the payload JSON; the response body must be a JSON object verdict. |
| `mcp_tool` (Call MCP tool) | `server`, `tool`, `input?`, `timeoutS?` | `server` must be in the agent's `mcpServers` (`mcp server is not connected to this agent ...`); `tool` non-empty | Calls a tool on one of the agent's MCP servers. String input values may embed `${dotted.path}` placeholders resolved from the event payload. |
| `prompt` (Ask the model) | `prompt`, `model?`, `timeoutS?` | `prompt` non-empty | Makes one decision model call with the prompt plus payload (`$ARGUMENTS` is replaced with the payload JSON if present). |
| `agent` (Delegate to agent) | `agentId?`, `prompt`, `model?`, `timeoutS?` | `agentId` required, cannot be this agent (`agent cannot delegate to itself`), must exist (including agents inside an imported bundle, remapped on import), `prompt` non-empty | Runs another agent with the prompt (payload folded in the same way). A JSON verdict `{ "ok": false, "reason": "..." }` blocks; a non-JSON answer is injected as context. |

The UI **From template** menu offers six starter hooks: **Ask before shell commands** (`PreToolUse` on `Bash`, command prints an `ask` permission decision JSON), **Block writes outside the repo** (`PreToolUse` on `Write|Edit`, command exits 2 with a reason), **Add context to every prompt** (`UserPromptSubmit`, prompt handler), **Run a check before the model answers** (`PreModelCall`, command script), **Notify a webhook on tool failure** (`PostToolUseFailure`, HTTP URL), and **Ask a reviewer agent before the run ends** (`Stop`, agent handler).

## Running hooks

For each run, hooks are resolved into bindings:

1. `enabled: false` hooks are dropped with reason `disabled`.
2. Handler gating checks the agent's tool permission map (`permissionsJson` / mode permissions):
   - `command` requires `tool:shell = Allow`
   - `http` requires `tool:fetch = Allow`
   - `mcp_tool` requires `tool:mcp = Allow`
   - `agent` requires `tool:agents_spawn = Allow`
   - `prompt` requires no policy key

   If the policy key is missing or set to `ask`/`deny`, the hook is dropped silently by the run; the Hooks pane marks it **blocked** with the reason `requires tool:shell = Allow (current: ask)`. The capability view reports such hooks as `denied-by-permission`.
3. Matching hooks run in parallel for an event. Synchronous handlers run first; when one produces a block effect, an abort signal is sent to its siblings. Async command hooks run in the background and their effects/context are drained into the next model step.

What a handler can return (the verdict protocol is compatible with Claude-style hook JSON; command stdout JSON, HTTP response body, and MCP tool response are parsed the same way):

- `decision: "block"` with `reason` → `block`;
- `continue: false` with optional `stopReason` → `stop`;
- `hookSpecificOutput` with `hookEventName` (required; missing name is ignored with a diagnostic) and:
  - `permissionDecision: "deny" | "ask" | "allow" | "defer"` — `ask` applies on `PreToolUse`; `deny` blocks; `allow` and `defer` pass;
  - `updatedInput` → `update_input` (used on `PreToolUse` to rewrite tool arguments);
  - `updatedToolOutput` → `update_output` (used on `PostToolUse` / `PostToolUseFailure`);
  - `additionalContext` → `context` (used on `SessionStart`, `UserPromptSubmit`, `SubagentStart`, and async/deferred effects);
- `sessionTitle` → renames the thread (truncated to 200 chars);
- `watchPaths` and `initialUserMessage` are ignored with `hook_invalid_output` warnings.

Command exit handling: exit code `2` produces a `block` effect using `decision: "block"` from JSON stdout or stderr as the reason. Exit code `0` with JSON stdout uses the JSON mapping above; with plain stdout text, `SessionStart` and `UserPromptSubmit` turn stdout into `context` text. Any other non-zero exit (or signal) becomes a `failed` diagnostic `hook_failed` with captured stdout/stderr.

`prompt` and `agent` handlers expect a JSON object: `{ "ok": true }` passes, `{ "ok": false, "reason": "..." }` blocks, `{ "impossible": true }` passes on prompt handlers. Missing `ok` or missing `reason` on `ok: false` is `hook_invalid_output`.

Effects are folded into one outcome per event: first block, joined contexts, first input/output update, ask (on `PreToolUse`), stop (on `Stop`/`SubagentStop`), and remind. Hooks do not alter transcript history except through their documented effects.

## Stop and SubagentStop blocks

On `Stop` and `SubagentStop` a `stop` effect terminates the run (or child) immediately and wins over `block` in the same outcome.

A `block { reason }` effect rejects completion instead of ending the run:

- While the retry counter is below the agent's `maxStopAttempts` (integer `>= 0`, default `3`; `0` disables retries), the counter increments and control returns to the last model node with a `user` message prefixed `[stop-hook]` that carries the reason and the remaining attempts. The message is stored in the run history and seen by the next model step. On `SubagentStop` the same message is added to the child history and the child resumes from its last model node; the counter is kept per spawn.
- When the limit is exhausted, the run finishes normally and the journal records a `hook.stop_exhausted` event (`run.notice` with code `hook.stop_exhausted`) carrying the last reason and attempt counts.
- The `Stop`/`SubagentStop` payload includes `stop_attempt` (the current attempt number, starting at `0`) so a hook can change behavior per attempt.
- Negative or non-integer `maxStopAttempts` values are rejected by config validation (`maxStopAttempts must be a non-negative integer`).

## Failures and timeouts

- **Timeouts.** Default per-event handler timeout when no `timeoutS` is set: `prompt` 30 s, `agent` 120 s, `UserPromptSubmit` 30 s for process/http/MCP, and 600 s for other events. Use hook-level `timeoutS` (1–600) or handler `timeoutS`. A timeout produces a `hook_timeout` diagnostic and status `timeout`; it does not throw into the run.
- **Runtime failures.** Spawn errors, non-2xx HTTP, non-JSON responses, MCP failures, and exceptions become `hook_failed` diagnostics. A hook that fails never crashes the run or its reporter; a failing run-log reporter is swallowed.
- **Statuses.** Recorded run statuses are `ok`, `blocked`, `failed`, `timeout`, `skipped`, `denied`. `denied` is used by the dry-run tester when the handler's required tool policy is not `Allow` (`hook_denied`).
- **Dry-run test.** Expanding a hook shows **Test run** with **Run hook**. The test validates the hook against the current agent's `mcpServers` and organization agent ids, builds a synthetic payload from the hook's event and matcher (no real run/thread ids), uses the agent's source root (or org workspace path) as cwd, and caps the run at 10 seconds. It returns status, duration, up to 4000 characters of output, effects, and diagnostics. Prompt and agent handlers use the agent's model unless a model is specified and record their model calls in usage.
- **Run log.** The Hooks pane shows **Last runs** (latest 10) with status chip, event, handler type, duration, and summary. The API accepts a limit of 1–100 (`limit default` from the store). Runs carry agent, hook, event, handler type, effects, optional run/thread ids, and timestamp.
- **Agent tools.** `agents_manage` action `update` and `agents_create` accept `hooks` and `maxStopAttempts`; every update replaces the whole stored hooks array (max 50), and invalid hooks are rejected with field paths. Imported presets remap `agent` handler references to new agent ids or drop the hook with a warning.

## Examples

Ask before a shell command using a hook command that prints a permission verdict:

```json
{
  "event": "PreToolUse",
  "matcher": "Bash",
  "handler": {
    "type": "command",
    "shell": "bash",
    "command": "echo '{\"reason\":\"Confirm this command before it runs?\",\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"ask\"}}'"
  }
}
```

Block writes using exit code 2:

```json
{
  "event": "PreToolUse",
  "matcher": "Write|Edit",
  "handler": {
    "type": "command",
    "shell": "bash",
    "command": "echo \"writes are blocked by the hook policy\" >&2; exit 2"
  }
}
```

Inject context on every prompt with a command handler (plain stdout on `UserPromptSubmit` becomes context):

```json
{
  "event": "UserPromptSubmit",
  "handler": {
    "type": "command",
    "shell": "bash",
    "command": "echo 'Remember to check the repository guidelines before editing.'"
  }
}
```

Note that `prompt` hook handlers must return a JSON verdict (`{ "ok": true }`); plain model text produces `hook_invalid_output`. An `agent` hook handler injects non-JSON text as context, so a reviewer agent can return either a plain review or `{ "ok": false, "reason": "..." }` to block.
