---
title: "Your first agent"
description: "Create an agent from a preset, review its graph, choose capabilities, set limits and access, test it in a thread, and share or schedule it."
order: 5
---

# Your first agent

## Pick a preset

The onboarding **Add agents** step offers agent presets from the system library. **Genie**
(`harnesys/genie`, chief-of-staff) is marked **Default** and always selected; you can tick other
presets and click **Create**, optionally select extra presets in the future, or click **Skip for
now**.

To add an agent later:

1. Open **Settings → Members** and click **New agent** (requires `agent.manage`).
2. The **Presets** dialog opens filtered to agents. Use the search field or origin filters
   **All**, **Mine**, **System**, **Registry**. Pick a preset card to open its detail panel and
   click **Create agent**, or click **New from scratch** to open an empty configuration dialog.
   **Import** accepts JSON/ZIP preset archives.
3. The agent configuration dialog opens with the preset body loaded as a draft. Edit any
   category, then save. Saving creates the agent and applies the draft fields, capabilities, and
   graph.

Two built-in presets ship under `apps/server/assets/presets/agents`:

- **Genie** — a chief-of-staff agent with modes, delegation, broad capability packs, and
  subagents such as Scout 2, Writer, Verifier, Memory Researcher, Web Scout, Board Master,
  Dashboard Master, Automation Master, Org Master, Workflow Master, Eval Master, and Platform
  Master.
- **Coder** — a single-purpose coding agent with `read_file`, `write_file`, `edit_file`,
  `delete_file`, `list_dir`, `glob`, `grep`, and `shell`, secret redaction on tool output, and a
  threshold-summary compaction policy.

Preset IDs are namespaced; system presets use `harnesys/<slug>`. You can save any configured
agent back out as a preset from the configuration dialog footer (**Save as preset**). See
[Presets](/agents/presets/) and [Agent creation](/agents/create/).

## Understand the starter graph

Every agent's behavior is defined by a graph stored on the agent. A configured agent can open
the **Graph** category in the configuration dialog to see and edit nodes and edges on a canvas;
each node has a type and fields, edges can carry `when` expressions, and the graph has a primary
model node whose model follows the agent's default model.

A new graph (the default ReAct loop with subagent branches) contains:

| Node | Type | Role |
| --- | --- | --- |
| `start` | `core:start` | Entry point. |
| `think` | `llm:generate` | Sends `$state.messages` to the prompt named `main`; marked as `primary`. |
| `act` | `tool:call` | Executes `$output.toolCalls` in parallel. |
| `spawn` | `control:spawn` | Starts queued subagent calls from `$state.spawns`. |
| `handoff` | `control:handoff` | Hands the thread to `$state.handoffAgentId`. |
| `end` | `core:end` | Ends the run. |

Edges connect `start → think`; `think → act` when `$output.finishReason = "tool-calls"`;
`think → end` on `stop` and as a fallback; `act → spawn` when `$state.spawns` is non-empty;
`act → handoff` when `$state.handoffAgentId` is set; `act → think` to continue the loop;
`spawn → handoff` when `$state.handoffAgentId` is set; `spawn → think`; and `handoff → end`. The
editor's **ReAct** template is the smaller four-node loop without spawn and handoff. Presets may
add nodes such as `control:map`, `control:yield`, `control:route`, or waits, plus preset-specific
layout positions. The graph category flags validation issues and provides node palettes,
templates, and an inspector. See [Graph](/agents/graph/) and [Graph templates](/agents/graph/templates/).

## Choose capabilities

In the agent dialog, open **Capabilities**. It has four tabs:

- **Tools** — enable capability packs and individual tools. Tools can be direct or deferred; the
  pane exposes counts, pack assignments, and per-tool gates (`allow`, `ask`, `deny`) where the
  agent supports overrides. Delegates cannot take agent-management packs.
- **Plugins** — grant installed plugins to this agent.
- **MCP** — select organization MCP servers the agent may call.
- **Skills** — select organization/system skills the agent can load.

Additional categories on the left:

- **Identity** — name, role, instructions, department, owner, model selection, and generation
  settings.
- **Access** — shared sources with per-source level **—** (no access), **Read**, or **Edit**, plus
  **Rules** for always-allowed and denied exceptions. All agents can work in the org workspace.
- **Auto mode** — per-agent override of the organization classifier: inherit/enable/disable,
  classifier model (decision or chat), and policy prompt.
- **Self-administration and permissions** — the Tools tab includes the self-administration toggle
  and permission map; changes to an agent by another agent can require an `agent_change`
  approval.

See [Capabilities](/agents/capabilities/), [Tools](/tools/), and [Skills](/skills/).

## Set limits and access

Open **Limits** to set per-run and per-day budgets. Fields map directly to enforcement:

| Field | Meaning |
| --- | --- |
| **Max steps** | Hard cap on turns in a single run; blank means no cap. |
| **Max tokens** | Combined input and output token cap per run; blank means no cap. |
| **Deadline, sec** | Wall-clock limit per run; blank means no deadline. |
| **Daily USD** | Daily spending cap for this agent; blank means no cap. |
| **Warn at steps left** | Notify the user when this many steps remain; blank means no warning. |
| **Extend by, %** | Extension percentage offered when the user approves more budget; blank means no extension. |
| **When a limit is hit** | **Ask** pauses the run and requests approval to continue; **Error** fails the run immediately. |

Other controls:

- **Execution** chooses the execution profile (including the default local option), working
  directory/workspace reference, and isolation where supported.
- **Context** configures compaction thresholds; **Memory** configures memory policy and pins;
  **Modes** defines named modes with their own instructions, tools, packs, and permissions;
  **Hooks** binds handlers to agent lifecycle events; **Subagents** manages delegates and spawns.
- Organization-level **Limits** and **Usage** settings constrain concurrency and budgets across
  agents; permission rules in **Access → Rules** narrow tools for this agent. See
  [Limits](/agents/limits/), [Modes](/agents/modes/), and [Permissions](/tools/permissions/).

## Test in a thread

For an agent like Coder, attach a project source first (see
[Projects](/workspace/projects/) and [Sources](/knowledge/sources/)). Then:

1. From the desk home click **New thread** (or open **Threads** and create one for the agent).
2. Pick the agent in **New chat**; use **Start new chat** for a fresh thread or open your latest
   chat for that agent.
3. Send a small task. Watch the transcript for the run's model steps, tool calls, and results.
   Open the thread's agent panel or **Configure agent** to adjust instructions, graph, or access
   based on what happened.
4. If a tool call requires approval, answer the inline card or open **Inbox** and decide.
5. Use thread settings (gear) to set a **Title**, manage **Members**, toggle **Share with org**,
   set context files, history/responder options, mute, download diagnostics, archive, or delete.

See [Threads and runs](/threads/), [Desk → Threads](/desk/threads/), and
[Inbox](/desk/inbox/).

## Share and schedule

- **Share a thread.** Thread settings expose **Share with org** for chat and group threads:
  when on, anyone in the organization can read the thread; when off, only thread members can.
  Membership is managed in the same panel; direct messages keep their two participants. A
  thread can also be muted or archived instead of deleted.
- **Share an agent.** Agents appear in the shared actor directory; assign ownership, department,
  and source access. Team structure and escalation policies live under
  [Structure](/agents/teams/) and [Issue dispatch](/work/dispatch/). Save reusable
  configurations as [presets](/agents/presets/).
- **Schedule work.** From the home **New automation** action or the **Automations** sidebar
  menu, choose **New automation**, pick a trigger kind, and configure the target. An automation
  can run an agent in a new dedicated thread or an existing thread (shared with that thread's
  workspace and queue), run a workflow, or run pre/post scripts; it stores its own instructions,
  workspace, and scripts. Triggers include schedules and external events depending on installed
  integrations/add-ons. See [Automations](/automation/), [Schedules](/automation/schedules/),
  and [Webhooks](/automation/webhooks/).

For a board-driven flow, create an issue board and add a rule that assigns an agent when a card
enters a column; see [Boards](/work/boards/) and [Rules](/work/rules/).
