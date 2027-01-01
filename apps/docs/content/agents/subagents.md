---
title: "Subagents and delegation"
order: 10
description: "How parent agents create, spawn, steer, stop, and hand off work to other agents."
---

## Spawn and handoff

Subagents are organizations of two mechanisms:

- **Spawn (`agents_spawn`).** Runs another agent in its own hidden child thread. The child runs asynchronously in the background; when its thread goes quiet, its result (settle report) is posted into the calling thread as a steering message that wakes a new run. Actions:
  - `spawn` — `{ agentId, text, modeId? }` starts a run in a new child thread and returns `{ ok, threadId, runId, agentId, agentName }`. `agentId` resolves from `agents_list` (if ambiguous, call `agents_list` first). `modeId` picks an agent-local mode or organization preset for the child.
  - `send` — `{ threadId, text }` messages a child thread the caller spawned: idle starts a new run with full history; busy steers the active run at its next safe point.
  - `retry` — stops an active run if needed, drops queued messages, replaces the child's last user message, and starts a fresh run from the truncated history.
  - `stop` — cancels the active run and drops pending queued messages; the stopped run settles and reports back.
  - `history` — reads the child transcript (`limit` 1–100, default 20; newest messages with `hasMore`).
  
  Only the thread that spawned a child can send, retry, stop, or read its history. Children are normal thread runs, so they recover after restarts and keep their history. `text` is limited to 8000 characters.
- **Graph spawn.** A custom graph can use a `control:spawn` node to queue one-shot subcontract calls evaluated from an expression. Each call requires `agentId`, `input`, `budget` (only `maxSteps`, a positive integer; tokens, deadlines, and `policy` are rejected), and `workspace`; optional `permissions`, `sourceIds`/`sourceLevels`, and `placement` are accepted. At most 32 calls are allowed per spawn. The node reads its calls from graph state (default `$state.spawns`, which the graph must populate itself); the legacy `agents_spawn_legacy` schema is not registered by the standard agents pack, and current agents delegate with `agents_spawn` instead.
- **Handoff (`agents_handoff`).** Passes the current thread to another top-level agent: the current speaker changes, the origin stays, history is preserved, and the target runs with its own stored budget while counters continue. Handoff is not delegation; it transfers ownership of the conversation. It only accepts top-level agents (a delegate is refused with "Handoff passes the thread only between top-level agents; run a delegate with `agents_spawn`"), cannot target the current speaker, and refuses a target with no configured model. On the graph, the default ReAct graph routes `$state.handoffAgentId` to `control:handoff` and then ends.
- **Agents created by tools.** `agents_create` action `agent` creates a top-level agent; action `subagent` creates a delegate under the caller. Both run on the host runtime only; placed/fleet runs return an actionable error. `agents_list` lists top-level agents and the caller's own subagents; scope `all` also exposes other agents' subagents.

```mermaid
flowchart LR
  Parent["Parent thread"] -->|"agents_spawn spawn"| Child["Hidden child thread and child run"]
  Child -->|"settle report as steering message"| Parent
  Parent -->|"control:spawn or map"| Background["Background child run in the same thread"]
  Background -->|"settle report wakes the parent"| Parent
  Parent -->|"agents_handoff"| Next["Another top-level agent in the same thread and run"]
```

## Subagents vs group threads

A subagent is not a thread member. Group threads host several actor members in one shared conversation with mention/responder settings; subagents live in separate hidden child threads and return results as messages. A parent can have multiple subagents running at once; each has its own thread id. To change who speaks in a shared thread, use thread members; to delegate scoped work, use subagents. See [Threads](/threads/) and [Work dispatch](/work/dispatch/).

## Subagent limits

- **Roster and visibility.** A spawn target must be a top-level agent or one of the caller's own delegates. The `agents` pack is unavailable to delegates (nesting ban): delegates cannot call `agents_*`, `modes`, `modes_list`, `mode_presets`, `tools_catalog`, or `agent_change_*`. Delegates cannot be handoff targets. `agents_list` hides other agents' subagents unless scope `all` is requested.
- **Tools and capabilities.** A child gets only what its own agent record grants (its tool allowlist, pack grants, core tool exemptions, MCP servers, skills). The parent's tools are never inherited. Host run-context tools attach only to spawns from a main-thread run. A mode passed at spawn must exist for the target (`spawn_mode_missing` otherwise).
- **Budget.** Children have independent budgets. A spawn call sets the child's step quota with `budget.maxSteps` (required; tokens, deadlines, and policy are not allowed on a graph spawn call). The last allowed step is reserved for a toolless closing report, so `maxSteps: 3` buys one tool turn. A delegate created with `policy: "ask"` is forced to `error` because it has no interactive user. On exhaustion the child receives one toolless closing step if it can still compose one; its result carries `budget: { kind, limit, used, closingStep }` and `error.code: "budget_exceeded"`. If it died before composing, `output` is null and `closingStep` is false.
- **Permissions.** A spawn may pass per-call `permissions` maps (`tool:<name>` → `allow|ask|deny`) that are intersected with the child's own permissions and bounded by the parent's grants; a per-call grant may lift an ask but never a parent deny. A child cannot ask the user: an `ask` becomes an approval card in the owning thread; without a live owner run it settles failed with `delegated_ask`. A delegate's stored permissions are pre-approved and intersected with the caller's grants at creation.
- **Sources and files.** Spawned children inherit the parent's shared sources and read/edit levels by default, and the spawn call can narrow the subset and only lower levels (`spawn_sources_denied`, `spawn_source_level_denied`). File access is intersected with the parent's, so a child can never exceed the parent's file access. A spawn workspace override is resolved on the run host and requires an eligible parent workspace; unsupported overrides fail with `spawn_access_unsupported`.
- **Roster limits.** Legacy spawn accepts at most 32 calls per tool call. `agents_create` validates ticket-style agent limits (duplicate names fail, exact tool names required, subagent deletes limited to own delegates).

## Shared context

- **Brief as the task.** A spawned child starts with the text (or input) as its user message. A delegate sees only its own instructions and that brief, so the brief must be self-contained.
- **Inherited context.** Spawned children share the parent's thread directory layout where paths allow, inherit shared sources by default as described above, and run with their own model, budget, hooks, and context files policy. The parent's graph node overrides are not copied unless the child agent's own record defines them.
- **Result reporting.** A child's settle report enters the parent thread as a steering message (status and closing body). The report may truncate the body; read the full transcript with `agents_spawn` action `history` and `threadId` from spawn or the report. After settle, `agents_spawn` can `send`/`retry` the same child thread or `spawn` again with a sharper brief.

## Review and stop

- **`agents_spawn` child threads.** Diagnose and steer with `history` / `send` / `retry` / `stop` and `threadId`. Do not call `agents_run` for these children: that board lists a different kind of run and stays empty for thread spawns.
- **`agents_run`** controls **in-thread** background children keyed by `spawnId` (graph `control:spawn`, map workers, legacy in-thread spawn):
  - `status` without `spawnId` returns board counts `{ running, done, failed }` and one row per child (`spawnId`, name, status, idle seconds, last activity snippet, error code, writes); the board never returns outputs or full tails.
  - `status` with `spawnId` returns child detail: status, activity tail, error, blocked tool calls, write-effects journal, and (when settled and `output: true`) full output; it may include budget, quota, usage, caps, and tool use.
  - `send` steers a running in-thread child with text at its next safe point; `stop` asks a running child to abort at its next engine checkpoint and close as failed with a settle report.
- **Polling is rate-limited.** `agents_run` `status` is a one-shot diagnostic for in-thread background children, not a wait API. Repeated calls for an unchanged target within the cooldown return `poll_loop_denied`; settle reports wake the parent automatically. A user-level Stop of the parent run aborts its running in-thread children too.
- **History and debugging.** For `agents_spawn` children use action `history` (and `stop` + a fresh `spawn`/`send`/`retry` for recovery). For stalled in-thread background children use `agents_run` `status` with `spawnId`.
- **Hooks.** `SubagentStart` runs when the parent spawns a subagent (with subagent type matcher); `SubagentStop` runs when the child finishes and can stop the child immediately or block completion and return control to the child with the reason (up to the agent's `maxStopAttempts` per spawn). See [Agent hooks](/agents/hooks/).
