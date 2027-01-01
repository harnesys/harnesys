---
name: agent-creator
description: Create and delegate to agents correctly - agents_create (action agent or subagent), agents_spawn, agents_handoff, agents_get/agent_change_set/agent_change_revert; tools allowlist, budget, permissions, graphs, and why delegate calls fail
when_to_use: "Before calling agents_create (action \"agent\" or \"subagent\"), before any non-trivial agents_spawn, and before changing your own capabilities: choosing create vs spawn vs handoff, writing tools/budget/permissions, custom graphs, diagnosing denied or failed children"
---

# Agent Creator

Build agents and delegate work to them without trial and error. Every rule below is host behavior: violations are rejected at call time or fail the child run.

Workspace-level concerns (schedules, memory roots, project layout) are covered by `workspace-ops`. This skill is the agent definition view.

## References

Load a reference with `load_skill` `{ "name": "agent-creator", "file": "references/<name>.md" }` only when the task needs it:

| File | Contents | Load when |
|---|---|---|
| `references/tools-and-definition.md` | §2 Anatomy of a created agent, §3 tools allowlist (workflows pack, composing the toolset), §8 Instructions that work and preset format | Defining an agent (`agents_create` action `agent`/`subagent`), choosing tools/skills/model/color/permissions, or writing delegate instructions |
| `references/delegation-and-permissions.md` | §5 Spawning children (`agents_spawn` actions, child-thread lifecycle, ownership and limits), §6 Permissions gate math, §9 Failure playbook, §10 Verify after creating or spawning, §12 Self-administration (`agents_get`/`agent_change_set`/`agent_change_revert`) | Before any non-trivial `agents_spawn`, when diagnosing denied or failed children, after creating/spawning, or when changing your own or another agent's capabilities |
| `references/graphs.md` | §7 Handoff, the default ReAct graph JSON, custom graph node types/validation/expressions and the fixed-pipeline example | Calling `agents_handoff`, editing `graph`, or authoring/validating a custom graph |

## 1. Choose the mechanism first

| Goal | Tool |
|---|---|
| An agent that already exists can do it | `agents_spawn` it (see §5) |
| A reusable one-shot worker under you | `agents_create` with `action: "subagent"`, then `agents_spawn` |
| A missing durable specialist (own threads, visible to the user) | `agents_create` with `action: "agent"` |
| A top-level thread should be owned by another top-level agent | `agents_handoff` |

Hard rules:

- Call `agents_list` before creating. It returns `{ agents, subagents }`: top-level org agents and your own subagents; other agents' subagents are hidden by default (`scope: "org"` loads top-level only, `scope: "subagents"` your own only, `scope: "all"` explicitly adds other agents' subagents under `otherSubagents`). Default rows omit instructions; full instructions come when a filter isolates one agent or with `verbose: true`. Rows show the `tools` allowlist, `skills`, `mcpServers`, and the derived `model`. Creating a duplicate name fails (`agent name taken in org: X`).
- `agents_create` (both `action` values) requires `tools`: exact tool names from `tools_catalog`, normally 2-5 (see §3); the host resolves every listed name to what grants it.
- Subagent delegates (created with `action: "subagent"`) can never get tools from the `agents` pack/group: `tool "X" is forbidden for subagents (nesting ban)`. That includes `agents_*`, `modes`, `modes_list`, `mode_presets`, `tools_catalog` and `agent_change_*`. Top-level agents keep their own tools and may themselves delegate.
- `agents_handoff` only accepts top-level agents; handing off to a delegate is rejected.
- `agents_manage` action `update` is org-wide by default — any agent, top-level or delegate; only the owner's `ownDelegatesOnly` setting narrows it to delegates you created (the Coder preset runs narrowed, Genie does not). `agents_manage` action `delete` is always own-delegates-only. Top-level agents are also managed in the project UI. `agents_manage` action `update` patches name, role, instructions, model (rewrites the graph default node), status, executionProfileId, hooks, maxStopAttempts, config, permissions, guards (graph and *Json escapes stay owner-only); a permissions change always asks the user for approval; pass rights via `permissions` and path/tool allow/deny rules via `guards`, not via `config`. Capability fields — tools, budget, skills, defaultModeId, mcpServers, enabledPlugins, sharedSourceIds, sourceLevels, secretNames — are rejected here and must go through `agent_change_set`; parentId and budgetUsdDaily are owner settings in the project UI. `agent_change_set` on your own agent requires self-administration enabled in your settings; changing another agent needs that agent's owner approval.

## 2. Anatomy of a created agent

Required fields are `action`, `name`, `role`, `instructions`, `tools`. `instructions` is the only prompt and is registered as prompt key `main`; `tools` is exact names from `tools_catalog` (2-5); `skills` must be installed and is recorded as recommended/sanctioned (under the default `open` policy every visible skill is loadable; `restricted` also uses this list as the allowlist); `model` must exist in the provider catalog (no creator-model inheritance); `budget` omitted stores `{ maxSteps: 50, policy: "ask" }` (`"error"` forced for subagents); `permissions` changes always require user approval for action `agent`; `guards` is an optional list of declarative allow/deny tool rules (`{ id?, tool, path?, decision, reason? }`, max 100, first match per tool/path) evaluated before tool gates and permissions — `allow` only lifts guard denials, never a permission deny; `color` is a UI palette name, not hex. `agents_create` with action `agent` makes a top-level agent (`top`); with action `subagent` it makes a spawn-only `delegate` under you. Full field table and differences: `references/tools-and-definition.md` §2.

## 3. The tools allowlist

The required `tools` array is the whole grant; pass exact names, never group names. Once set, `agents_manage` action `update` cannot add a tool — use `agent_change_set` or the project UI. `disallowedTools`, mode lists, permission denies and the sandbox all win over the allowlist. `tools: []` is valid (core stays when `core` is on); `agents_create` with action `agent` enables `core`, action `subagent` does not auto-add it. Unknown names fail with the nearest matches; host/MCP names outside the catalog land in `unverifiedTools`, while auto-granted core service tools (`load_tools`, `load_skill`, `skills_list`, `Skill`) do not. Full rules, `workflows` pack guidance and composing loop (call `tools_catalog` first, trim unused tools after settle reports): `references/tools-and-definition.md` §3.

## 4. Budget

Fields: `maxSteps` (node executions; the start node counts and the last allowed step is reserved as the toolless closing call — below 3 a child never gets a tool turn, 3 buys exactly one), `maxTokens`, `deadlineMs`, `policy` (`ask` | `error`), plus tuning: `warnAtSteps` (default 3), `closeOnExhaustion`, `extendDefaultPct` (default 25). `agent_change_set` accepts this same budget shape, tuning fields included. Listings and create echoes return `model` derived from the graph default node as `{ provider, model, effort? }`, and `agents_manage` action `update` accepts the same model object — copying a `model` value from `agents_list` straight into an update patch is valid; copy a `budget` only into `agent_change_set`.

- Any cycle in the graph requires `maxSteps` or `deadlineMs` (`graph has cycle but no budget.maxSteps/deadlineMs`). The default ReAct loop is cyclic.
- `policy: "ask"` means: when the budget runs out, the run pauses and asks the user to extend. Correct for top-level agents. A delegate has no user, so `ask` is unreachable for it; `agents_create` with `action: "subagent"` forces `policy: "error"` on an omitted or `ask` budget. A hard limit on a run dispatched from an issue card spends one final toolless step writing a closing report before settling `budget-exhausted`; the report reaches the card in the host notice and stays in the run's final answer.
- On budget exhaustion a sandboxed child gets a final toolless closing step: its result carries the closing report in `output`, `budget: { kind, limit, used, closingStep: true }` (`used` may exceed `limit` by that closing report step) and `error.code budget_exceeded`. If the child died before composing a report, `output` is null and `closingStep` is false — read `budget` and `output` together instead of treating the child as broken. For `agents_spawn` children the settle report shows the closing body; inspect the full transcript with `agents_spawn` action `history` (`threadId`). For in-thread background children (`spawnId`), the settle report can show budget/usage lines and `agents_run` action `status` additionally returns `quota`, `budget`, `usage` and `toolUse`. A `budget_exceeded` settle therefore tells you what limit hit and what to change on the re-spawn.
- `agents_spawn` starts a normal run of the target agent in its own hidden child thread; it takes no per-call `budget`, `workspace` or `permissions`, so limits and grants come from the target agent definition. Put a tight `maxSteps`/`policy: "error"` budget on subagent delegates you create with `agents_create` action `"subagent"`, and size it by expected tool turns.

## 5. Spawning children (`agents_spawn`)

`agents_spawn` runs another agent in its own hidden child thread with normal thread durability, restart, history and recovery. Actions:

- `spawn` `{ agentId, text, modeId? }`: resolves `agentId` from `agents_list` (exact id, unique 8+ char prefix, or name), starts the target agent with `text` as the first message, and returns `{ ok, threadId, runId, agentId, agentName }`. The child runs in the background; end your turn or continue independent work. When the child thread goes quiet its result is posted into your thread as a steering message that wakes you — never poll or wait for it.
- `send` `{ threadId, text }`: continues that child thread; idle starts a new run with the full prior conversation, busy steers the active run at its next safe point.
- `retry` `{ threadId, text }`: stops an active run in that child thread if needed, drops queued messages, replaces the child thread's last user message with `text` and starts a fresh run from the truncated history.
- `stop` `{ threadId }`: cancels the active run and drops pending queued messages; the stopped run reports back as failed/stopped.
- `history` `{ threadId, limit? }`: reads the child transcript (briefs, assistant text/reasoning, tool calls/outputs, results) for debugging; limit 1..100 (default 20).

Only the spawning thread can send to, retry, stop or read its child threads. A delegated target may be a top-level agent or your own subagent; targets with `parentId` set to another agent are rejected. Subagent targets created with `agents_create` action `"subagent"` have no `agents` pack tools (nesting ban) and no interactive user; top-level targets keep their own tools and permissions.

## 6. Permissions

Every tool takes a policy key `tool:<toolName>` in the same `permissions` map; there are no operation keys (`fs.read`, `fs.write`, `process`, `network`, `mcp`, `agents` are rejected). Tools with a flat `action` parameter also take per-action overrides `tool:<toolName>:<action>` — both static `action.enum` tools and dynamic free-form `action` tools such as `automation_action` (add-on action ids like `status`, `test`, `rotate_secret`). An action override always beats the tool policy in both directions: `allow` can override a tool-level `deny` for that action, and `deny` blocks an allowed action. Defaults derive from tool metadata: read/pure tools `allow`, mutating tools `ask` (the catalog exposes `defaultGate`). Explicit `deny` blocks the call with `permission denied: <key>`, `ask` approves with the key as operation, `allow` skips the permission ask but keeps hard denies (sandbox, file/shell rules, callGate and mode disables). `agents_spawn` does not take per-call permissions; rights come from the target agent's own stored definition. Subagent delegates created with `agents_create` action `"subagent"` have permissions pre-approved and intersected with your grants at creation time. Tool guard rules (`guards`) are agent-level declarative allow/deny rules by tool name/glob and path glob (for example protect `**/*.spec.ts` from `edit_*`, with a narrow `src/fixtures/**` allow before it); they run before tool gates and permissions, first match wins per path, and the deny message names the rule id and pattern. `allow` only lifts guard denials; it never bypasses a permission `deny` or file/shell boundary. Full gate math and consequences: `references/delegation-and-permissions.md` §6.

## 7. Handoff and custom graphs

`agents_handoff` passes the current thread to another top-level agent (same run, history preserved, target's stored budget, counters kept) — ownership transfer, not parallel research. Custom graphs are only for shapes the loop cannot express; cycles require `maxSteps` or `deadlineMs`; `prompt` is always `"main"` via creation tools; default edge must be listed last; no arithmetic in expressions. Default graph JSON, node types, validation rules and the pipeline example: `references/graphs.md` §7.

## 8. Instructions that work

A delegate sees only its `instructions` and the spawn input. Include role and single bounded job, the think/act loop contract (no tool calls ends the run), tool etiquette (read before write, report denials, never retry blindly), parsable output format and budget awareness. Preset format lives in `apps/server/assets/presets/agents/<slug>/preset.json` (`harnesys.agent-preset`, example `genie/preset.json`). Details: `references/tools-and-definition.md` §8.

## 9. Failure playbook

Full error/cause/fix table: `references/delegation-and-permissions.md` §9. Most frequent:

| Error | Fix |
|---|---|
| `unknown child thread: "X"` | Use the `threadId` returned by `agents_spawn` spawn or its result report |
| `tool "X" is forbidden for subagents (nesting ban)` | Drop the `agents` pack/group tools; delegates never spawn or manage agents/modes |
| `tools is required: list the exact tool names...` | Call `tools_catalog`, then pass 2-5 exact names |
| `unknown agent: "X"` | Resolve the target via `agents_list` first |
| `thread "X" is not a child thread of this thread` | Only the spawning thread manages its child threads |
| `graph has cycle but no budget...` | Set `budget.maxSteps` or `deadlineMs` |
| `blocked by guard "<id or tool>": ...` | A guard rule on the agent denies this tool/path; use an allowed path or ask the owner to adjust `guards` |
| `budget_exceeded` with `budget.closingStep: true` | Not a crash: read the closing report in `output`, re-spawn for the remainder |
| `model not found: p/m` | Use an existing provider/model pair |

## 10. Verify after creating or spawning

1. `agents_list` shows the intended `tools`, model object (`{ provider, model, effort? }`) and level (`agents` vs `subagents`); rows omit instructions unless a filter isolates one agent or `verbose: true`.
2. Smoke-test a new delegate with a read-only task before giving it write grants.
3. Read the spawn result (`threadId`, `runId`) and every child-thread result report when it arrives; use `agents_spawn` action `"history"` to inspect the child transcript when needed.
4. If `manager_pulse` / `usage_report` are in your tool set, run them after fan-outs; otherwise read child-thread result reports. Full checklist: `references/delegation-and-permissions.md` §10.

## 11. Hooks

`hooks` is an array of up to 50 entries `{ event, matcher?, handler, enabled?, timeoutS? }` (plus an optional stable `id`, unique across the agent's hooks, derived as `agent:event:index` when omitted). `agents_create` (both `action` values) accepts it at creation with the same schema as `agents_manage` action `update`. Every update replaces the whole stored hooks array; it is not merged. A hook's handler verdict can block an event, rewrite a tool call's input or output, inject context, stop the run, or block completion on `Stop`/`SubagentStop` (returning control to the model/child with the reason, bounded by `maxStopAttempts`). Handlers are gated at run time by representative tool policies: `command` needs `tool:shell: allow`, `http` needs `tool:fetch: allow`, `mcp_tool` needs `tool:mcp: allow`, `agent` needs `tool:agents_spawn: allow`, `prompt` needs none — a hook whose policy is `ask` or `deny` is dropped silently. `agents_list` returns `hooks` when set and `agents_manage` action `update` edits them; the WebUI agent editor is the owner-facing view.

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

Blocking applies where the event gates: `PreToolUse`, `PermissionRequest`, `PreModelCall`, `Stop` and `SubagentStop` can be blocked; input rewrite on `PreToolUse`, output rewrite on `PostToolUse` / `PostToolUseFailure`; context injection on `SessionStart`, `UserPromptSubmit`, `SubagentStart`; immediate termination via `stop` on `Stop` and `SubagentStop`. On `Stop`/`SubagentStop`, `stop` wins over `block`: a `block { reason }` returns control to the model (or child on `SubagentStop`, per spawn) with a `[stop-hook]` user message carrying the reason and remaining attempts, up to the agent's `maxStopAttempts` (integer `>= 0`, default `3`; `0` disables retries); once exhausted the run finishes normally and records `hook.stop_exhausted` with the last reason. The payload includes `stop_attempt` (starts at `0`). `agents_create` and `agents_manage` action `update` accept `maxStopAttempts`; negative or non-integer values are rejected. A `PermissionRequest` hook that blocks denies the call without asking the user (runtime.md 'Why a tool call "was denied"' cause 4).

**Waking other agents.** An `agent` handler (`{ type: 'agent', agentId, prompt }`) on the hooked event (e.g. `PostToolUse`, `Stop`, `PostToolUseFailure`) makes the host delegate a run to that agent with the event payload folded into the prompt (`$ARGUMENTS`). The woken agent runs as a one-shot delegate: no interactive user, budget-capped, permissions intersected with the parent's. Use it for verification gates, side-processing and alert pipelines. Handler gating: `command`→`tool:shell`, `http`→`tool:fetch`, `mcp_tool`→`tool:mcp`, `agent`→`tool:agents_spawn`; an `ask`/`deny` policy drops the hook silently.

## 12. Self-administration (`agents_get`, `agent_change_set`, `agent_change_revert`)

`agents_get` returns your exact capability view (including `guards`); `agent_change_set` is the only path for tools, exposure, budget, skills, permissions, modeId, modes, MCP servers, plugins, shared sources/levels and secret names; `agent_change_revert` restores an applied change's before-state. Tool guard rules are configured with `agents_create` or `agents_manage` action `update` (`guards`) and shown by `agents_get`. Changes never affect the current run (`effectiveFrom: next-run` once applied, `after-approval` while pending); own narrowing changes and an exact undo of your latest self-change apply at once, other expansions and cross-agent changes need owner approval; `agents_manage` action `update` rejects capability fields. Full contract and per-field table (sections/filters, exposure/budget/modes/permissions/sources shape, revert rules): `references/delegation-and-permissions.md` §12.

## Checklist before returning

1. `agents_list` first; duplicate names fail (`agent name taken in org: X`).
2. Exact `tools` from `tools_catalog`, 2-5, no `agents` pack for subagents.
3. Budget capped explicitly for delegated runs; `policy: "error"` for subagents.
4. Instructions and spawn input are a complete subcontract; a child can only return one final report.
5. Read every spawn denial and settle report (`error`, `blocked`, `budget`, `effects`, `toolUse`); trim unused tools; avoid duplicating side effects.
6. Custom graphs: one `core:start`, at least one `core:end`, default edge last, prompt `"main"` only, no arithmetic in expressions.
