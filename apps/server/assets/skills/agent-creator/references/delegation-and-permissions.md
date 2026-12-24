# Agent Creator — Delegation, Permissions, Failures and Self-Administration

Reference for `agent-creator` §5, §6, §9, §10 and §12. Load before any non-trivial `agents_spawn`, when a child is denied or fails, or when changing your own or another agent's capabilities.

## 5. Spawning children (`agents_spawn`)

Call shape: `calls: [{ agentId, input, budget, permissions?, workspace, modeId?, sourcePaths?, sourceLevels? }]`, max 32 calls. Every child runs in background: the call returns immediately with the started children (`agentId`, `spawnId`) and any denied entries. There is no foreground/blocking mode and no way to wait on a background child; the sandboxed child itself has no `wait` either. When a child settles, its report enters your thread as a steering message and wakes a new run of yours. End your turn after spawning or continue independent work; never call `wait`, sleep or poll for a child — a parked run holds the report until the wait resolves. Collect full child output later with `agents_status` (`spawnId`, `output: true`). Spawn on a placed (fleet/worker) run is denied with an actionable error: delegation needs a thread run.

- `agentId` resolves as exact id, unique id prefix (8+ chars), or name. Unknown or ambiguous fails at call time with the roster listed: `unknown spawn target "X". Available agents: ...`.
- `input` is required: a plain string (wrapped into one user message) or `{ messages: [{ role: "user", content: "..." }] }`. Anything else is rejected: `input must be a string or { messages: [{ role, content }] }`.
- `budget` is required per call: `{ maxSteps?, maxTokens?, deadlineMs? }`, at least one limit, each a positive integer. It is the child's full quota for the run — independent of the parent's budget and of sibling children; a missing limit is unlimited. `policy` in it is accepted and ignored. `maxTokens` sums every model call's full prompt (system prompt + tool schemas + history, including cache-read tokens) plus output; every call pays the full prompt floor (~10-15k tokens for a tool-heavy child) and later calls resend prior tool outputs (30-70k tokens/call once skill references or catalog schemas enter history). Size it by expected calls × per-call context, not by output size, or omit `maxTokens` and cap with `maxSteps`/`deadlineMs`: `maxSteps: 60` with `maxTokens: 320000` (~5.3k/step) will die mid-task; 60 steps needs roughly 1M+ tokens if token-capped. Check the settled child's `budget` (`used`/`limit`) and `usage` (`steps`, `tokens`) and `toolUse.unused` before re-spawning; trim tools and raise the cap rather than repeating the same budget.
- `permissions` pre-approves gates for this child (see §6). Without a grant, a permission ask pauses the child and appears as an approval card in the owning thread; approve or deny resumes it, deny makes that call skip.
- `workspace` is required and narrows the child run root: `{kind:"source"|"worktree"|"folder", path, subpath?}` with an absolute path on this run host; inherited and thread locations are rejected. An exact source root resolves to that source; a path inside a source (outside any worktree) resolves to the source plus the relative subpath; a path inside a worktree resolves to the worktree plus the subpath; a path outside every source is a folder and must be an existing directory outside protected roots. The path must be readable by you and never grants more than you have; your primary is not an implicit allow root when an override is used, and container-isolated parents accept only overrides inside their mounted primary/thread directory.
- `sourcePaths` (optional) narrows which shared source roots the child gets, by absolute path on this run host; by default it inherits all of them with your access levels, and the child's own agent record can clip these grants, never add to them. A path inside a source resolves to that source root; a worktree path fails with `SOURCE_PATH_IS_WORKTREE`, an unknown path with `SOURCE_PATH_NOT_FOUND`, a path outside your sources with `spawn_sources_denied` (never silently dropped). `sourceLevels` maps those same absolute paths to `read`|`edit` and may only lower your level (higher fails `spawn_source_level_denied`); keys must be shared sources and, when `sourcePaths` is given, listed there.
- `modeId` picks an agent-local mode of the target or an org preset id for that child run; an unknown mode fails that call with `spawn_mode_missing`, and omitting it keeps the target default mode.
- A child can call only the tools listed in its own tools list plus its core services (`load_tools`/`load_skill`/`Skill`; on a placed or fleet run `load_tools` is always there and `load_skill`/`Skill` only with core) and parent-side MCP tools through its own `mcpServers`. Your tools are never inherited, and host run-context tools (e.g. `threads_history`) attach only to spawns from a main-thread run. A file-path ask is not a permission gate: the path must be inside the child's allowed roots — narrow or widen that with `sourcePaths`/`sourceLevels`, `workspace`, sharing the source or folder with the child, or a file access rule (`fs.read` alone does not grant it).
- One bad call never blocks its siblings: it fails alone with its error code and is reported as a settled child.
- The spawn tool result carries denials (`spawn_target_missing`, `spawn_budget_required` (no per-call budget), `spawn_budget_invalid`, `spawn_workspace_required`); a child that dies later settles with an error its report carries: `agent_invalid` (broken child definition), `sandbox_blocked`, `delegated_ask` (a permission ask had no live approval channel), `spawn_aborted` (stopped via `agents_stop` or the parent aborting it), `stopped_by_hook`, `provider_rate_limited` / `provider_unavailable` / `provider_unauthorized` / `provider_error`, `budget_exceeded`, or the raw run status. A provider 5xx or 429 is retried by the host automatically; a persistent `provider_unavailable` means re-spawn later or use another model.

A child run is sandboxed. What it can do: use its own `tools` allowlist, its `skills` and `mcpServers`, work inside the run root under its gate map, and return one final text report. It never inherits your tools. What it cannot do:

- `ask_user` and interactive approvals: a child cannot ask you directly. A permission `ask` pauses it and posts an approval card in the owning thread; a decision resumes it, and deny makes that call skip.
- `wait`, `map`, and other interactive tools; a child cannot park itself or fan out.
- Shared-state writes: `plan_save`, `plan_item_update`, `plan_delete`, `pin_set`, `pin_remove`.
- The entire `agents` pack/group (nesting ban): `agents_*`, `modes_*`, `mode_presets_*`, `tools_catalog`, `agent_change_*`; a child never spawns or manages modes/agents. The parent reads the roster and the child's `toolUse` through `agents_list` / `agents_status`.
- `control:spawn` / `control:interrupt` in its graph, and `agents_handoff`.
- File reads outside the run root without a pre-existing allow rule ask through the owning thread; edits outside allowed roots are denied outright.
- If a child still ends with `needs_input` its report carries `sandbox_blocked` (`spawn child ended with status needs_input`): you under-specified the task or the approval channel was unavailable.

Settled-child anatomy: the `agents_status` entry carries `{ agentId, spawnId, output, error?, blocked?, budget?, quota?, usage?, effects?, caps?, toolUse? }`, and the settle report text carries `error`, `blocked`, `caps`, `effects`, `toolUse`, `budget` (`kind`, `limit`, `used`, whether the closing report was composed), `usage` and the closing report when present. `quota` echoes the caps the child actually ran under; `output` is the child's last message; on `budget_exceeded` the report body also shows the budget line, `usage` and the closing report body; `blocked` lists denied tool calls (diagnose permission gaps from it; for `delegated_ask` it carries the tool and operation that hit the ask gate); `caps` lists capabilities hidden from the child at spawn time (interactive tools like wait/ask_user never exist for children; operations denied in the child's effective gate map) — write the child's brief without them, and do the blocked step yourself or via the user instead of asking the child to retry; `effects` is a compact journal of the write operations the child had already performed when it died — read it before re-spawning to avoid duplicating side effects (`{ entries: [{ tool, ok, note? }], omitted }`); `toolUse` reports `{ total, used[], unused[] }` of the child's offered tools — a large `unused` means the tool set is over-granted, trim it per §3.

Write input as a complete subcontract: goal, constraints, file paths, expected output format. The child sees nothing but its instructions and this input.

## 6. Permissions

Gates per operation: `allow`, `ask`, `deny`. Operations: `fs.read`, `fs.write`, `process`, `network`, `mcp`, `agents`.

Defaults: `fs.read: allow`; everything else `ask`. In a sandboxed child an `ask` gate pauses the child and posts an approval card in the owning thread; approve resumes it (scope `always` persists a rule for you, which the child inherits), deny makes the call skip.

Effective child rights at spawn:

```
base     = intersect(childDef.permissions ?? defaults, parentPermissions ?? defaults)
granted  = for each op in call.permissions:  parent says deny ? deny : call.permissions[op]
child    = granted ops override base, everything else stays base
```

Consequences:

- A grant lifts your own `ask` gate for the child: `permissions: { "fs.write": "allow" }` lets a files-capable delegate write.
- A grant never lifts an explicit `deny`. Read-only parents cannot delegate writes.
- Long-lived pre-approval belongs on the delegate definition (`agents_create_subagent` with `permissions`); one-off grants belong on the spawn call. Per-run grants win for that run.
- Gates are checked when the child calls a tool; the denial reason lands in the result's `blocked` list.

## 9. Failure playbook

| Error | Cause | Fix |
|---|---|---|
| `delegated_ask` | A permission ask had no live approval channel | Grant `permissions` in the spawn call or retry from a locally executed run |
| `denied in subagent context: X writes state shared...` | Child called a parent-only tool | Parent runs `plan_save` / `pin_set` / etc. itself; child returns data |
| `tool "X" is forbidden for subagents (nesting ban)` | A delegate lists any tool from the `agents` pack/group | Drop it; delegates never spawn, manage agents/modes or read the agent catalog |
| `tools is required: list the exact tool names...` | Create call omitted `tools` | Call `tools_catalog`, then pass 2-5 exact names |
| `unknown tool "X": it is not provided by any wired tool source...` | Typo or a tool not deployed | Call `tools_catalog` for exact names; use the nearest match it suggests |
| `spawn is not allowed in a sandboxed run` | A child tried `agents_spawn` | Fan out from the parent instead |
| `input must be a string or { messages: [...] }` | Bad spawn input shape | Pass a string or the messages array |
| `unknown spawn target "X"` | Wrong id/name | Resolve via `agents_list` (id, 8+ char prefix, or exact name) |
| `agent name taken in org: X` | Duplicate `agents_create` | Reuse the existing agent or rename |
| `Set a default model in Project Settings → Models...` | No project default and no explicit node model | Set the project default or pass `model: { provider, model }` |
| `model not found: p/m` | Model not in provider catalog | Use an existing provider/model pair |
| `agent graph has no model-bearing node to patch` | `agents_update` model patch hit a graph with no `llm:generate`/`control:route` node | Add a model node in the project UI |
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
4. If `manager_pulse` / `usage_report` are in your tool set, run them after fan-outs to confirm the runs and their cost; without them, read the settle reports and `agents_status` instead.

## 12. Self-administration (`agents_get`, `agent_change_set`, `agent_change_revert`)

- `agents_get` with no id returns your own exact capability view: tool grants with exposure/gate/source/state, effective mode, permissions, skills, budget, shared sources/levels, and verification issues. Use `sections[]` to return only what you need and `grantsQuery/grantsState/grantsExposure/grantsSource/grantsGroup/grantsSort/grantsLimit/grantsOffset` to filter, sort and page grants (response adds grantsTotal/grantsCount/grantsOffset/grantsLimit/grantsNextOffset). Use it before changing anything.
- `agent_change_set { agentId, changes, reason }` is the only path for tools, exposure, budget, skills, permissions, modeId, modes, MCP servers, plugins, shared sources/levels, and secret names. `modes` replaces the agent-local mode list (each mode needs `id` and `name`, optional description/instructions/skills/tools/permissions/exposure/exposureDefault; null clears); removing the current default local mode requires `modeId: null` or another mode in the same change. Self changes require self-administration enabled in your own settings; changing another agent needs that agent's owner approval. A self change that only narrows is written to the stored config at once, and so is an exact undo of your own most recent self-applied change; any other expansion creates one owner approval. No change affects the current run: `effectiveFrom` is `next-run` once applied, `after-approval` while pending, and a pending approval wakes the requesting thread with the outcome when the owner decides. Cross-agent changes always require approval.
- `agent_change_revert { changeId }` restores the exact before-state of an applied change without a new approval. It refuses when the agent changed since; deletes are not revertible. The restore does not affect the current run; it takes effect from the next run (`effectiveFrom: next-run`).
- `agents_update` no longer changes capability fields; it rejects them with a pointer here. Owner UI settings remain the break-glass path.
