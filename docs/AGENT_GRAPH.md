# Agent graph editor (Studio)

The Graph tab of an agent (`apps/webui/src/features/manage-agent`) edits the agent's `graph`: a set of nodes and the edges between them. This page explains what the editor shows and where the rules come from.

## Layout

- **Palette (left).** Every node type with a label and a search box. Hover an item for a description. Drag it onto the canvas to place it where you drop it, or click it to add it and arrange the whole graph. Either way the new node is connected automatically.
- **Canvas.** Nodes and edges. An edge with a condition shows the condition as a label; an edge without a condition is dashed and is the fallback. A red or amber dot on a node marks an error or a warning.
- **Inspector (right).** Edits the selected node or edge. Each field has a short explanation. Expression fields have a `$` button that lists the variables available in that place and inserts one at the cursor. Problems with the selected node are shown in the inspector; with nothing selected, the inspector lists every problem and clicking one highlights it on the canvas.
- **Guide (book icon in the inspector header).** Replaces the inspector with a short guide: how a run flows, the ReAct loop, models, tools and prompt caching, canvas controls, issues, an expression reference and one section per node type.
- **Toolbar (top center).** `Templates` replaces the graph with a starter (asks for confirmation); zoom and fit buttons; `Auto` arranges the graph; `TB` / `LR` switch the layout direction; JSON export and import.

## How a run flows

1. The run starts at `core:start`. `$input` holds the text that started it.
2. Each node runs and writes its result to `$output` for whatever reads it next.
3. The edges leaving a node are tried in order. The first edge whose `when` is true is taken. An edge without `when` always matches, so it is the fallback and must come last. A condition that fails to evaluate counts as false.
4. The run ends at `core:end`. If `output` is empty, the result is the last entry of the message history.

Source of these rules: `packages/harnesys/src/application/graph-edges.ts` (`matchOutgoing`).

On the canvas an edge that goes back to an earlier node (a loop) is drawn around the nodes through a side lane, and two edges between the same nodes are drawn as separate lines. A cyclic graph cannot be drawn without any crossing; `Auto` keeps crossings to a minimum. Edge labels are placed on a free stretch of their edge, away from nodes and from each other. Drag a label to move it: the edge bends to pass through it. `Auto` and `TB` / `LR` reset label positions.

## Expressions

Conditions and several node fields are expressions evaluated by `packages/harnesys/src/application/expr-eval.ts`.

| Root | Meaning |
|---|---|
| `$input` | Text that started the run; inside a Map worker, the current item |
| `$state.<path>` | Run state. `$state.messages` is the running message history |
| `$output.<path>` | Result of the node that just ran |
| `$resume` | Payload a person submitted to resume an Interrupt or Wait node |
| `$item`, `$index` | Current item and its position; only inside a Map body |

Operators: `= == != > < >= <= && || !`, parentheses, string and number literals, array indexing (`$state.list[0]`). Functions: `exists(path)` and `length(path)`. Inside prompt and route instruction text, `{$state.key}` is replaced with the value.

The Generate node's `messages` must be a `$state.*` path; the only value the engine reads is `$state.messages`.

## Fields that are easy to get wrong

- **Generate, Tools.** Three modes. `All agent tools` leaves the `tools` key out and sends every tool the agent has. `Selected` writes `tools: [names]` and sends exactly those names. `None` writes `tools: []` and the model gets no tools from that node. The list is the agent's tools from Capabilities → Tools; a name the agent does not have is kept in the graph, shown as "not available to this agent", and dropped when the run starts. Until the agent is saved (or when its tools cannot be loaded) the field is a comma-separated text input and names are not checked.
- **Generate, Model.** Blank uses the organization default model; the server fills it in when the agent is saved.
- **Route, Model.** Blank uses the agent default model; **Org decision model (System One)** writes `model: "org-decision"` and resolves the organization decision model at run time (pinned in Settings → Memory, otherwise the first enabled decision model).
- **Route, Fallback on error.** On writes `onError: "default"`: if the route model is not attached, unavailable, fails, or returns no valid route, the node skips routing and takes its default edge with `$output.route = null`, `$output.fallback = true` and `$output.error`. Off fails the run.
- **Wait, Await key.** An expression that must evaluate to a non-empty string. It requires Timeout ms, otherwise the run fails at that node. Delay, Until and Await key are mutually exclusive.
- **Map, Body.** Node ids that run once per item. The worker must reach a Yield node.

## Tools and prompt caching

A node's tool set must come from the agent's tools (Capabilities → Tools). The inspector under a Generate node's Tools field compares the node's effective tool set with the agent's callable tools:

- Same set (`All agent tools`, or `Selected` with exactly the callable names): "Same tools as the agent: safe for provider prompt caching."
- Otherwise: "Differs from the agent's tools by N. A step on this node resets the provider prompt cache."

The provider receives the tools alphabetically, but the tool list is also embedded in the system prompt. A Generate node with a narrower or different set changes the prompt prefix, so a run that moves between Generate nodes with different tool sets resets the provider prompt cache on each switch. Deferred tools are hidden from the model until `load_tools` is called.

## Tool call node

A `tool:call` node has one of two shapes. The inspector's Mode switch converts between them and keeps every other key on the node.

| Mode | Shape | Runs |
|---|---|---|
| Calls from the model | `{ type: 'tool:call', calls, concurrency }` | The array `calls` evaluates to; `$output.toolCalls` takes the calls the previous Generate node asked for. `concurrency` is `parallel`, `sequential` or an expression |
| Fixed tool call | `{ type: 'tool:call', name, args }` | One call to `name` with `args` |

The structural validator requires one shape or the other: a batch needs `calls` and `concurrency`, a fixed call needs `name` and `args`. A node with both or neither is shown as JSON.

In a fixed call an argument value that is a string starting with `$` is evaluated as an expression; every other value is sent as is. The args editor types a value as text: valid JSON is stored as written (`123` is a number, `true` is a boolean, `"text"` is a string, `{…}` and `[…]` are an object and an array), anything else is stored as the plain string. Rows with an empty key are not written.

**Approval** (batch only). With `Ask before running` on, the node gets `approve: { tools, reason, resumeSchema }`. Calls whose name is in `tools` run one by one, and each pauses the run until a person answers the `reason` prompt with `{ approved: boolean }`; calls to other tools run first without approval. Turning it off removes `approve`. `resumeSchema` is kept when the node already has one, otherwise it is `{ type: 'object', properties: { approved: { type: 'boolean' } }, required: ['approved'] }`.

## Node outputs

| Node | Output |
|---|---|
| `llm:generate` | `text`, `toolCalls`, `finishReason` (`tool-calls`, `stop`, `length`), `usage` |
| `tool:call` | `results` |
| `control:route` | `route` (key of the chosen route), `confidence`; on a fallback `route: null`, `fallback: true`, `error: { code, message }` |
| `control:assign` | `patched` |
| `control:spawn` | children that were denied; empty when all started |
| `control:handoff` | `agentId` |
| `control:map` | `results` |
| `control:wait` | none; after a timeout that pauses the run, `$resume.timedOut` is `true` |

## Control nodes and the tools that feed them

The model queues control actions through tools; the node reads the queue from state.

| Node | Reads | Typical edge condition into the node |
|---|---|---|
| `control:spawn` | `$state.spawns`, set by the legacy `agents_spawn_legacy` tool (disabled) | `exists($state.spawns) && length($state.spawns) > 0` |
| `control:handoff` | `$state.handoffAgentId`, set by the `agents_handoff` tool | `exists($state.handoffAgentId) && $state.handoffAgentId` |
| `control:map` | `$state.mapItems` | `exists($state.mapItems)` |

A Map node lists its `body` node ids. Every worker starts at `enter` and must reach a `control:yield` node. Body nodes need an edge from `enter` to the yield node; `core:end`, `control:handoff` and `control:map` cannot be in a body. The standard edge into the body is `enter → next body node → yield`.

## Templates

| Template | Graph |
|---|---|
| ReAct | Think (Generate) → tool calls → back to Think; answer → End. Same as the default graph |
| ReAct with subagents | ReAct plus Spawn and Handoff branches after the tool node |
| Router | A Route node sorts requests into a direct answer or the ReAct loop |
| Map over items | ReAct plus a Map fan-out over the items the model queued |

Templates live in `apps/webui/src/features/manage-agent/model/agent-graph-templates.ts`. Applying one replaces the graph in the editor; nothing is saved until the agent is saved.

## Issues

The editor runs the engine's own validator (`validateStructural` from `packages/harnesys/src/application/validate.ts`) on every edit and shows the diagnostics that point at `graph.nodes.*` and `graph.edges*`:

- **Errors** stop the run, for example a condition with a syntax mistake or a node with no outgoing edge.
- **Warnings** do not stop it, for example a node no edge can reach.

Two validator warnings are hidden in the editor because they are the normal way to use the nodes: `spawn_targets_dynamic` and `map_items_dynamic` (the call list comes from state). The `cycle_budget` error is also hidden: the server always supplies a run budget.

## Where things live

| Concern | File |
|---|---|
| Node catalog (labels, groups, defaults) | `apps/webui/src/features/manage-agent/model/agent-graph-catalog.ts` |
| Document ↔ canvas conversion, default graph | `apps/webui/src/features/manage-agent/model/agent-graph-document.ts` |
| Field help, expression reference, guide text | `apps/webui/src/features/manage-agent/model/agent-graph-help.ts` |
| Validator adapter | `apps/webui/src/features/manage-agent/model/agent-graph-issues.ts` |
| Templates | `apps/webui/src/features/manage-agent/model/agent-graph-templates.ts` |
| Agent tools for node fields (status, picker list, tool-set drift) | `apps/webui/src/features/manage-agent/model/agent-graph-node-tools.ts`, `apps/webui/src/features/manage-agent/ui/use-graph-agent-tools.ts` |
| Tool call node shapes, approval, args | `apps/webui/src/features/manage-agent/model/agent-graph-tool-call.ts` |
| Generate node Tools field, tool picker | `apps/webui/src/features/manage-agent/ui/agent-graph-tools-field.tsx`, `apps/webui/src/features/manage-agent/ui/agent-graph-tool-picker.tsx` |
| Tool call node editor | `apps/webui/src/features/manage-agent/ui/agent-graph-tool-call-fields.tsx` |
| Editor state | `apps/webui/src/features/manage-agent/ui/agent-graph-pane.tsx` |
| Inspector and guide | `apps/webui/src/features/manage-agent/ui/agent-graph-side-panel.tsx` |

Field help and the expression reference are the single source for the inspector, the variable picker and the guide. Change a text there, not in a component.
