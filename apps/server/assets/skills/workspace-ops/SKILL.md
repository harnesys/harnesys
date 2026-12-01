---
name: workspace-ops
description: Set up and run a harnesys workspace - agents, packs, skills, schedules, memory, and delegation through spawn and handoff
when_to_use: "For workspace-level operations: configuring the agent catalog, packs, schedules, memory roots; delegating multi-agent work; verifying workspace state"
---

# Project Operations

Operate a harnesys workspace as a whole: inspect it, configure agents and their runtime, build memory, schedule recurring work, and get tasks done through other agents. Agent definitions, graphs, and node semantics are covered by `agent-creator`; this skill is the operator view above them.

## Project layout

Project meta lives under `<workspace>/.harnesys/`:

```
.harnesys/
  skills/             # workspace skills (<name>/SKILL.md)
  mcp.json            # MCP server configurations
  threads/            # thread attachments and logs
```

Skills load from three roots, ascending precedence: system (`~/.harnesys/skills/`), then workspace (`.harnesys/skills/`). A later root overrides an earlier one by `name`. Format: folder name = skill name (kebab-case `[a-z0-9][a-z0-9-]*`), `SKILL.md` inside with `name`, `description`, optional `when_to_use`, non-empty body. The registry scans once at server start.

## Inspect before any change

```bash
agents_list            # top-level agents plus this agent's own delegates
plan_get
pin_list / memory_list / knowledge_search "topic" / threads_search "query" scope=org
list_dir <path> ; read_file <workspace>/.harnesys/skills/<name>/SKILL.md
```

Cite the exact output or file path in your brief.

## Configure agents

Before creating anything, check what exists (`agents_list`). Creating a new top-level agent needs a reason: a missing handoff target with a durable role. One-shot research goes to spawned delegates, never to a new top-level agent.

When creating (`agents_create`) or reviewing an agent:

- `name`, `role`, `instructions` (required)
- `capabilities` (legacy key in Studio records and presets; the bridge maps it): `{}` = enabled with defaults, `{ spec: {...} }` = enabled with settings, absent/null = off. Booleans are rejected.
- `skills`: names from the registry; reference only skills that exist
- `mcpServers`: server IDs from `.harnesys/mcp.json`
- `budget`: omit `graph` and the host builds the default ReAct loop with `budget: { maxSteps: 50, policy: "ask" }` when budget is omitted. Custom cyclic graphs require `maxSteps` or `deadlineMs`; `policy` is `ask` or `error`; subagents use `error`.

Capability packs: a pack is a bundle of tools; value shapes are `{}` (enabled with defaults), `{ spec: {...} }` (enabled with settings), absent/null (off) — booleans are rejected. The full pack→tool inventory is maintained in one place: the `harnesys-system` skill, `references/packs.md` (load with `load_skill`). Wrong pack names are rejected on save (`400`) and fail the run target at start; they never load silently.

## Memory and knowledge

- `memory_write`: curated semantic fact, `scope: session` or `long`; store several facts in one call with `facts: [{scope, text, key?}]`
- `pin_set`: persistent rules for all agents (conventions, forbidden patterns, budget policies); keep focused, max 32 items; batch with `pins: [{key, text}]`
- `knowledge_search` / `knowledge_read`: search the indexed corpus, read a hit by id; the index is built from knowledge roots, not from a write tool
- `threads_search`: past thread transcripts, read-only (`scope: thread` for this chat, `scope: org` for the project)

Verify memory state after any change (`pin_list`, `memory_list`, `knowledge_search`, `threads_search`).

## Automations

Recurring and event-driven runs are trigger instances: installed add-ons provide their kinds, and the host itself offers a platform `subscription` kind (Event subscriptions bullet below). The host stores each instance with its agent, thread, permission mode, workspace, instructions, config and pre/post scripts. The `automations` pack manages every kind without per-add-on tools.

- `automation_kind_list` returns each kind with its `configFields` (type, required, options, help, visibility). Build `config` from that schema; the host rejects missing required fields and values outside the options.
- `automation_list` and `automation_get` show instances and their target. `automation_create` defaults threadId/agentId to this thread and agent; several instances may share one thread as long as they carry the same workspace (or none), and their fires serialize through the thread queue.
- `automation_update` patches label/config/instructions/enabled/target. Passing `scripts` alone updates only the scripts; `scripts: {}` clears them. Retargeting requires the target agent to already be a member of the target thread (personal threads hold exactly one agent).
- `automation_set_enabled` pauses or resumes; `automation_delete` requires `confirm=true`.
- An instance can carry **pre/post scripts** with a gate. The pre script runs before the fire limits and can suppress the run (`exit 2`, unmatched gate, or a failed command under `skip-run`); the post script runs after the run reaches a terminal status (`always | success | failure`). Their `pwd` is the instance workspace. Debug with `automation_script_runs` and `automation_script_test`.
- Instances created by an add-on from its own config (repo events, mail, chat feeds) are listed by `automation_list`; edit their scripts and config with `automation_update`.
- Kind-specific operations (`status`, `test`, `deliveries`, `rotate_secret` and similar) are actions declared by the trigger kind: discover them with `automation_kind_list`/`automation_get` and invoke them with `automation_action`. Do not expect add-on-specific trigger tools; the `automations` pack is the single surface.
- **Event subscriptions** sit next to schedules and need no add-on: read the catalog with `automation_events` (names are `namespace:domain:event` — `platform:issues:*`, `platform:runs:failed`, plus declared add-on events like `harnesys.scheduler:schedules:missed`), then `automation_create` without `addonId`/`kind` with `config { events: "comma-separated glob patterns", filters? }` and a thread target (wakes with the event payload; busy → queued) or a notify target (`channel` + `recipient` instead of `threadId`: `inbox`, `telegram`, `email`, `webhook`). `automation_fires` shows the 7-day journal: outcome `fired`/`queued`/`notified`/`failed`/`suppressed` with the reason.
- `wait` joins work inside one run (a fan-out result, a dispatched issue this run acts on, a one-off `wait(delayMs)`); to react when an external event happens, create the trigger targeting this thread and end the turn — the fire wakes a new run. Automations are for recurring or next-session fires.

## Delegate

Decision rule: research (read-only, parallel) goes to `agents_spawn` delegates; ownership of a thread goes to a top-level specialist via `agents_handoff`; a note to a colleague's existing thread goes to `threads_wake` (below) without touching ownership.

Spawn (delegation):

- Resolve the target from `agents_list` first; `agentId` must be an exact id, unique prefix (8+ chars), or name. Ambiguous or unknown fails.
- Provide complete input in `{ messages: [{ role: "user", content: "..." }] }` format. Children run sandboxed: no user asks, no approval-gated tools, no spawning further children, no `control:interrupt`/`wait`/map workers.
- Children cannot answer asks: their budget needs `policy: "error"`, and their definitions must not enable the `agents` pack.
- Spawns always run in background: the call returns started handles immediately; a settling child posts a report into this thread and wakes a new run — end the turn after spawning. Full child output comes from `agents_status` (`spawnId`, `output: true`).

Handoff (ownership transfer):

- `agentId` must resolve to a top-level agent; the host rejects handoff onto spawn delegates.
- Input usually passes messages plus accumulated state. The run rebinds to the target definition and continues from its `core:start` with the parent's messages; the limits come from the target's stored `budget` (the same run, counters keep their values).

Wake a colleague (threads_wake):

- `threads_wake { threadId, text, dedupKey? }` (from the `threads` pack) posts into another thread's queue and never interrupts a step in progress: an idle thread starts a run now (`delivered` + `runId`), a busy one or a thread parked in `wait` gets it after the run finishes or the wait resolves (`queued`). `dedupKey` is permanent per thread — the same key enqueues at most once, ever — so a retry with the same key is safe. Group threads reject wakes; address that agent in the group chat. Read what is still pending with `threads_inbox`.
- Use it to hand a fact or a request to the colleague who already owns the thread; use `agents_handoff` only when you are giving up the current thread, `agents_spawn` for throw-away research.

State accumulation:

- `control:assign` with `patch: { key: Expr | literal }`; expressions read slots (`$input`, `$state`, `$output`, `$resume`).
- For concurrent writes to the same slot set `state.reducers` (`replace` vs `merge`) to avoid race conditions.

Track execution with the plan pack: each step names an owner and exit criteria; update statuses with one batched `plan_item_update` (`items` array) after each round. Re-spawn children with sharper questions rather than repeating the same prompt.

## Verify after changes

1. `agents_list` - agents exist with correct capabilities, skills, graph
2. Automations screen (or the installed automation tools) - correct cron, target thread/agent and instructions
3. `plan_get` - plan state if the plan pack is in use
4. `pin_list` / `memory_list` / `knowledge_search` / `threads_search` - memory state
5. `read_file` / `shell` - file-level check of `.harnesys/` meta

## Anti-patterns

| Anti-pattern | Correct approach |
|---|---|
| New top-level agent for one-shot research | `agents_list`, then `agents_spawn` a delegate |
| Creating or spawning without checking `agents_list` | Always list first; reuse by id or name |
| Spawn with ambiguous `agentId` or incomplete input | Exact id/prefix/name; full task in input, children cannot ask back |
| Handoff to a delegate or unknown agent | Handoff only to top-level; spawn delegates |
| Cyclic graph without `budget.maxSteps`/`deadlineMs` | Set the budget; `policy: "error"` for subagents |
| Binding triggers with divergent workspaces to one thread | Instances on one thread must share the same workspace (or none); the host rejects the create with 422 |
| Polling another thread with repeated `threads_history` calls | `threads_wake` with a stable `dedupKey` (or an event subscription); the queue delivers without interrupting |
| Parking a run in `wait` to learn when an external event happens | Create the trigger/subscription targeting this thread and end the turn — the fire wakes a new run |
| Changing the workspace without verifying afterwards | Run the verify list above |
