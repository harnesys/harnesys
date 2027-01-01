# Agent Creator — Tools and Definition

Reference for `agent-creator` §2, §3 and §8. Load when defining an agent (`agents_create` with action `agent` or `subagent`), choosing its tools/skills/model/permissions, or writing delegate instructions.

## 2. Anatomy of a created agent

`agents_create` takes `action` (`agent` or `subagent`) plus shared fields. Required: `action`, `name`, `role`, `instructions`, `tools`.

| Field | Notes |
|---|---|
| `instructions` | System prompt. The only prompt; it is registered as prompt key `main`. Write it self-contained (see §8). |
| `tools` | Required allowlist of exact tool names from `tools_catalog`, normally 2-5. The host resolves each name to what grants it. Core tools and core services (`load_tools`, `load_skill`, `Skill`) stay when `core` is on, except interactive tools the sandbox removes. |
| `skills` | Registry skill names to recommend/sanction (`skills` with `action: "search"` to browse). A name that does not exist does not fail creation; it simply never loads. Under the default `open` policy every visible skill is already loadable; under `restricted` this list is also the per-agent allowlist. Confirm the skill is installed in the registry first. |
| `mcpServers` | MCP server ids; tools arrive only for listed servers and only when named in `tools`. |
| `model` | `{ provider, model, effort?, generation? }`. Must match the provider catalog (`model not found: provider/model` otherwise). Seeds every `llm:generate`/`control:route` node that has no model; it does not override explicit node models or the `control:route` `"org-decision"` sentinel. Omitted: the project default model seeds missing nodes. There is no creator-model inheritance. |
| `budget` | See §4. Omitted: the host stores `{ maxSteps: 50, policy: "ask" }` for a top-level agent; for `action: "subagent"` the policy is forced to `"error"` (a delegate has no user to answer an `ask`). |
| `permissions` | Policy map: `tool:<toolName>` for every tool and `tool:<toolName>:<action>` overrides for flat action parameters (static `action.enum` tools and dynamic free-form action tools like `automation_action`; action override beats tool policy both ways); defaults come from tool metadata (reads allow, mutating ask). Both create tools accept it, and a permissions change always requires user approval (see §6). |
| `maxStopAttempts` | Optional non-negative integer (default `3`): how many `Stop`/`SubagentStop` hook `block` effects retry the run (per spawn for `SubagentStop`) before completing and recording `hook.stop_exhausted`; `0` finishes immediately on the first block. `agents_manage` action `update` accepts it too. |
| `guards` | Optional declarative guard rules `{ id?, tool, path?, decision: "allow" \| "deny", reason? }`, max 100, unique ids. `tool` is a tool name or glob (`edit_file`, `edit_*`, `*`); `path` is a glob relative to the agent cwd or absolute and applies to every path argument of the call; omit `path` to match the tool itself. Rules run top to bottom before tool gates and permissions, first match wins per path. `allow` only lifts guard denials and never bypasses a permission `deny`; `deny` fails the call with `blocked by guard "<id or tool>": "<tool>" <path?> matches "<pattern>" — <reason>`. Configure with `agents_create` or `agents_manage` action `update` (`guards` full replacement); `agents_get` returns them. |
| `graph` | Optional custom graph (see §7). Omit for the default ReAct loop. |
| `color` | Optional avatar color shown in the user interface. One of the UI palette names: `red`, `orange`, `yellow`, `green`, `blue`, `purple`, `magenta`, `cyan`, `pink`. Hex is rejected for agents — pick a palette name so the avatar renders correctly. |

Differences:

- `action: "agent"` makes a top-level agent (level `top`, own threads, sidebar-visible).
- `action: "subagent"` sets `parentId` to you (level `delegate`): spawn-only target, cannot ask the user, permissions are capped by yours.
- Custom graphs via tools reference `prompt: "main"` only; `state.initial` and `reducers` cannot be passed through `agents_create` (either action).

## 3. The tools allowlist

Agents are created with exact `tools` names from `tools_catalog`. The required `tools` array is the whole grant: `tools_catalog` lists every name this deployment wires up, the host resolves each listed name to what grants it, and `agents_create` with action `agent` also enables `core` (action `subagent` does not auto-add `core`). Core tools and core service tools (`load_tools`, `load_skill`, `Skill`) stay when `core` is on, except interactive tools the sandbox removes. A name nothing grants fails the create with the nearest matches; host/MCP names outside the catalog are accepted and echoed in `unverifiedTools`, while auto-granted core service tools (`load_tools`, `load_skill`, `skills_list`, `Skill`) are accepted without being flagged. The tool catalog by group is maintained in one place: the `harnesys-system` skill, `references/tools.md` (load with `load_skill`); your own system prompt's Tools section always lists exactly what you have.

How the allowlist behaves:

- `tools: []` is a valid empty allowlist: no project or host tools, while core tools and core services (`load_tools`, `load_skill`, `Skill`) stay when `core` is on, except interactive tools the sandbox removes.
- `disallowedTools`, mode lists, permission denies, and the sandbox are applied before the allowlist; an allowlisted name still cannot beat them.
- Once `tools` is set, a later upgrade cannot add a tool through `agents_manage` action `update`; add the name explicitly with `agent_change_set` (your own agent needs self-administration enabled; another agent needs its owner approval) or the project UI.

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

- Authoring agent: `workflow_def` (actions `list`, `get`, `create`, `update`, `validate`,
  `publish`, plus `export`/`import`/`archive` when needed), `workflow_template` (actions `list` /
  `instantiate`).
- Operator/runner agent: `workflow_def` (actions `list` / `get`), `workflow_run`, `workflow_run_admin`
  (actions `status` / `events` / `pause` / `resume` / `stop` / `cancel` / `soft-stop` / `retry` /
  `step_retry`) (+ `workflow_template` action `list`
  to start from a template). Ask for explicit confirmation before a run whose preflight requires
  it; pass `confirm: true` to `workflow_run` only after the user agreed.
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

### Composing the toolset (applies to `agents_create` action `agent` team members and action `subagent` delegates alike)

1. Before creating, call `tools_catalog` — the default result is compact: `{ tools: [names] }`, paginated (`count`/`total`/`nextOffset`, `limit` up to 500). Pass `detail: true` for `{ name, description, sideEffect?, operations?, exposure?, source?, state?, group? }` rows; narrow with `query` (name/description substring), `exposure`, `state`, `source`, or `group`. `scope: "agent"` shows one agent's configured grants instead of the deployment view.
2. Build `tools` from that catalog. Read-only analyst: `tools: ["read_file", "list_dir", "grep", "glob"]`. A tool the role should never call: leave it out — the allowlist is exact, nothing else narrows it.
3. After an in-thread background child settles, `agents_run` action `status` with `spawnId` returns `toolUse: { total, used[], unused[] }` — the child's real tool footprint. For `agents_spawn` children, read tool calls from `agents_spawn` action `history` with `threadId` instead (the `agents_run` board does not list them). If `unused` dominates (roughly more than half of `total`), recreate the agent with those tools trimmed; unused tools are paid tokens on every step and wrong-call bait.
4. `agent_change_set` replaces `tools` under the same exact-name rules: the allowlist cannot be cleared, unknown names fail with the nearest matches, and the target gains what each accepted name needs. `[]` is an explicit empty allowlist, not a return to full tool access. Your own agent needs self-administration enabled; another agent needs its owner approval; `agents_manage` action `update` rejects `tools` with a pointer.

## 8. Instructions that work

A delegate sees only its `instructions` and the spawn input. Both must carry everything:

- Role and the single bounded job. No open-ended mandates.
- The runtime loop contract: think/act; a reply without tool calls ends the run and its text is the result the parent receives.
- Tool etiquette: read before write, which tools it has, what to do when a tool denies (report, never retry blindly).
- Output format the parent can parse (e.g. "last message: FINDINGS: ... / BLOCKERS: ...").
- Budget awareness: when the budget note shows few steps left, close with an honest partial report.

Reference preset format lives in `apps/server/assets/presets/agents/<slug>/preset.json` (`harnesys.agent-preset` manifest with `agent.instructions`, config and optional `skills/`). The shipped example is `genie/preset.json`. Copy the instruction structure: title, method, runtime loop, tool etiquette, budget.
