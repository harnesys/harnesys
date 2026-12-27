---
name: workspace-ops
description: Set up and run a harnesys workspace - agents, tools, skills, schedules, memory, and delegation through spawn and handoff
when_to_use: "For workspace-level operations: configuring the agent catalog, tool grants, schedules, memory roots; delegating multi-agent work; verifying workspace state"
---

# Project Operations

Operate a harnesys workspace as a whole: inspect it, configure agents and their runtime, build memory, schedule recurring work, and get tasks done through other agents. Agent definitions, graphs, and node semantics are covered by `agent-creator`; this skill is the operator view above them.

## References

Load a reference with `load_skill` `{ "name": "workspace-ops", "file": "references/<name>.md" }` only when the task needs it:

| File | Contents | Load when |
|---|---|---|
| `references/agents-and-tools.md` | Agent fields and tool-grant rules (`agents_create` action `agent`/`subagent`, `tools_catalog`, `load_tools` causes), Eval Lab optimization loop | Creating or reviewing an agent, granting or troubleshooting tool access, or tuning an agent with eval experiments |
| `references/schedules-and-memory.md` | `memory_read`, `memory_write`, `pin`, `knowledge_*`, `threads_search`; `automation_*` instances, targets, scripts, event subscriptions and `wait` semantics | Writing or verifying memory/pins/knowledge, or creating, editing, enabling, archiving or debugging schedules, scripts and event subscriptions |
| `references/delegation.md` | `agents_spawn` rules, `agents_handoff`, `threads_wake`/`threads action "inbox"`, state accumulation and plan tracking | Delegating work, handing off ownership, waking another thread, or tracking multi-step execution |

## Project layout

Project state lives in the org directory, not in a `.harnesys/` folder inside the workspace: `~/.harnesys/orgs/<orgId>/` holds `org.db`, `mcp.json`, `skills/` and `plugins/`. The default source folder is chosen at organization creation; when left empty it lives under `~/.harnesys/data/orgs/<orgId>/sources/Workspace/`. Organization settings (timezone, models, toolchain, delivery, VCS) are rows in `org.db` (`org_settings`); `settings.json` there is a legacy file read once during migration. The full on-disk map is the `harnesys-system` skill, `references/data-layout.md`; do not invent paths from memory.

Skills are composed at run time from five registries — system, org, host, plugins and connected sources — with fixed precedence `system > org > host > plugin > source` on a duplicate `name`. The canonical roots, precedence and grant model are in `harnesys-system`, `references/skills.md`; the Skills page reload (`POST /orgs/:orgId/skills/reload`) re-scans without a restart. Installing a skill never grants tools: under the default `open` policy every org-visible skill is loadable by every agent, while `restricted` policy also requires the name in the agent's `skills` allowlist.

## Inspect before any change

```bash
agents_list            # { agents, subagents }: top-level agents plus this agent's own delegates; scope:"org" | "subagents" | "all" narrows
plan { action: "get" }
pin action=list / memory_read action=list / knowledge_search "topic" / threads_search "query" scope=org
list_dir <path> ; load_skill <name>   # skill bodies come from the registry, not a guessed path
```

Cite the exact output or file path in your brief.

## Core agent rules

- Before creating anything, check what exists (`agents_list`). Creating a new top-level agent needs a reason: a missing handoff target with a durable role. One-shot research goes to spawned delegates, never to a new top-level agent.
- Required fields: `name`, `role`, `instructions`, `tools`. `tools` is exact names from `tools_catalog`, 2-5 per role, never group names; a name nothing grants fails with nearest matches, names outside the catalog land in `unverifiedTools`.
- `skills` must exist in the registry (a missing name silently never loads); `mcpServers` are org server IDs (`mcp` action `list`), not config paths; omit `graph` and `budget` to get the default ReAct loop with `{ maxSteps: 50, policy: "ask" }` (`policy: "error"` for subagents); custom cyclic graphs need `maxSteps` or `deadlineMs`.
- The `tools` array is the whole grant and `agents_manage` action `update` cannot add tools later — use `agent_change_set` or the project UI. `tools: []` is valid (core stays when `core` is on); disallowed lists, mode lists, permission denies and the sandbox win over the allowlist. Every tool takes a `tool:<toolName>` policy in the same permission map; tools with a flat `action` parameter also get Allow/Ask/Deny selectors stored as `tool:<toolName>:<action>` overrides (the override beats the tool policy both ways) — static `action.enum` tools and dynamic free-form action tools like `automation_action` (add the action name in the section; it writes an explicit key, default `ask`). Defaults come from tool metadata: reads allow, mutating tools ask. `agent_change_set` fields, mode replacement and approval/self-administration semantics: `agent-creator` skill, `references/delegation-and-permissions.md` §12.
- For a missing tool call `tools_catalog`; `load_tools` returns withheld names under `unavailable` with `unavailableReasons` (`runtime-unavailable`, `permission-denied`/`not-granted`, `deferred`) — none are retryable, never substitute another tool.
- Eval Lab loop (baseline, external runners, suite, variants, run/wait, diagnose, verdict, promote only with owner confirmation): `references/agents-and-tools.md`.

## Memory, schedules and delegation essentials

- Memory: `memory_write` action `write` with `scope: session|long`; batch facts with `facts: [...]`; `supersedes` or `memory_write` action `merge` replace old facts; `memory_read` action `search`/`get` reads them; injected memory is only an index, not full text. `pin` action `set` holds persistent rules for all agents (max 32, batch with `pins`); `knowledge_search`/`knowledge_read` read indexed roots; `threads_search` reads past transcripts.
- Automations: `automation_kind_list` gives each kind's `configFields`; `automation_create` uses `targetKind` `current`/`new`/`existing`/`notify` (instances on one thread must share the same workspace or none); `once: true` is one-shot; prefer `automation_lifecycle` `action: "archive"` over `action: "delete"` when audit matters; `delete` needs `confirm=true`.
- Scripts: pre/post scripts with a gate (`exit 2`/unmatched gate/`skip-run` suppress; post runs `always|success|failure`); debug with `automation_logs` (`action: "script_runs"`) and `automation_script_test`.
- Event subscriptions: read the catalog with `automation_logs` (`action: "events"`), then `automation_create` without `addonId`/`kind` and `config { events, filters? }`; check `automation_logs` (`action: "fires"`, 7-day journal) and read the event `payload` schema before writing a filter.
- Delegation decision: research (read-only, parallel) goes to `agents_spawn` (child thread with spawn/send/retry/history/stop); thread ownership goes to `agents_handoff`; a note to a colleague's existing thread goes to `threads_wake` with a stable `dedupKey`; `threads action "inbox"` shows pending wakes. Spawns are background-only — never `wait`, sleep or poll for a child; its child thread reports back and wakes a new run when quiet. Full rules and state accumulation: `references/delegation.md`.

## Common operations

| Task | Reference |
|---|---|
| Create or review an agent, or fix tool grants | `references/agents-and-tools.md` — Configure agents |
| Tune an agent with eval experiments | `references/agents-and-tools.md` — Optimize an agent with Eval Lab |
| Write or verify memory, pins, knowledge, threads | `references/schedules-and-memory.md` — Memory and knowledge |
| Create, edit, enable or debug schedules and event subscriptions | `references/schedules-and-memory.md` — Automations |
| Spawn, hand off ownership or wake another thread | `references/delegation.md` — Delegate |

## Verify after changes

1. `agents_list` - agents exist with the intended `tools`, skills and graph
2. Automations screen (or the installed automation tools) - correct cron, target thread/agent and instructions
3. `plan` with action `get` - plan state if the plan tool is in use
4. `pin` action=list / `memory_read` action=list / `knowledge_search` / `threads_search` - memory state
5. Skills page / `skills` with `action: "list"` and `mcp` with `action: "list"` - registry state; `read_file` / `shell` - file-level check of the actual workspace files

## Anti-patterns

| Anti-pattern | Correct approach |
|---|---|
| New top-level agent for one-shot research | `agents_list`, then `agents_spawn` a delegate |
| Creating or spawning without checking `agents_list` | Always list first; reuse by id or name |
| Creating an agent without `tools` or without `tools_catalog` | Pass 2-5 exact tool names from `tools_catalog` |
| Spawn with ambiguous `agentId` or incomplete text | Exact id/prefix/name; full task in text, children cannot ask back |
| Handoff to a delegate or unknown agent | Handoff only to top-level; spawn delegates |
| Cyclic graph without `budget.maxSteps`/`deadlineMs` | Set the budget; `policy: "error"` for subagents |
| Binding triggers with divergent workspaces to one thread | Instances on one thread must share the same workspace (or none); the host rejects the create with 422 |
| Polling another thread with repeated `threads_history` calls | `threads_wake` with a stable `dedupKey` (or an event subscription); the queue delivers without interrupting |
| Parking a run in `wait` (especially its deprecated signal mode) to learn when an external event happens | Create the trigger/subscription targeting this thread and end the turn — the fire wakes a new run |
| Sleeping or polling in `wait` for spawned children | End the turn or continue independent work; each settle report steers in and wakes a new run — `wait` cannot observe a child |
| Changing the workspace without verifying afterwards | Run the verify list above |
