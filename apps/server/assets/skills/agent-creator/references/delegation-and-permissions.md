# Agent Creator — Delegation, Permissions, Failures and Self-Administration

Reference for `agent-creator` §5, §6, §9, §10 and §12. Load before any non-trivial `agents_spawn`, when a child is denied or fails, or when changing your own or another agent's capabilities.

## 5. Spawning children (`agents_spawn`)

Call shape: `calls: [{ agentId, input, budget, permissions?, workspace, modeId?, sourcePaths?, sourceLevels? }]`, max 32 calls. Every child runs in background: the call returns immediately with the started children (`agentId`, `spawnId`) and any denied entries. There is no foreground/blocking mode and no way to wait on a background child; the sandboxed child itself has no `wait` either. When a child settles, its report enters your thread as a steering message and wakes a new run of yours. End your turn after spawning or continue independent work; never call `wait`, sleep or poll for a child — a parked run holds the report until the wait resolves. Collect full child output later with `agents_run` action `status` (`spawnId`, `output: true`). Spawn on a placed (fleet/worker) run is denied with an actionable error: delegation needs a thread run.

- `agentId` resolves as exact id, unique id prefix (8+ chars), or name. Unknown or ambiguous fails at call time with the roster listed: `unknown spawn target "X". Available agents: ...`.
- `input` is required: a plain string (wrapped into one user message) or `{ messages: [{ role: "user", content: "..." }] }`. Anything else is rejected: `input must be a string or { messages: [{ role, content }] }`.
- `budget` is required per call: `{ maxSteps }` only, a positive integer; `maxTokens` and `deadlineMs` are rejected with `spawn_budget_invalid`. `policy` in it is accepted and ignored. It caps the child independently of the parent's budget and of sibling children. Token and deadline caps remain user settings on the child agent definition; any limits configured there still apply, while the spawn call overrides only `maxSteps`. Size `maxSteps` by expected tool turns rather than guessing token budgets; step exhaustion still produces a toolless closing report. Check the settled child's `budget` (`used`/`limit`) and `usage` (`steps`, `tokens`) and `toolUse.unused` before re-spawning; trim tools and raise `maxSteps` rather than repeating the same budget.
- `permissions` pre-approves gates for this child (see §6). Without a grant, a permission ask pauses the child and appears as an approval card in the owning thread; approve or deny resumes it, deny makes that call skip.
- `workspace` is required and narrows the child run root: `{kind:"source"|"worktree"|"folder", path, subpath?}` with an absolute path on this run host; inherited and thread locations are rejected. An exact source root resolves to that source; a path inside a source (outside any worktree) resolves to the source plus the relative subpath; a path inside a worktree resolves to the worktree plus the subpath; a path outside every source is a folder and must be an existing directory outside protected roots. The path must be readable by you and never grants more than you have; your primary is not an implicit allow root when an override is used, and container-isolated parents accept only overrides inside their mounted primary/thread directory.
- `sourcePaths` (optional) narrows which shared source roots the child gets, by absolute path on this run host; by default it inherits all of them with your access levels, and the child's own agent record can clip these grants, never add to them. A path inside a source resolves to that source root; a worktree path fails with `SOURCE_PATH_IS_WORKTREE`, an unknown path with `SOURCE_PATH_NOT_FOUND`, a path outside your sources with `spawn_sources_denied` (never silently dropped). `sourceLevels` maps those same absolute paths to `read`|`edit` and may only lower your level (higher fails `spawn_source_level_denied`); keys must be shared sources and, when `sourcePaths` is given, listed there.
- `modeId` picks an agent-local mode of the target or an org preset id for that child run; an unknown mode fails that call with `spawn_mode_missing`, and omitting it keeps the target default mode.
- A child can call only the tools listed in its own tools list plus its core services (`load_tools`/`load_skill`/`Skill`; on a placed or fleet run `load_tools` is always there and `load_skill`/`Skill` only with core) and parent-side MCP tools through its own `mcpServers`. Your tools are never inherited, and host run-context tools (e.g. `threads_history`) attach only to spawns from a main-thread run. A file-path ask is not a permission gate: the path must be inside the child's allowed roots — narrow or widen that with `sourcePaths`/`sourceLevels`, `workspace`, sharing the source or folder with the child, or a file access rule (a `tool:read_file` allow policy alone does not grant it).
- One bad call never blocks its siblings: it fails alone with its error code and is reported as a settled child.
- The spawn tool result carries denials (`spawn_target_missing`, `spawn_budget_required` (no per-call budget), `spawn_budget_invalid`, `spawn_workspace_required`); a child that dies later settles with an error its report carries: `agent_invalid` (broken child definition), `sandbox_blocked`, `delegated_ask` (a permission ask had no live approval channel), `spawn_aborted` (stopped via `agents_run` action `stop` or the parent aborting it), `stopped_by_hook`, `provider_rate_limited` / `provider_unavailable` / `provider_unauthorized` / `provider_error`, `budget_exceeded`, or the raw run status. A provider 5xx or 429 is retried by the host automatically; a persistent `provider_unavailable` means re-spawn later or use another model.

A child run is sandboxed. What it can do: use its own `tools` allowlist, its `skills` and `mcpServers`, work inside the run root under its tool policy map, and return one final text report. It never inherits your tools. What it cannot do:

- `ask_user` and interactive approvals: a child cannot ask you directly. A permission `ask` pauses it and posts an approval card in the owning thread; a decision resumes it, and deny makes that call skip.
- `wait`, `map`, and other interactive tools; a child cannot park itself or fan out.
- Shared-state writes: `plan` actions `save`, `item_update`, `delete`; `pin` actions `set`, `remove`.
- The entire `agents` pack/group (nesting ban): `agents_*`, `modes`, `modes_list`, `mode_presets`, `tools_catalog`, `agent_change_*`; a child never spawns or manages modes/agents. The parent reads the roster and the child's `toolUse` through `agents_list` / `agents_run` action `status`.
- `control:spawn` / `control:interrupt` in its graph, and `agents_handoff`.
- File reads outside the run root without a pre-existing allow rule ask through the owning thread; edits outside allowed roots are denied outright.
- If a child still ends with `needs_input` its report carries `sandbox_blocked` (`spawn child ended with status needs_input`): you under-specified the task or the approval channel was unavailable.

Settled-child anatomy: the `agents_run` action `status` entry carries `{ agentId, spawnId, output, error?, blocked?, budget?, quota?, usage?, effects?, caps?, toolUse? }`, and the settle report text carries `error`, `blocked`, `caps`, `effects`, `toolUse`, `budget` (`kind`, `limit`, `used`, whether the closing report was composed), `usage` and the closing report when present. `quota` echoes the caps the child actually ran under; `output` is the child's last message; on `budget_exceeded` the report body also shows the budget line, `usage` and the closing report body; `blocked` lists denied tool calls (diagnose permission gaps from it; for `delegated_ask` it carries the tool and policy key that hit the ask gate); `caps` lists capabilities hidden from the child at spawn time (interactive tools like wait/ask_user never exist for children; tool policies denied in the child's effective policy map) — write the child's brief without them, and do the blocked step yourself or via the user instead of asking the child to retry; `effects` is a compact journal of the write operations the child had already performed when it died — read it before re-spawning to avoid duplicating side effects (`{ entries: [{ tool, ok, note? }], omitted }`); `toolUse` reports `{ total, used[], unused[] }` of the child's offered tools — a large `unused` means the tool set is over-granted, trim it per §3.

Write input as a complete subcontract: goal, constraints, file paths, expected output format. The child sees nothing but its instructions and this input.

## 6. Permissions

Policy keys: `tool:<toolName>` for every tool, and `tool:<toolName>:<action>` as a per-action override for tools with a flat `action` parameter. There are no operation keys (`fs.read`, `fs.write`, `process`, `network`, `mcp`, `agents` are rejected by validation; operation metadata stays technical).

Defaults come from tool metadata: read/pure tools `allow`, mutating tools `ask` (the catalog exposes `defaultGate`). In a sandboxed child an `ask` policy pauses the child and posts an approval card in the owning thread; approve resumes it (scope `always` persists a rule for you, which the child inherits), deny makes the call skip.

Tools with a flat `action` parameter (for example `terminal`, `sources`, `skills`, `mcp`, `dashboard`, `label`, `pin`, `memory_write`, `plan`, and dynamic free-form action tools such as `automation_action` with add-on ids like `status`, `test`, `rotate_secret`) also accept per-action keys `tool:<toolName>:<action>` in the same `permissions` map (stored in the agent's `config.permissionsJson`). An action override always beats the tool policy in both directions: `allow` can override a tool-level `deny` for that action, and `deny` blocks an allowed action. The Tools section of the project UI shows an Allow / Ask / Deny selector per tool and per static action; for dynamic action tools it lists the explicit keys from `permissions` and lets the owner add an action name (default gate `ask`). Unset actions fall back to the tool policy or derived default (the UI shows the derived default). Explicit `deny` blocks that call with `permission denied: <policy key>` and emits `PermissionDenied`; `ask` uses the approval gate with the key as its operation label; `allow` skips the permission ask for that call only, while hard gates (sandbox, file/shell rules and callGate deny, mode disables) still win. A child or spawn grant cannot loosen a parent `ask`/`deny` policy, and `ask` still becomes deny/skip in sandboxed spawn where no user can answer.

Effective child rights at spawn:

```
base     = intersect(childDef.permissions ?? {}, parentPermissions ?? {})
granted  = for each policy key in call.permissions:  parent says deny ? deny : call.permissions[key]
child    = granted keys override base, everything else stays base
```

Consequences:

- A grant lifts your own `ask` policy for the child: `permissions: { "tool:write_file": "allow" }` lets a files-capable delegate write.
- A grant never lifts an explicit `deny`. Read-only parents cannot delegate writes.
- Long-lived pre-approval belongs on the delegate definition (`agents_create` with `action: "subagent"` and `permissions`); one-off grants belong on the spawn call. Per-run grants win for that run.
- Gates are checked when the child calls a tool; the denial reason lands in the result's `blocked` list.

## 9. Failure playbook

| Error | Cause | Fix |
|---|---|---|
| `delegated_ask` | A permission ask had no live approval channel | Grant `permissions` in the spawn call or retry from a locally executed run |
| `denied in subagent context: X writes state shared...` | Child called a parent-only tool | Parent runs `plan` (action `save`/`item_update`/`delete`) / `pin` action `set` / etc. itself; child returns data |
| `tool "X" is forbidden for subagents (nesting ban)` | A delegate lists any tool from the `agents` pack/group | Drop it; delegates never spawn, manage agents/modes or read the agent catalog |
| `tools is required: list the exact tool names...` | Create call omitted `tools` | Call `tools_catalog`, then pass 2-5 exact names |
| `unknown tool "X": it is not provided by any wired tool source...` | Typo or a tool not deployed | Call `tools_catalog` for exact names; use the nearest match it suggests |
| `spawn is not allowed in a sandboxed run` | A child tried `agents_spawn` | Fan out from the parent instead |
| `input must be a string or { messages: [...] }` | Bad spawn input shape | Pass a string or the messages array |
| `unknown spawn target "X"` | Wrong id/name | Resolve via `agents_list` (id, 8+ char prefix, or exact name) |
| `agent name taken in org: X` | Duplicate `agents_create` | Reuse the existing agent or rename |
| `Set a default model in Project Settings → Models...` | No project default and no explicit node model | Set the project default or pass `model: { provider, model }` |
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
3. Read the spawn result for denied entries at call time, and every settle report when it arrives: `error`, `blocked`, `budget` - not just `output`.
4. If `manager_pulse` / `usage_report` are in your tool set, run them after fan-outs to confirm the runs and their cost; without them, read the settle reports and `agents_run` action `status` instead.

## 12. Self-administration (`agents_get`, `agent_change_set`, `agent_change_revert`)

- `agents_get` with no id returns your own exact capability view: tool grants with exposure/gate/source/state, effective mode, permissions, skills, budget, shared sources/levels, and verification issues. Use `sections[]` to return only what you need and `grantsQuery/grantsState/grantsExposure/grantsSource/grantsGroup/grantsSort/grantsLimit/grantsOffset` to filter, sort and page grants (response adds grantsTotal/grantsCount/grantsOffset/grantsLimit/grantsNextOffset). Use it before changing anything.
- `agent_change_set { agentId, changes, reason }` is the only path for tools, exposure, budget, skills, permissions, modeId, modes, MCP servers, plugins, shared sources/levels, and secret names. `agentId` is an exact id, a unique id prefix (8+ chars), or a name; `reason` is required (1..1000 chars); `changes` needs at least one field. List/object fields replace the stored value; omitted fields stay unchanged. `null` clears `tools`, `budget`, `modeId`, or `modes`; `changes.sharedSourceIds` is rejected with a pointer to `sharedSourcePaths`; unknown fields are rejected. Self changes require self-administration enabled in your own settings; changing another agent needs that agent's active owner approval. A self change that only narrows is written to the stored config at once, and so is an exact undo of your own most recent self-applied change; any other expansion or cross-agent change creates one pending owner approval. No change affects the current run: `effectiveFrom` is `next-run` once applied, `after-approval` while pending, and a pending approval wakes the requesting thread with the outcome when the owner decides. Cross-agent changes always require approval. The generic agents ask gate is skipped; a `deny` permission still blocks.

### `agent_change_set` fields

| Field | Value | Semantics and validation |
|---|---|---|
| `tools` | `string[] \| null` | Replacement allowlist of exact names from `tools_catalog`; `null` removes the allowlist, `[]` is an explicit empty allowlist, and the target gains what each accepted name needs. Unknown names fail with the nearest matches. |
| `exposure` | `{ default?: direct\|deferred, direct?: string[], deferred?: string[] }` | Exposure policy: `default` sets the agent default; `direct`/`deferred` map exact tool names to per-tool overrides. A tool cannot be both direct and deferred. |
| `budget` | object or `null` | Replacement run budget; `null` removes it. Fields: `maxSteps`, `maxTokens`, `deadlineMs` (integers ≥1), `policy` (`ask` \| `error`), plus tuning `warnAtSteps`, `closeOnExhaustion`, `extendDefaultPct`; at least one limit or policy. Unknown fields are rejected. |
| `skills` | `string[]` | Replacement list of org skill names granted to the agent. |
| `permissions` | `Record<string, allow\|ask\|deny>` | Replacement permission map: tool policies `tool:<toolName>` and per-action overrides `tool:<toolName>:<action>`; relaxations and removed restrictions count as capability escalation. |
| `modeId` | `string \| null` | Agent-local mode id or org preset id to bind as the default mode; `null` clears it. Unknown ids fail. |
| `modes` | mode array or `null` | Replacement agent-local mode list (max 20), `null` clears it. Each mode requires `id` (lowercase letters/digits/dash/underscore, max 48, `default` reserved) and `name` (1..80); optional `description` (≤200), `instructions` (≤6000), `skills` (≤32), `tools` (≤128 exact agent tools; `[]` = no project tools, omitted = all agent tools), `permissions` (`tool:<toolName>` and `tool:<toolName>:<action>` policies), `exposure` (per-tool direct/deferred), `exposureDefault` (`direct` \| `deferred`). Duplicate ids, unknown mode tools, and tools outside the agent allowlist are rejected. Removing the current default local mode requires `modeId: null` or another mode in the same change. |
| `mcpServers` | `string[]` | Replacement list of MCP server ids granted to the agent. |
| `enabledPlugins` | `Record<string, boolean>` | Replacement map of plugin id to enabled boolean. |
| `sharedSourcePaths` | `string[]` | Replacement source grants by absolute source root resolved on this run host. A worktree path fails with `SOURCE_PATH_IS_WORKTREE`; an unknown or unreadable path fails with `SOURCE_PATH_NOT_FOUND`. `capabilityDelta.sourcesAdded` and `diff` render paths. |
| `sourceLevels` | `Record<string, read\|edit>` | Per-source read/edit levels keyed by the same absolute source roots as `sharedSourcePaths`; relative keys fail with an explicit error. `sourceLevelsUpgraded` and `diff` render paths. |
| `secretNames` | `string[]` | Replacement list of secret names the agent may use. |

Return shape: `{ changeId, status: applied, effectiveFrom: next-run, note, capabilityDelta, diff }`. A pending owner approval parks the current run with no tool result (the turn ends there); the owner's decision starts a new run carrying the outcome and updated capabilities. Finish current-run work first, never poll, and never try to continue in the parked run. Read `agents_get` before and after to see the real capability delta.
- `agent_change_revert { changeId }` restores the exact before-state of an applied change without a new approval. It refuses when the agent changed since; deletes are not revertible. The restore does not affect the current run; it takes effect from the next run (`effectiveFrom: next-run`).
- `agents_manage` action `update` no longer changes capability fields; it rejects them with a pointer here. Owner UI settings remain the break-glass path.
