# Agent Creator — Delegation, Permissions, Failures and Self-Administration

Reference for `agent-creator` §5, §6, §9, §10 and §12. Load before any non-trivial `agents_spawn`, when a child is denied or fails, or when changing your own or another agent's capabilities.

## 5. Spawning children (`agents_spawn`)

`agents_spawn` runs another agent in its own hidden child thread with normal thread durability, recovery, restart and history. Actions:

- `spawn` `{ agentId, text, modeId? }`: starts the target agent in a new child thread with `text` as its first brief and returns `{ ok, threadId, runId, agentId, agentName }`. The child runs in the background. When the child thread goes quiet, its result is posted into your thread as a background steering message that wakes a new run; end your turn or continue independent work — never call `wait`, sleep or poll for a child.
- `send` `{ threadId, text }`: messages an existing child thread. If it is busy, the message steers the active run at its next safe point; if idle, it starts a new run with the full prior conversation. Returns `{ ok, threadId, runId }` or `{ ok, threadId, queued: true }`.
- `retry` `{ threadId, text }`: stops any active run in the child thread, drops pending queued messages, truncates the child history from its last non-background user message, replaces that message with `text` and starts a fresh run. Returns `{ ok, threadId, runId, replacedThreadSeq }`. Fails cleanly when the child thread has no user message to replace.
- `stop` `{ threadId }`: cancels the active run and drops pending queued messages; returns `{ ok, threadId, runId }`. Fails with `has no active run` when the child is idle.
- `history` `{ threadId, limit? }`: reads the child transcript (briefs, assistant text/reasoning, tool calls/outputs, results) for debugging; `limit` is 1..100 (default 20) and returns the newest messages plus `hasMore`.

Ownership and limits:

- `agentId` resolves from `agents_list` (exact id, unique 8+ char prefix, or name). Unknown targets fail with `unknown agent: "X"`.
- A target must be top-level or your own subagent (`parentId` equal to you); another agent's subagent is rejected.
- Only the thread that spawned a child thread can `send`, `retry`, `stop` or `history` it; other threads get `thread "X" is not a child thread of this thread`.
- The child runs the target agent's own stored definition, tools, permissions, skills and budget. The spawn call does not take per-call `budget`, `workspace`, `permissions` or `sourcePaths`/`sourceLevels`; configure those on the target agent (`agents_create`/`agent_change_set`). Subagent targets created with `agents_create` action `"subagent"` do not auto-add core and are forbidden from the `agents` pack/group (nesting ban).
- Child threads are hidden from the sidebar but are normal durable threads: users can open them from the active-subagent strip in the composer or the `Open subagent thread` button, and their runs survive restarts like any other thread.

## 6. Permissions

Policy keys: `tool:<toolName>` for every tool, and `tool:<toolName>:<action>` as a per-action override for tools with a flat `action` parameter. There are no operation keys (`fs.read`, `fs.write`, `process`, `network`, `mcp`, `agents` are rejected by validation; operation metadata stays technical).

Defaults come from tool metadata: read/pure tools `allow`, mutating tools `ask` (the catalog exposes `defaultGate`). In a sandboxed child an `ask` policy pauses the child and posts an approval card in the owning thread; approve resumes it (scope `always` persists a rule for you, which the child inherits), deny makes the call skip.

Tools with a flat `action` parameter (for example `terminal`, `sources`, `skills`, `mcp`, `dashboard`, `label`, `pin`, `memory_write`, `plan`, and dynamic free-form action tools such as `automation_action` with add-on ids like `status`, `test`, `rotate_secret`) also accept per-action keys `tool:<toolName>:<action>` in the same `permissions` map (stored in the agent's `config.permissionsJson`). An action override always beats the tool policy in both directions: `allow` can override a tool-level `deny` for that action, and `deny` blocks an allowed action. The Tools section of the project UI shows an Allow / Ask / Deny selector per tool and per static action; for dynamic action tools it lists the explicit keys from `permissions` and lets the owner add an action name (default gate `ask`). Unset actions fall back to the tool policy or derived default (the UI shows the derived default). Explicit `deny` blocks that call with `permission denied: <policy key>` and emits `PermissionDenied`; `ask` uses the approval gate with the key as its operation label; `allow` skips the permission ask for that call only, while hard gates (sandbox, file/shell rules and callGate deny, mode disables) still win. A subagent delegate definition created with `agents_create` action `"subagent"` has its permissions pre-approved and intersected with yours at creation; a child thread still cannot exceed the target agent's own permissions.

Guard rules (`guards`, config `guardsJson`, default empty) are a separate declarative layer on the agent definition: rules `{ id?, tool, path?, decision: "allow" | "deny", reason? }` are checked top to bottom before the tool gate, file access rules and permission policy, first match wins per call path. `tool` is a tool name or glob (`edit_file`, `edit_*`, `*`); `path` is a glob relative to the agent cwd or absolute, checked against every path argument (move source/destination, batch entries, symlink targets), and a rule with `path` never matches a tool without path arguments. `allow` before `deny` is a narrow exception; `allow` only lifts guard denials and never bypasses a permission `deny`, file access or sandbox, and there is no implicit grant. A deny returns a tool error `blocked by guard "<id or tool>": "<tool>" <path?> matches "<pattern>" — <reason>` and is recorded in denied calls. Validation rejects empty `tool`, invalid globs, unknown decisions, duplicate ids, `..` path segments and more than 100 rules with the exact field path. Set guards with `agents_create` or `agents_manage` action `update`; `agents_get` returns them under the `guards` section. Shell commands are not path-gated by guard rules.

Effective rights for child threads:

```
rights = target agent's own permissions (and mode/default grants)
```

Consequences:

- `agents_spawn` does not accept per-call permissions; change the target agent's grants with `agents_create` / `agent_change_set` or the project UI instead.
- Subagent definitions created with `agents_create` action `"subagent"` pre-approve their permissions and intersect them with the creator's grants at creation time; `ask` becomes deny for them because they have no interactive user.
- Top-level targets keep their own tools and permissions; they are not sandboxed by delegation.

## 9. Failure playbook

| Error | Cause | Fix |
|---|---|---|
| `unknown child thread: "X"` | Wrong or foreign child thread id | Use the `threadId` returned by `agents_spawn` spawn or its result report |
| `denied in subagent context: X writes state shared...` | Child called a parent-only tool | Parent runs `plan` (action `save`/`item_update`/`delete`) / `pin` action `set` / etc. itself; child returns data |
| `tool "X" is forbidden for subagents (nesting ban)` | A delegate lists any tool from the `agents` pack/group | Drop it; delegates never spawn, manage agents/modes or read the agent catalog |
| `tools is required: list the exact tool names...` | Create call omitted `tools` | Call `tools_catalog`, then pass 2-5 exact names |
| `unknown tool "X": it is not provided by any wired tool source...` | Typo or a tool not deployed | Call `tools_catalog` for exact names; use the nearest match it suggests |
| `thread "X" is not a child thread of this thread` | A different thread tried to manage this child | Only the spawning thread can send/retry/stop/read it |
| `text must be a non-empty string` | Missing spawn/send/retry text | Pass the brief or follow-up text |
| `unknown agent: "X"` | Wrong id/name | Resolve via `agents_list` (id, 8+ char prefix, or exact name) |
| `agent name taken in org: X` | Duplicate `agents_create` | Reuse the existing agent or rename |
| `Set a default model in Settings → Integrations → Providers...` | No project default and no explicit node model | Set the project default or pass `model: { provider, model }` |
| `model not found: p/m` | Model not in provider catalog | Use an existing provider/model pair |
| `agent graph has no model-bearing node to patch` | `agents_manage` action `update` model patch hit a graph with no `llm:generate`/`control:route` node | Add a model node in the project UI |
| `graph has cycle but no budget...` | Cyclic custom graph | Set `budget.maxSteps` or `deadlineMs` |
| `prompt "verify" not found` | Custom graph references another prompt | Only `"main"` exists via creation tools |
| `sandbox_blocked` / `needs_input` | Child tried to ask | Complete the input, grant permissions, set `policy: "error"` |
| `provider_unavailable` on a child | Transient provider 5xx | Host already retries (3s/8s/20s); re-spawn if persistent |
| `budget_exceeded` with `budget.closingStep: true` | Child ran out of budget, closing report composed | Not a crash: read its closing report in `output`, re-spawn for the remainder |
| `budget_exceeded` with `output: null`, `closingStep: false` | Child died before composing a report | Read `budget` and `output` together; re-spawn for the remainder |

## 10. Verify after creating or spawning

1. `agents_list` shows the agent with the intended `tools`, model object (`{ provider, model, effort? }`), and level in `agents` (top-level) or `subagents` (your own); rows omit instructions unless a filter isolates that single agent or `verbose: true` is passed.
2. Smoke-test a new delegate with a read-only task before giving it write grants.
3. Read the spawn result (`threadId`, `runId`) and every child-thread result report when it arrives; use `agents_spawn` action `"history"` to inspect the child transcript.
4. If `manager_pulse` / `usage_report` are in your tool set, run them after fan-outs to confirm the runs and their cost; without them, read the child-thread result reports instead.

## 12. Self-administration (`agents_get`, `agent_change_set`, `agent_change_revert`)

- `agents_get` with no id returns your own exact capability view: tool grants with exposure/gate/source/state, effective mode, permissions, guards, skills, budget, shared sources/levels, and verification issues. Use `sections[]` to return only what you need and `grantsQuery/grantsState/grantsExposure/grantsSource/grantsGroup/grantsSort/grantsLimit/grantsOffset` to filter, sort and page grants (response adds grantsTotal/grantsCount/grantsOffset/grantsLimit/grantsNextOffset). Use it before changing anything.
- `agent_change_set { agentId, changes, reason }` is the only path for tools, exposure, budget, skills, permissions, modeId, modes, MCP servers, plugins, shared sources/levels, and secret names. `agentId` is an exact id, a unique id prefix (8+ chars), or a name; `reason` is required (1..1000 chars); `changes` needs at least one field. List/object fields replace the stored value; omitted fields stay unchanged. `null` clears `tools`, `budget`, `modeId`, or `modes`; `changes.sharedSourceIds` is rejected with a pointer to `sharedSourcePaths`; unknown fields are rejected. Self changes require self-administration enabled in your own settings; changing another agent needs that agent's active owner approval. A self change that only narrows is written to the stored config at once, and so is an exact undo of your own most recent self-applied change; any other expansion or cross-agent change creates one pending owner approval. No change affects the current run: `effectiveFrom` is `next-run` once applied, `after-approval` while pending, and a pending approval wakes the requesting thread with the outcome when the owner decides. Cross-agent changes always require approval. The derived agents ask gate is skipped; explicit `tool:<name>`/`tool:<name>:<action>` ask policies still prompt, and a `deny` permission still blocks.

### `agent_change_set` fields

| Field | Value | Semantics and validation |
|---|---|---|
| `tools` | `string[] \| null` | Replacement allowlist of exact names from `tools_catalog`; `null` removes the allowlist, `[]` is an explicit empty allowlist, and the target gains what each accepted name needs. Unknown names fail with the nearest matches. |
| `exposure` | `{ default?: direct\|deferred, direct?: string[], deferred?: string[] }` | Exposure policy: `default` sets the agent default; `direct`/`deferred` map exact tool names to per-tool overrides. A tool cannot be both direct and deferred. |
| `budget` | object or `null` | Replacement run budget; `null` removes it. Fields: `maxSteps`, `maxTokens`, `deadlineMs` (integers ≥1), `policy` (`ask` \| `error`), plus tuning `warnAtSteps`, `closeOnExhaustion`, `extendDefaultPct`; at least one limit or policy. Unknown fields are rejected. |
| `skills` | `string[]` | Replacement list of org skill names recommended/sanctioned for the agent; under `restricted` skills policy this is also the allowlist, while `open` policy leaves every visible skill loadable. |
| `permissions` | `Record<string, allow\|ask\|deny>` | Replacement permission map: tool policies `tool:<toolName>` and per-action overrides `tool:<toolName>:<action>`; relaxations and removed restrictions count as capability escalation. |
| `modeId` | `string \| null` | Agent-local mode id or org preset id to bind as the default mode; `null` clears it. Unknown ids fail. |
| `modes` | mode array or `null` | Replacement agent-local mode list (max 20), `null` clears it. Each mode requires `id` (lowercase letters/digits/dash/underscore, max 48, `default` reserved) and `name` (1..80); optional `description` (≤200), `instructions` (≤6000), `skills` (≤32), `tools` (≤128 exact agent tools; `[]` = no project tools, omitted = all agent tools), `permissions` (`tool:<toolName>` and `tool:<toolName>:<action>` policies), `exposure` (per-tool direct/deferred), `exposureDefault` (`direct` \| `deferred`). Duplicate ids, unknown mode tools, and tools outside the agent allowlist are rejected. Removing the current default local mode requires `modeId: null` or another mode in the same change. |
| `mcpServers` | `string[]` | Replacement list of MCP server ids granted to the agent. |
| `enabledPlugins` | `Record<string, boolean>` | Replacement map of plugin id to enabled boolean. |
| `sharedSourcePaths` | `string[]` | Replacement source grants by absolute source root resolved on this run host. A worktree path fails with `SOURCE_PATH_IS_WORKTREE`; an unknown or unreadable path fails with `SOURCE_PATH_NOT_FOUND`. `capabilityDelta.sourcesAdded` and `diff` render paths. |
| `sourceLevels` | `Record<string, read\|edit>` | Per-source read/edit levels keyed by the same absolute source roots as `sharedSourcePaths`; relative keys fail with an explicit error. `sourceLevelsUpgraded` and `diff` render paths. |
| `secretNames` | `string[]` | Replacement list of secret names the agent may use. |

Guard rules are not a `agent_change_set` field: set them with `agents_create` or `agents_manage` action `update` (`guards` replaces the stored list wholesale, `[]` clears it), and read them with `agents_get` (`sections: ["guards"]` or the full details object).

Return shape: `{ changeId, status: applied, effectiveFrom: next-run, note, capabilityDelta, diff }`. A pending owner approval parks the current run with no tool result (the turn ends there); the owner's decision starts a new run carrying the outcome and updated capabilities. Finish current-run work first, never poll, and never try to continue in the parked run. Read `agents_get` before and after to see the real capability delta.
- `agent_change_revert { changeId }` restores the exact before-state of an applied change without a new approval. It refuses when the agent changed since; deletes are not revertible. The restore does not affect the current run; it takes effect from the next run (`effectiveFrom: next-run`).
- `agents_manage` action `update` no longer changes capability fields; it rejects them with a pointer here. Owner UI settings remain the break-glass path.
