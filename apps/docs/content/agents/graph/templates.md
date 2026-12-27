---
title: "Graph templates"
order: 3
description: "The four editor templates, the default graph the server builds for new agents, and how node tool sets affect provider prompt caching."
---

## Overview

The editor toolbar's **Templates** menu has four entries. Applying one asks **Replace the graph with <label>?** ("The current nodes and edges are replaced. Nothing is saved until you press Save.") and swaps the canvas document; saving is still a separate step. Every template starts with `start` (`core:start`), a `think` node (`llm:generate`, `prompt: "main"`, `messages: "$state.messages"`), and `end` (`core:end`).

## ReAct

Label **ReAct**, description: "The model thinks, calls tools when needed, and answers. The default graph."

Nodes:

| Id | Type | Fields |
| --- | --- | --- |
| `start` | `core:start` | — |
| `think` | `llm:generate` | `prompt: "main"`, `messages: "$state.messages"` |
| `act` | `tool:call` | `calls: "$output.toolCalls"`, `concurrency: "parallel"` |
| `end` | `core:end` | — |

Edges in evaluation order:

| From | To | Condition |
| --- | --- | --- |
| `start` | `think` | — (default) |
| `think` | `act` | `$output.finishReason = "tool-calls"` |
| `think` | `end` | `$output.finishReason = "stop"` |
| `think` | `end` | — (default fallback for other finish reasons such as `length`) |
| `act` | `think` | — (default) |

The loop works because Generate exposes `finishReason` and `toolCalls`, and Tool call executes `$output.toolCalls` then returns to `think`. The contract leaves `primary` unset; the editor's first save does not invent one unless an edit sets it, and the Graph inspector's **Default node** switch picks the `llm:generate` node whose model the composer uses.

## ReAct with subagents

Label **ReAct with subagents**, description: "ReAct plus branches for spawn calls queued in $state.spawns and for handing the thread to another agent (agents_handoff)."

Adds two nodes to the ReAct graph:

| Id | Type | Fields |
| --- | --- | --- |
| `spawn` | `control:spawn` | `calls: "$state.spawns"` |
| `handoff` | `control:handoff` | `agentId: "$state.handoffAgentId"`, `input: "$state.messages"` |

Edges in order:

| From | To | Condition |
| --- | --- | --- |
| `start` | `think` | — |
| `think` | `act` | `$output.finishReason = "tool-calls"` |
| `think` | `end` | `$output.finishReason = "stop"` |
| `think` | `end` | — |
| `act` | `spawn` | `exists($state.spawns) && length($state.spawns) > 0` |
| `act` | `handoff` | `exists($state.handoffAgentId) && $state.handoffAgentId` |
| `spawn` | `think` | — |
| `handoff` | `end` | — |
| `act` | `think` | — |

The order matters: the two conditional branches leave `act` before the default `act → think`. Spawn starts children in background and returns to `think`; Handoff switches the thread to the target agent and jumps to the target graph's Start, so its `end` edge is not followed. `$state.handoffAgentId` is written by the `agents_handoff` tool result during the preceding Tool call; `$state.spawns` is a graph state key the custom graph populates when using `control:spawn` (standard agents delegate with the `agents_spawn` tool instead). See [Graph node reference](/agents/graph/nodes/) for the call shapes and errors.

## Router

Label **Router**, description: "A decision model sorts each request: simple ones get a direct answer, complex ones go through the ReAct loop."

Nodes:

| Id | Type | Fields |
| --- | --- | --- |
| `start` | `core:start` | — |
| `route` | `control:route` | `routes`: `simple` (label `Simple`, description "Answerable in one reply without tools.") and `complex` (label `Complex`, description "Needs tools, files, or several steps."); `prompt` omitted; `model` omitted |
| `answer` | `llm:generate` | `prompt: "main"`, `messages: "$state.messages"` |
| `think` | `llm:generate` | shared ReAct node |
| `act` | `tool:call` | shared ReAct node |
| `end` | `core:end` | — |

Edges in order:

| From | To | Condition |
| --- | --- | --- |
| `start` | `route` | — |
| `route` | `answer` | `$output.route = "simple"` |
| `route` | `think` | `$output.route = "complex"` |
| `route` | `end` | — (fallback for unresolved route or null/fallback output) |
| `answer` | `end` | — |
| `think` | `act` | `$output.finishReason = "tool-calls"` |
| `think` | `end` | `$output.finishReason = "stop"` |
| `think` | `end` | — |
| `act` | `think` | — |

Because the template omits `route.model`, the router uses the agent's model unless you pick a model or **Org decision model (System One)** in the inspector. `minConfidence` is unset, and `onError` is unset (fail the run on routing failure). Turn **Fallback on error** on to make routing failures take the default `route → end` edge with `$output = { route: null, fallback: true, error }`. The template does not set `primary`; choose a Default node in the inspector if the composer should use one of the Generate nodes.

## Map over items

Label **Map over items**, description: "ReAct plus a fan-out: when the model queues items, a worker handles each one in parallel and the model wraps up."

Nodes:

| Id | Type | Fields |
| --- | --- | --- |
| `start` | `core:start` | — |
| `think` | `llm:generate` | shared ReAct node |
| `act` | `tool:call` | shared ReAct node |
| `map` | `control:map` | `items: "$state.mapItems"`, `enter: "map_item"`, `body: ["map_item", "map_done"]`, `concurrency: "parallel"`, `barrier: { "policy": "all" }` |
| `map_item` | `llm:generate` | `prompt: "main"`, `messages: "$state.messages"` |
| `map_done` | `control:yield` | no value (worker result is the model's last reply) |
| `end` | `core:end` | — |

Edges in order:

| From | To | Condition |
| --- | --- | --- |
| `start` | `think` | — |
| `think` | `act` | `$output.finishReason = "tool-calls"` |
| `think` | `end` | `$output.finishReason = "stop"` |
| `think` | `end` | — |
| `act` | `map` | `exists($state.mapItems)` |
| `map` | `think` | — |
| `map_item` | `map_done` | — |
| `act` | `think` | — |

The `map` tool run in `act` writes `$state.mapItems`, so `act → map` fires before the default `act → think`. Each worker runs `map_item` then `map_done` (rewritten to a worker End); tools are unavailable inside the worker, so `map_item` should answer in plain text. After the fan-out, `$output.results` is available to the next `think` step, which continues the conversation with the results message appended. As with the other templates, `primary` is unset.

## Graph built on agent creation

Agents created through the server without an explicit graph receive `buildReactGraph()` from `apps/server/src/app/application/agents/react-preset.ts`, which differs from the editor's **ReAct** template:

- Nodes: `start`, `think` (Generate `main`/`$state.messages`), `act` (Tool call `$output.toolCalls` parallel), `spawn` (control:spawn `$state.spawns`), `handoff` (control:handoff `agentId: "$state.handoffAgentId"`, `input: "$state.messages"`), `end`. `primary` is `"think"`.
- Edges: `start → think`; `think → act` when `$output.finishReason = "tool-calls"`; `think → end` when `$output.finishReason = "stop"`; `think → end` default; `act → spawn` when `exists($state.spawns) && length($state.spawns) > 0`; `act → handoff` when `exists($state.handoffAgentId)`; `act → think`; `spawn → handoff` when `exists($state.handoffAgentId)`; `spawn → think`; `handoff → end`.
- The graph is stored with each model-bearing node seeded with the organization's default model at creation (`resolveOrgDefaultModelRef`). If no default model is set, agent creation fails with "Set a default model in Settings → Integrations → Providers before creating agents or graph nodes". The default budget is `{ maxSteps: 50, policy: "ask" }`; delegates with an `ask` policy are forced to `error`.
- The handoff input is `$input` here, while the editor template uses `$state.messages`.

The server's fallback when an agent record has no `graphJson` is the four-node `start`/`think`/`act`/`end` graph with `primary: "think"`.

## Prompt caching and tool sets

Provider prompt caches key on the request prefix. Harnesys computes its own stable `promptCacheKey` (`promptCacheKeyOf` in `packages/harnesys/src/application/llm-cache-key.ts`) from a SHA-256 of:

| Part | Source |
| --- | --- |
| `agentId` | Agent id |
| `provider`, `model` | Bound model for the node |
| `systemPrompt` | Assembled system prompt (core conduct, interpolated prompt, pack instructions, runtime lines, static skills hint, structured-output section, prompt guidance, tools section) |
| `toolSetDigest` | SHA-256 of the sorted tool names plus each tool's wire `name`, `description`, and `input` schema |
| `outputSchema` | The Generate node's `output` schema, when set |

Consequences for graph design:

- A Generate node with **All agent tools** (omitted `tools`) sends every tool the agent can call; the inspector says `Same tools as the agent: safe for provider prompt caching.` A **Selected** subset or **None** (`[]`) changes both the tool schema digest and the system prompt's available-tools section. The inspector warning states it directly: `Differs from the agent’s tools by N. A step on this node resets the provider prompt cache.` The difference count compares the node's effective tool names against the agent's callable tools; order does not matter, and unknown names are ignored.
- Two Generate nodes with the same agent, model, system prompt, tool set, and output schema reuse the same cache key even if they have different node ids. Steps on the same node with unchanged state interpolation reuse it as well; changing model, prompt interpolation results, tool set (including deferred tools becoming loaded), or output schema creates a new key.
- Deferred tools are excluded from the tool list until loaded, so a `load_tools` step that reveals deferred tools changes `toolNames` and the digest on the next call.
- A Route node has its own model and no tools; it is not part of the Generate cache key.
- Keep the default "All agent tools" on looping Generate nodes (ReAct `think`) when a node does not need a narrower set; every step on a differently tooled node is a new prefix for the provider. The same applies to switching a node's model: that changes the `model` part of the key.
- The runtime reports `promptCacheKey` and `toolSetDigest` in the `model.stats` event for inspection. The full system-prompt assembly and provider caching behavior are described with model settings in [Models and context](/agents/context/).
