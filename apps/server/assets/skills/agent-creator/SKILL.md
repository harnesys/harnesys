---
name: agent-creator
description: Create and delegate to agents correctly - agents_create, agents_create_subagent, agents_spawn, agents_handoff, agents_get/agent_change_set/agent_change_revert; tools allowlist, budget, permissions, graphs, and why delegate calls fail
when_to_use: "Before calling agents_create or agents_create_subagent, before any non-trivial agents_spawn, and before changing your own capabilities: choosing create vs spawn vs handoff, writing tools/budget/permissions, custom graphs, diagnosing denied or failed children"
---

# Agent Creator

Build agents and delegate work to them without trial and error. Every rule below is host behavior: violations are rejected at call time or fail the child run.

Workspace-level concerns (schedules, memory roots, project layout) are covered by `workspace-ops`. This skill is the agent definition view.

## 1. Choose the mechanism first

| Goal | Tool |
|---|---|
| An agent that already exists can do it | `agents_spawn` it (see §5) |
| A reusable one-shot worker under you | `agents_create_subagent`, then `agents_spawn` |
| A missing durable specialist (own threads, visible to the user) | `agents_create` |
| A top-level thread should be owned by another top-level agent | `agents_handoff` |

Hard rules:

- Call `agents_list` before creating. It returns `{ agents, subagents }`: top-level org agents and your own subagents; other agents' subagents are hidden by default (`scope: "org"` loads top-level only, `scope: "subagents"` your own only, `scope: "all"` explicitly adds other agents' subagents under `otherSubagents`). Default rows omit instructions; full instructions come when a filter isolates one agent or with `verbose: true`. Rows show the `tools` allowlist, `skills`, `mcpServers`, and the derived `model`. Creating a duplicate name fails (`agent name taken in org: X`).
- `agents_create` and `agents_create_subagent` require `tools`: exact tool names from `tools_catalog`, normally 2-5 (see §3); the host resolves every listed name to what grants it.
- Delegates (children) can never get tools from the `agents` pack/group: `tool "X" is forbidden for subagents (nesting ban)`. That includes `agents_*`, `modes_*`, `mode_presets_*`, `tools_catalog` and `agent_change_*`. Children cannot spawn (a nested `agents_spawn` fails with `spawn is not allowed in a sandboxed run`).
- `agents_handoff` only accepts top-level agents; handing off to a delegate is rejected.
- `agents_update` is org-wide by default — any agent, top-level or delegate; only the owner's `ownDelegatesOnly` setting narrows it to delegates you created (the Coder preset runs narrowed, Genie does not). `agents_delete` is always own-delegates-only. Top-level agents are also managed in the project UI. `agents_update` patches name, role, instructions, model (rewrites the graph default node), status, executionProfileId, hooks, config, permissions (graph and *Json escapes stay owner-only); a permissions change always asks the user for approval; pass rights via `permissions`, not via `config`. Capability fields — tools, budget, skills, defaultModeId, mcpServers, enabledPlugins, sharedSourceIds, sourceLevels, secretNames — are rejected here and must go through `agent_change_set`; parentId and budgetUsdDaily are owner settings in the project UI. `agent_change_set` on your own agent requires self-administration enabled in your settings; changing another agent needs that agent's owner approval.

## 2. Anatomy of a created agent

`agents_create` and `agents_create_subagent` share most fields. Required: `name`, `role`, `instructions`, `tools`.

| Field | Notes |
|---|---|
| `instructions` | System prompt. The only prompt; it is registered as prompt key `main`. Write it self-contained (see §8). |
| `tools` | Required allowlist of exact tool names from `tools_catalog`, normally 2-5. The host resolves each name to what grants it. Core tools and core services (`load_tools`, `load_skill`, `Skill`) stay when `core` is on, except interactive tools the sandbox removes. |
| `skills` | Registry skill names to attach (`search_skills` to browse). A name that does not exist does not fail creation; it simply never loads. Before configuring: confirm the skill is installed (visible in the registry) **and** grant it here — installing alone never gives an agent access. |
| `mcpServers` | MCP server ids; tools arrive only for listed servers and only when named in `tools`. |
| `model` | `{ provider, model, effort?, generation? }`. Must match the provider catalog (`model not found: provider/model` otherwise). Seeds every `llm:generate`/`control:route` node that has no model; it does not override explicit node models or the `control:route` `"org-decision"` sentinel. Omitted: the project default model seeds missing nodes. There is no creator-model inheritance. |
| `budget` | See §4. Omitted: the host stores `{ maxSteps: 50, policy: "ask" }` for a top-level agent; for `agents_create_subagent` the policy is forced to `"error"` (a delegate has no user to answer an `ask`). |
| `permissions` | Gate map; both create tools accept it, and a permissions change always requires user approval (see §6). |
| `graph` | Optional custom graph (see §7). Omit for the default ReAct loop. |
| `color` | Optional avatar color shown in the user interface. One of the UI palette names: `red`, `orange`, `yellow`, `green`, `blue`, `purple`, `magenta`, `cyan`, `pink`. Hex is rejected for agents — pick a palette name so the avatar renders correctly. |

Differences:

- `agents_create` makes a top-level agent (level `top`, own threads, sidebar-visible).
- `agents_create_subagent` sets `parentId` to you (level `delegate`): spawn-only target, cannot ask the user, permissions are capped by yours.
- Custom graphs via tools reference `prompt: "main"` only; `state.initial` and `reducers` cannot be passed through `agents_create`/`agents_create_subagent`.

## 3. The tools allowlist

Agents are created with exact `tools` names from `tools_catalog`. The required `tools` array is the whole grant: `tools_catalog` lists every name this deployment wires up, the host resolves each listed name to what grants it, and `agents_create` also enables `core` (`agents_create_subagent` does not auto-add `core`). Core tools and core service tools (`load_tools`, `load_skill`, `Skill`) stay when `core` is on, except interactive tools the sandbox removes. A name nothing grants fails the create with the nearest matches; host/MCP/core names outside the catalog are accepted and echoed in `unverifiedTools`. The tool catalog by group is maintained in one place: the `harnesys-system` skill, `references/tools.md` (load with `load_skill`); your own system prompt's Tools section always lists exactly what you have.

How the allowlist behaves:

- `tools: []` is a valid empty allowlist: no project or host tools, while core tools and core services (`load_tools`, `load_skill`, `Skill`) stay when `core` is on, except interactive tools the sandbox removes.
- `disallowedTools`, mode lists, permission denies, and the sandbox are applied before the allowlist; an allowlisted name still cannot beat them.
- Once `tools` is set, a later upgrade cannot add a tool through `agents_update`; add the name explicitly with `agent_change_set` (your own agent needs self-administration enabled; another agent needs its owner approval) or the project UI.

Gotchas that bite most often:

- Tool names, not group names: pass `"read_file"`, never `"files"`. Creating without `tools` fails (`tools is required: list the exact tool names this agent needs...`).
- Delegation tools are rejected for subagents.
- Give a delegate exactly the tools its bounded task needs; every extra tool is paid tokens on every step.

### When to grant the `workflows` pack

`workflow_*` tools are the agent surface for Harnesys Workflows (durable multi-step orchestrations:
agent steps, System One decision nodes, scripts, sandboxed transforms, branches, parallel/foreach/loop,
subflows, human gates).
Grant them only to an agent that should **author and/or operate** workflows, and attach the
`workflow-authoring` skill in `skills` so it can load the spec contract, patterns and templates.

- Authoring agent: `workflow_list`, `workflow_get`, `workflow_templates_list`,
  `workflow_template_instantiate`, `workflow_validate`, `workflow_create`, `workflow_update`,
  `workflow_publish` (+ `workflow_export`/`workflow_import`, `workflow_archive` when needed).
- Operator/runner agent: `workflow_list`, `workflow_get`, `workflow_run`, `workflow_status`,
  `workflow_events`, `workflow_control`, `workflow_step_retry` (+ `workflow_templates_list` to start
  from a template). Ask for explicit confirmation before a run whose preflight requires it; pass
  `confirm: true` to `workflow_run` only after the user agreed.
- Naming any `workflow_*` tool enables pack `workflows` automatically (source `pack:workflows` in
  `tools_catalog`). Prefer the 5-8 tools the role actually calls; each extra tool costs tokens.
- An agent used as a **step executor inside a workflow** does not need (and cannot use) any
  `workflow_*` tool: workflow agent steps always have pack `workflows`, `ask_user`, `map` and `wait`
  removed by the workflow step tool policy (`WORKFLOW_STEP_TOOL_POLICY`), even when granted.
  Delegation tools (`agents_spawn` and related `agents` tools) stay available when the agent has
  them; narrow them per node with the workflow node's `tools` field. Human input in a workflow
  comes only from a `human` node; do not grant workflow tools to executor agents.
- Triggering a published workflow on a schedule/webhook/event is an automation (`automation_*`,
  `targetKind: "workflow"`), not a `workflow_*` tool; see the `automations` skill.

### Composing the toolset (applies to `agents_create` team members and `agents_create_subagent` delegates alike)

1. Before creating, call `tools_catalog` — the default result is compact: `{ tools: [names] }`, paginated (`count`/`total`/`nextOffset`, `limit` up to 500). Pass `detail: true` for `{ name, description, sideEffect?, operations?, exposure?, source?, state?, group? }` rows; narrow with `query` (name/description substring), `exposure`, `state`, `source`, or `group`. `scope: "agent"` shows one agent's configured grants instead of the deployment view.
2. Build `tools` from that catalog. Read-only analyst: `tools: ["read_file", "list_dir", "grep", "glob"]`. A tool the role should never call: leave it out — the allowlist is exact, nothing else narrows it.
3. After a child settles, `agents_status` returns `toolUse: { total, used[], unused[] }` — the child's real tool footprint. If `unused` dominates (roughly more than half of `total`), recreate the agent with those tools trimmed; unused tools are paid tokens on every step and wrong-call bait.
4. `agent_change_set` replaces `tools` under the same exact-name rules: the allowlist cannot be cleared, unknown names fail with the nearest matches, and the target gains what each accepted name needs. `[]` is an explicit empty allowlist, not a return to full tool access. Your own agent needs self-administration enabled; another agent needs its owner approval; `agents_update` rejects `tools` with a pointer.

## 4. Budget

Fields: `maxSteps` (node executions; the start node counts and the last allowed step is reserved as the toolless closing call — below 3 a child never gets a tool turn, 3 buys exactly one), `maxTokens`, `deadlineMs`, `policy` (`ask` | `error`), plus tuning: `warnAtSteps` (default 3), `closeOnExhaustion`, `extendDefaultPct` (default 25). `agent_change_set` accepts this same budget shape, tuning fields included. Listings and create echoes return `model` derived from the graph default node as `{ provider, model, effort? }`, and `agents_update` accepts the same model object — copying a `model` value from `agents_list` straight into an update patch is valid; copy a `budget` only into `agent_change_set`.

- Any cycle in the graph requires `maxSteps` or `deadlineMs` (`graph has cycle but no budget.maxSteps/deadlineMs`). The default ReAct loop is cyclic.
- `policy: "ask"` means: when the budget runs out, the run pauses and asks the user to extend. Correct for top-level agents. A delegate has no user, so `ask` is unreachable for it; `agents_create_subagent` forces `policy: "error"` on an omitted or `ask` budget. A hard limit on a run dispatched from an issue card spends one final toolless step writing a closing report before settling `budget-exhausted`; the report reaches the card in the host notice and stays in the run's final answer.
- On budget exhaustion a sandboxed child gets a final toolless closing step: its result carries the closing report in `output`, `budget: { kind, limit, used, closingStep: true }` (`used` may exceed `limit` by that closing report step) and `error.code budget_exceeded`. If the child died before composing a report, `output` is null and `closingStep` is false — read `budget` and `output` together instead of treating the child as broken.
- Every spawned child must be capped explicitly: nothing is inherited from or split out of the parent's budget. Size each child to its task instead of guessing a share.

## 5. Spawning children (`agents_spawn`)

Call shape: `calls: [{ agentId, input, budget, permissions?, workspace, modeId?, sourcePaths?, sourceLevels? }]`, max 32 calls. Every child runs in background: the call returns immediately with the started children (`agentId`, `spawnId`) and any denied entries. There is no foreground/blocking mode and no way to wait on a background child; the sandboxed child itself has no `wait` either. When a child settles, its report enters your thread as a steering message and wakes a new run of yours. End your turn after spawning or continue independent work; never call `wait`, sleep or poll for a child — a parked run holds the report until the wait resolves. Collect full child output later with `agents_status` (`spawnId`, `output: true`). Spawn on a placed (fleet/worker) run is denied with an actionable error: delegation needs a thread run.

- `agentId` resolves as exact id, unique id prefix (8+ chars), or name. Unknown or ambiguous fails at call time with the roster listed: `unknown spawn target "X". Available agents: ...`.
- `input` is required: a plain string (wrapped into one user message) or `{ messages: [{ role: "user", content: "..." }] }`. Anything else is rejected: `input must be a string or { messages: [{ role, content }] }`.
- `budget` is required per call: `{ maxSteps?, maxTokens?, deadlineMs? }`, at least one limit. It is the child's full quota for the run — independent of the parent's budget and of sibling children; a missing limit is unlimited. `policy` in it is accepted and ignored. `maxTokens` sums every model call's full prompt (system prompt + tool schemas + history, including cache-read tokens) plus output; tool-heavy children can consume tens of thousands of tokens per call, so size it by expected calls × per-call context, not by output text size. Check the settled child's `budget` (`used`/`limit`) and `toolUse.unused` before re-spawning; trim tools and raise the cap rather than repeating the same budget.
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

Settled-child anatomy: the report and `agents_status` entry carry `{ agentId, spawnId, output, error?, blocked?, budget?, quota?, usage?, effects?, caps?, toolUse? }`. `quota` echoes the caps the child actually ran under; `output` is the child's last message; `blocked` lists denied tool calls (diagnose permission gaps from it; for `delegated_ask` it carries the tool and operation that hit the ask gate); `caps` lists capabilities hidden from the child at spawn time (interactive tools like wait/ask_user never exist for children; operations denied in the child's effective gate map) — write the child's brief without them, and do the blocked step yourself or via the user instead of asking the child to retry; `effects` is a compact journal of the write operations the child had already performed when it died — read it before re-spawning to avoid duplicating side effects (`{ entries: [{ tool, ok, note? }], omitted }`); `toolUse` reports `{ total, used[], unused[] }` of the child's offered tools — a large `unused` means the tool set is over-granted, trim it per §3.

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

## 7. Handoff and custom graphs

`agents_handoff({ agentId })` passes the current thread to another top-level agent: same run, message history preserved, the graph jumps to `control:handoff`, limits come from the target's stored budget, counters keep their values. Use it for ownership ("Coder owns this fix now"), not for parallel research (that is spawn).

The default graph the host stores when `graph` is omitted (you rarely need to write this by hand):

```json
{
  "nodes": {
    "start":   { "type": "core:start" },
    "think":   { "type": "llm:generate", "prompt": "main", "messages": "$state.messages" },
    "act":     { "type": "tool:call", "calls": "$output.toolCalls", "concurrency": "parallel" },
    "spawn":   { "type": "control:spawn", "calls": "$state.spawns" },
    "handoff": { "type": "control:handoff", "agentId": "$state.handoffAgentId", "input": "$input" },
    "end":     { "type": "core:end" }
  },
  "edges": [
    { "from": "start", "to": "think" },
    { "from": "think", "to": "act", "when": "$output.finishReason = \"tool-calls\"" },
    { "from": "think", "to": "end" },
    { "from": "act", "to": "spawn", "when": "exists($state.spawns) && length($state.spawns) > 0" },
    { "from": "act", "to": "handoff", "when": "exists($state.handoffAgentId)" },
    { "from": "act", "to": "think" },
    { "from": "spawn", "to": "handoff", "when": "exists($state.handoffAgentId)" },
    { "from": "spawn", "to": "think" },
    { "from": "handoff", "to": "end" }
  ]
}
```

Write a custom graph only for shapes the loop cannot express (forced pipelines, fixed tool calls, conditional exits). Node types: `core:start`, `core:end` (optional `output` expr), `llm:generate` (`prompt`, optional `messages` as `$state.*`, required `model`, `tools`, `output` JSON schema), `control:route` (routes; `model` is a model ref or `"org-decision"` for the org System One decision model, optional `onError: "default"` to skip routing via the default edge when the route model is unavailable or fails), `tool:call` (fixed `name`+`args` XOR batch `calls`+`concurrency`, optional `approve`), `control:assign` (`patch`), `control:goto`, `control:spawn`, `control:map`, `control:handoff`, `control:wait`, `control:interrupt`, `control:yield`. A `control:map` body is text-only: it runs one model call per item with no tool registry, so keep the body to `llm:generate` (set `tools: []`) plus `control:yield`; a tool call fails that item.

Validation you must satisfy (errors otherwise):

- Exactly one `core:start`; at least one `core:end`.
- Every node except `core:end` / `control:goto` / `control:yield` needs an outgoing edge.
- From any node with conditional (`when`) edges there must be exactly one default (no `when`) edge and it must be listed last.
- Cycles require `budget.maxSteps` or `deadlineMs`.
- `barrier.policy` must be `"all"` (enforced on `tool:call` batches at validation and on `control:map` at run); `onTimeout` requires `timeoutMs` (`control:map` — a `control:spawn` node carries just `type` and `calls`; removed spawn fields are stripped at compile with a visible diagnostic).
- `llm:generate.prompt` must exist in prompts; via tools that is always `"main"`. `messages` must be a `$state.*` path.
- `control:spawn` inside a sandboxed definition is rejected at run start (`spawn_in_sandbox`).
- Warnings (not fatal): unreachable nodes, non-static parallel spawn targets.

Expression language in `when`/`patch`/`args`: paths (`$input.x`, `$state.x`, `$output.x`, `$resume.x`), literals, `!`, `&&`, `||`, `=`, `==`, `!=`, `>`, `<`, `>=`, `<=`, parentheses, `exists($path)`, `length($path)`. There is NO arithmetic: `"$state.attempts + 1"` fails to parse. Reserved output keys to avoid: `input`, `state`, `output`, `resume`, `messages`, `toolCalls`, `finishReason`, `text`.

Example: a fixed pipeline (no loop, so no budget required, though you should still set one):

```json
{
  "nodes": {
    "start": { "type": "core:start" },
    "plan":  { "type": "llm:generate", "prompt": "main" },
    "save":  { "type": "tool:call", "name": "memory_write",
               "args": { "text": "$output.text", "scope": "long", "key": "digest" } },
    "end":   { "type": "core:end", "output": "$output.text" }
  },
  "edges": [
    { "from": "start", "to": "plan" },
    { "from": "plan", "to": "save" },
    { "from": "save", "to": "end" }
  ]
}
```

## 8. Instructions that work

A delegate sees only its `instructions` and the spawn input. Both must carry everything:

- Role and the single bounded job. No open-ended mandates.
- The runtime loop contract: think/act; a reply without tool calls ends the run and its text is the result the parent receives.
- Tool etiquette: read before write, which tools it has, what to do when a tool denies (report, never retry blindly).
- Output format the parent can parse (e.g. "last message: FINDINGS: ... / BLOCKERS: ...").
- Budget awareness: when the budget note shows few steps left, close with an honest partial report.

Reference preset format lives in `apps/server/assets/presets/agents/<slug>/preset.json` (`harnesys.agent-preset` manifest with `agent.instructions`, config and optional `skills/`). The shipped example is `genie/preset.json`. Copy the instruction structure: title, method, runtime loop, tool etiquette, budget.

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

## 11. Hooks

`hooks` is an array of up to 50 entries `{ event, matcher?, handler, enabled?, timeoutS? }` (plus an optional stable `id`, unique across the agent's hooks, derived as `agent:event:index` when omitted). `agents_create` and `agents_create_subagent` accept it at creation with the same schema as `agents_update`. Every update replaces the whole stored hooks array; it is not merged. A hook's handler verdict can block an event, rewrite a tool call's input or output, inject context, or stop the run. Handlers are permission-gated at run time: `command` needs `process: allow`, `http` needs `network`, `mcp_tool` needs `mcp`, `agent` needs `agents`, `prompt` needs none — a hook whose gate is `ask` or `deny` is dropped silently. `agents_list` returns `hooks` when set and `agents_update` edits them; the WebUI agent editor is the owner-facing view.

- `event` — one of the 19 fired names: `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Stop`, `SubagentStart`, `SubagentStop`, `PreCompact`, `PostCompact`, `Notification`, `PermissionRequest`, `PermissionDenied`, `PreModelCall`, `PostModelCall`, `NodeStart`, `NodeEnd`. Other lifecycle names exist in the spec but are unsupported and rejected.
- `matcher` — narrows by the event's subject: tool name (`PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `PermissionRequest`, `PermissionDenied`), session source `startup|resume|clear|compact|fork` (`SessionStart`), end reason (`SessionEnd`), subagent type (`SubagentStart`, `SubagentStop`), compaction trigger `manual|auto` (`PreCompact`, `PostCompact`), notification type (`Notification`), model name (`PreModelCall`, `PostModelCall`), node type (`NodeStart`, `NodeEnd`). Omitted, empty or `*` matches all; `a,b` or `a|b` lists exact terms; anything else is treated as a regex. Events without a subject (`UserPromptSubmit`, `Stop`) reject a matcher.
- `handler` — exactly one of:

| type | fields | runs |
|---|---|---|
| `command` | `{ command, args?, shell?: 'bash'\|'powershell', timeoutS?, async?, env? }` | local process; payload JSON on stdin, exit code + stdout parsed as the verdict; with `args` the command is an executable path and `args` the argv — a full shell line requires `shell: 'bash' \| 'powershell'`; `async` is fire-and-forget, never gates |
| `http` | `{ url, headers?, timeoutS? }` | POSTs the payload JSON; response body must be a JSON-object verdict |
| `mcp_tool` | `{ server, tool, input?, timeoutS? }` | tool on one of the agent's MCP servers; `input` values may embed `${path}` placeholders resolved from the payload |
| `prompt` | `{ prompt, model?, timeoutS? }` | one decision model call; `$ARGUMENTS` is replaced with the payload JSON; `{ ok: false, reason }` blocks, `{ ok: true }` passes |
| `agent` | `{ agentId?, prompt, model?, timeoutS? }` | another agent runs `prompt` as its task (`$ARGUMENTS` = payload JSON); `{ ok: false, reason }` blocks, a non-JSON answer is injected as context; `agentId` cannot be this agent |

- `enabled` — `false` stores the hook without running it (default `true`).
- `timeoutS` — hook-level seconds (1–600) applied when the host tests the hook; live runs use `handler.timeoutS` or the built-in per-event default.

Blocking applies where the event gates: `PreToolUse`, `PermissionRequest` and `PreModelCall` can be blocked; input rewrite on `PreToolUse`, output rewrite on `PostToolUse` / `PostToolUseFailure`; context injection on `SessionStart`, `UserPromptSubmit`, `SubagentStart`; run stop on `Stop` and `SubagentStop`. A `PermissionRequest` hook that blocks denies the call without asking the user (runtime.md 'Why a tool call "was denied"' cause 4).

**Waking other agents.** An `agent` handler (`{ type: 'agent', agentId, prompt }`) on the hooked event (e.g. `PostToolUse`, `Stop`, `PostToolUseFailure`) makes the host delegate a run to that agent with the event payload folded into the prompt (`$ARGUMENTS`). The woken agent runs as a one-shot delegate: no interactive user, budget-capped, permissions intersected with the parent's. Use it for verification gates, side-processing and alert pipelines. Handler gating: `command`→`process`, `http`→`network`, `mcp_tool`→`mcp`, `agent`→`agents`; an `ask`/`deny` gate drops the hook silently.

## 12. Self-administration (`agents_get`, `agent_change_set`, `agent_change_revert`)

- `agents_get` with no id returns your own exact capability view: tool grants with exposure/gate/source/state, effective mode, permissions, skills, budget, shared sources/levels, and verification issues. Use `sections[]` to return only what you need and `grantsQuery/grantsState/grantsExposure/grantsSource/grantsGroup/grantsSort/grantsLimit/grantsOffset` to filter, sort and page grants (response adds grantsTotal/grantsCount/grantsOffset/grantsLimit/grantsNextOffset). Use it before changing anything.
- `agent_change_set { agentId, changes, reason }` is the only path for tools, exposure, budget, skills, permissions, modeId, modes, MCP servers, plugins, shared sources/levels, and secret names. `modes` replaces the agent-local mode list (each mode needs `id` and `name`, optional description/instructions/skills/tools/permissions/exposure/exposureDefault; null clears); removing the current default local mode requires `modeId: null` or another mode in the same change. Self changes require self-administration enabled in your own settings; changing another agent needs that agent's owner approval. A self change that only narrows is written to the stored config at once, and so is an exact undo of your own most recent self-applied change; any other expansion creates one owner approval. No change affects the current run: `effectiveFrom` is `next-run` once applied, `after-approval` while pending, and a pending approval wakes the requesting thread with the outcome when the owner decides. Cross-agent changes always require approval.
- `agent_change_revert { changeId }` restores the exact before-state of an applied change without a new approval. It refuses when the agent changed since; deletes are not revertible. The restore does not affect the current run; it takes effect from the next run (`effectiveFrom: next-run`).
- `agents_update` no longer changes capability fields; it rejects them with a pointer here. Owner UI settings remain the break-glass path.
