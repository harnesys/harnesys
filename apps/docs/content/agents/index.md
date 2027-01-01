---
title: "Agents overview"
order: 0
description: "What an agent stores, how it differs from a person, and how its configuration is used by a run."
---

## What an agent is

An agent is an organization-scoped actor with an identity, instructions, a graph of model and tool steps, capabilities, access, limits, and memory settings. Its stored record contains:

- identity: `name`, `role`, `instructions`, `status` (`active` or `archived`), `level` (`top` or `delegate`), `parentId`, `departmentId`, and `owner`;
- execution: `executionProfileId`, `defaultWorkspaceRef`, and `config.maxConcurrentRuns`;
- access: `sharedSourceIds` with per-source `sourceLevels` (`read` or `edit`), and `secretNames`;
- capabilities: `skills`, `tools` (explicit allowlist), `exposure` and `exposureDefault`, `mcpServers`, `enabledPlugins`, and pack grants and settings in `config`;
- behavior: `config.graphJson`, `config.budgetJson`, `config.generation`, `config.toolOutput`, `config.compactionJson`, `config.memoryPolicyJson`, `config.modesJson`, `config.permissionsJson`, `config.observabilityJson`, and `config.maxStopAttempts` (Stop/SubagentStop block retry limit, default 3);
- defaults: `defaultModeId`, `selfAdministrationEnabled`, `budgetUsdDaily`, and `hooks`.

Every agent also has an actor record in the shared organization directory (`kind: "agent"`). That actor can be a unit member or lead, an issue assignee, a thread member, and the target of an escalation. Agents are created in an organization; there is no fixed roster of pre-created agents.

## Agents vs people

People and agents are both actors in the same directory. A person is a logged-in member with organization roles and capabilities; an agent is a configured worker that runs in threads and issues. They differ in ownership and authority:

- An agent's `owner` must be an active person actor. The owner is who receives approval requests for changes to the agent and can be the teammate identified in the agent's runtime team card.
- People hold organization roles and capabilities such as `agent.manage`, `member.manage`, and `desk.write`. An agent runs with the capabilities granted to its tool packs, permissions, shared sources, and execution environment, bounded by core conduct.
- Only people sign in and operate Studio. Agents answer in threads, work issue cards, and are messaged by people or other agents.

For organization roles and membership, see [Members](/security/members/). For how agents and people are grouped into units, see [Teams, departments, and structure](/agents/teams/).

## Built-in vs custom

There are no built-in agents in the sense of immutable records. What exists instead:

- **System presets.** The host seeds bundled agent presets from `apps/server/assets/presets/agents/` on startup with origin `system` and ids `harnesys/<slug>`: `harnesys/coder` (Coder, tools-only coding agent) and `harnesys/genie` (Genie, chief-of-staff with twelve subagents, modes, memory policy, and a broad tool set). System presets are read-only in the API and can be duplicated into user presets. See [Presets and templates](/agents/presets/).
- **Custom agents.** Agents created from a preset or from scratch belong to the organization and are edited in the agent configuration dialog.
- **Plugin agents.** Plugins can ship agent components. They appear in the Subagents pane as read-only "Plugin agent" cards, are configured inside the plugin, and are resolved at runtime rather than stored as organization agent records.
- **Delegates.** A subagent is an ordinary agent record with `level: "delegate"` and a `parentId`. It has no own sidebar threads, is started by its parent with `agents_spawn`, and cannot be a handoff target. See [Subagents and delegation](/agents/subagents/).

## How a run uses an agent

When a run starts for an agent, the host composes an effective definition and execution context:

```mermaid
flowchart LR
  A[Agent record] --> D[Effective definition]
  M[Thread mode or default mode] --> D
  P[Org mode preset if referenced] --> D
  D --> C[Capabilities and permissions]
  D --> S[System prompt]
  D --> G[Graph primary model]
  D --> B[Budget and hooks]
  C --> R[Run]
  S --> R
  G --> R
  B --> R
```

1. **Mode resolution.** The active mode id is the first binding in order: the run's mode, the thread's mode setting, then the agent's `defaultModeId`. An agent-local mode with that id wins over an organization mode preset. `default` or no binding applies no mode changes. See [Modes and mode presets](/agents/modes/).
2. **Capabilities.** The agent's tool allowlist, pack grants, pack settings, MCP servers, enabled plugins, and skills are assembled with the active mode's tool list, pack overrides, and exposure settings. Mode permissions are intersected with the agent's `permissions`. See [Capabilities](/agents/capabilities/) and [Tools and permissions](/tools/permissions/).
3. **Prompt.** The system prompt is assembled from core conduct, the agent's `instructions` (registered as prompt key `main`), pack instructions, thread context files, guidance, runtime information, and the available tool list. Mode instructions and forced skills are injected as a tagged user context block. See [Prompts and instructions](/agents/prompts/).
4. **Model and context.** Each model-bearing graph node resolves its model; the graph's `primary` node determines the agent's reported primary model. Generation settings, context window overrides, compaction policy, and tool-output clipping apply to requests. See [Models and context](/agents/context/) and [Agent graph](/agents/graph/).
5. **Limits and hooks.** The run receives the agent's budget, checks the agent and organization daily USD budgets, and wires enabled hooks. See [Budgets and limits](/agents/limits/) and [Agent hooks](/agents/hooks/).
6. **Placement.** The run resolves its workspace and execution profile (thread, issue rule, agent override, then organization default) and selects an eligible host from the profile. See [Execution and placement](/agents/execution/).

Only members with both `agent.manage` and `desk.write` can create, update, or delete agents. Changes to an agent apply to runs that start after the change; a running run keeps the definition it started with.

## Configuration categories

The agent configuration dialog (opened from **Configure** on an agent, the thread header, the agent inspector, Settings → Members → New agent, or the Limits table) has these categories:

| Category | UI contents | Page |
| --- | --- | --- |
| Identity | Name, role, primary unit, owner, avatar style and color, instructions | [Identity](/agents/identity/) |
| Capabilities | Tabs for Tools, Plugins, MCP, and Skills | [Capabilities](/agents/capabilities/) |
| Access | Shared sources and read/edit levels; permission rules for file paths and shell commands | [Access and file rules](/agents/access/) |
| Execution | Effective execution profile and override, default workspace, concurrent runs, stream idle timeout | [Execution and placement](/agents/execution/) |
| Limits | Max steps, max tokens, deadline, daily USD, policy on limit, warning and extension knobs | [Budgets and limits](/agents/limits/) |
| Context | Spawn result head/tail, tool output spill settings, estimation and retry settings, model rate limits, compaction policy | [Models and context](/agents/context/) |
| Memory | Semantic index status, reading/relevance/writing/retrieval/consolidation/reminders/reflect/promote policy sections | [Agent memory](/agents/memory/) |
| Graph | ReAct or custom graph of nodes and edges | [Agent graph](/agents/graph/) |
| Subagents | Direct delegates and plugin agents; add from preset | [Subagents and delegation](/agents/subagents/) |
| Hooks | Lifecycle hooks, templates, dry-run test, last runs | [Agent hooks](/agents/hooks/) |
| Modes | Agent-local execution modes and install-from-preset | [Modes and mode presets](/agents/modes/) |

Delegate agents hide the Modes, Hooks, and Subagents categories; the Subagents category is hidden until the top-level agent has been saved once.
