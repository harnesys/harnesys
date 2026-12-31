---
title: "Agent graph editor"
order: 0
description: "The visual editor for an agent's graph: canvas controls, node palette, inspector, live validation, templates, and JSON import/export."
---

## Where the graph is edited

An agent's control flow is stored in its config as `graphJson`: a map of node ids to node definitions, an ordered edge list, and an optional `primary` node id. The default model exposed for the composer and other non-graph features is the model on the `primary` `llm:generate` node.

The editor is available in two places:

- **Configure agent → Graph** (the `Graph` category in the agent dialog, described as "ReAct graph of this agent."). Saving the agent dialog stores the graph together with the rest of the agent.
- **Agent inspector → Graph trace** has an **Open graph editor** button (pencil icon) on the trace map. This opens the editor in its own dialog with **Cancel** and **Save graph** buttons. Saving calls the agent update for `graphJson` only and shows the toast `Graph saved`.

Agents created through the server API without a `graphJson` get the server-built ReAct graph described in [Graph templates](/agents/graph/templates/). A stored agent record with no `graphJson` resolves to the server's four-node fallback ReAct graph at run time.

## Canvas and layout

The graph pane has the canvas in the middle, a toolbar pinned to the top, the node palette on the left, and an 18rem-wide side panel on the right.

- **Pan and zoom:** drag the canvas to pan. Toolbar buttons are **Zoom out**, **Zoom in**, **Fit graph to view**, **Auto** (arranges nodes automatically), and the layout direction toggles **TB** (top to bottom) and **LR** (left to right). Changing direction re-runs automatic layout and clears manually placed edge labels.
- **Nodes:** drag a node to move it. Drag a palette item onto the canvas to place it at the drop point (nodes stay where dropped); click a palette item to add it and let automatic layout position the graph. A new node is connected automatically: except for **Start**, a new node is inserted before the source's default edge when one exists (the default edge becomes source → new node → old target), otherwise a plain source → new node edge is added. The source is the Start node, or the first non-End node when there is no Start.
- **Node ids:** new ids are derived from the type suffix: `start`, `end`, `generate`, `call`, `assign`, `route`, `spawn`, `handoff`, `goto`, `map`, `yield`, `wait`, `interrupt`, then `-2`, `-3`, … on collision.
- **Edges:** drag from a node's output dot to another node to draw an edge. Select an edge to edit its `Condition` in the inspector. Press Delete to remove the current node or edge selection. Condition labels are drawn on the edge (truncated at 30 characters) and can be dragged along the line; the position is stored in `layout.labels`. Edges without a condition are drawn dashed.
- **Route ports:** edges leaving a Route node are attached to a route port when the condition matches exactly `$output.route = "key"` (`key` matching `[A-Za-z][A-Za-z0-9_-]*`); any other edge from a Route uses the default port.
- **Positions and direction** are stored in `layout` (`rankdir`, `positions`, optional `labels`). Loading a graph whose nodes have no stored position runs automatic layout and fits the view.

## Palette and inspector

The palette has a search box with placeholder **Add node** that filters by node label, type, or summary, and groups nodes as **Core** (Start, End), **LLM** (Generate), **Tool** (Tool call), and **Control** (Assign, Route, Spawn, Handoff, Goto, Map, Yield, Wait, Interrupt). Hovering an item shows its label, type, and description. Every palette item is a real node type; the full field and output reference is [Graph node reference](/agents/graph/nodes/).

The right panel header switches between **Inspector** and **Guide**:

- **Inspector** shows node or edge fields. With nothing selected it says `Select a node or edge on the canvas to edit it.` and lists issues. Selecting a known node shows its label and type, the description, a **Node id** field ("Name other nodes can refer to, for example as a Goto target."), and type-specific fields. Renaming updates edge endpoints and the primary node id; it does not rewrite references stored inside expressions, Map `body` lists, or Goto targets. Duplicate or empty ids are ignored.
- Unknown node types (for example an imported `custom:*` node) show `This node type is not known to Studio. Edit it as JSON.` and a **Node (JSON)** editor; the JSON is only applied when it parses to an object with a string `type`.
- Expression fields have a `$` button that opens **Insert variable** with suggestions derived from the node types earlier in the graph, the node types present, and whether the field is inside a Map body. Edges show `Edge`, `from → to`, and a **Condition** field.
- Model-bearing nodes (**Generate** and **Route**) have a **Model** selector, effort and generation fields, and the note "Blank knobs use the provider default. This node never inherits another node or the agent." Generate nodes also have a **Default node** switch: "The composer and non-graph services use this node's model as the agent default."
- **Generate → Tools** is a segmented control **All agent tools**, **Selected**, **None**. The picker lists the agent's tools from Capabilities → Tools, marks non-callable ones with the reason (deferred tools get a `deferred` chip), and lists stale names under "Not available to this agent". A cache line below reads either `Same tools as the agent: safe for provider prompt caching.` or `Differs from the agent’s tools by N. A step on this node resets the provider prompt cache.` When the agent is unsaved or its tools cannot be loaded, the control falls back to a comma-separated tool-name input (`empty = all tools`).
- **Guide** has three tabs: **Basics**, **Expressions**, and **Nodes**, containing the runtime rules, expression roots and syntax, and the node catalog descriptions.

## How a run flows

Every run starts at the single `core:start` node and follows edges until a `core:end` node completes the run. Each node performs one step and exposes its result as `$output` to the next edge condition or node.

Edges from a node are evaluated in stored array order. The first edge whose condition evaluates to true is taken. An edge with no `when` always matches; a condition that throws (for example a missing path) is treated as false and skipped. If no edge matches, the run fails with `no_matching_edge`.

```mermaid
flowchart TD
  S["core:start"] --> N["Execute current node"]
  N --> O["Expose node result as $output"]
  O --> E{"Evaluate edges in stored order"}
  E -->|"first condition that is true"| T["Move to target node"]
  E -->|"no edge matches"| F["Run fails: no_matching_edge"]
  T -->|"core:end"| Done["Run completes"]
  T -->|"another node"| N
```

The graph compiler (`compileOrThrow`) rejects graphs that have validation errors with error code `agent_invalid` before the run starts.

Graphs may contain cycles — the ReAct loop is one — but a graph with a cycle must also set `budget.maxSteps` or `budget.deadlineMs`; see [Budgets and limits](/agents/limits/). Agents created without a graph receive the default budget `{ maxSteps: 50, policy: "ask" }` (delegates force `policy: "error"`). Every node execution counts as a step.

Hooks `NodeStart` and `NodeEnd` fire around node execution. When the agent's config enables `observability.graphTrace`, the runtime records `graph.trace` events for `node.started`, node completion, edge selection (including `when`), jumps, and route decisions. The Agent inspector → **Graph trace** pane has a `Record graph trace` toggle, a run selector, a map of the traced nodes and edges, and a step sequence. With tracing off it shows `Tracing is off. Turn on Record graph trace, then send a message to inspect node transitions and routing decisions.` With no traced run it shows `No traced run yet. Send a message — the next graph run will appear here.` Event shapes are listed in [Events](/reference/events/).

Some nodes are disabled in sandboxed runs (delegate children, map workers): `control:interrupt` and `control:wait` fail with `sandbox_blocked`, `control:spawn` with `spawn_in_sandbox`, and `control:handoff` with `handoff_in_sandbox`. A run placed on a fleet worker cannot start background spawns and fails with `spawn_unavailable_placed`.

## Expressions

Edge conditions and node fields use a small expression language with roots `$input`, `$state`, `$output`, `$resume`, `$item`, and `$index`, operators, `exists()` and `length()`, and `{$expr}` interpolation inside prompt and patch strings. The syntax, evaluation rules, path errors, and examples are documented in [Graph expressions](/agents/graph/expressions/). The inspector's suggestion popup and the Guide's **Expressions** tab show the same roots and syntax.

## Templates

The toolbar's **Templates** menu replaces the current nodes and edges after confirmation (**Replace the graph**; nothing is saved until you save). Four templates are available: **ReAct**, **ReAct with subagents**, **Router**, and **Map over items**. Their node graphs, edges, and defaults are described in [Graph templates](/agents/graph/templates/).

## Validation

The editor validates the graph on every edit with the structural validator (`validateStructural` plus the Map/Wait rules) and shows diagnostics that have a `graph.*` path. Two informational warnings are filtered out of the editor: `spawn_targets_dynamic` and `map_items_dynamic`.

- **Errors** are shown in red and mark the node or edge; **warnings** are amber. The header badge shows the total count with a tooltip such as `2 errors, 1 warnings`. The issue list below the inspector is clickable: selecting an issue selects and centers the node or edge.
- With no issues the overview reads `No issues. The graph is ready to save.`
- Validation errors block saving: the standalone graph editor disables **Save graph** and shows "Fix N graph errors before saving"; the agent configuration dialog disables Save while the edited graph has errors, and the server also rejects invalid `graphJson` on create and update with an `invalid agent graph` validation error. Warnings do not block saving or compilation.
- Blank model-bearing nodes are filled from the organization default model on create and on save/update; if no usable organization default model is configured, the save fails with an actionable validation error.

The full diagnostic code list, including Map/Wait checks, harness cycle budget rules, and the additional static checks in `check()` (unresolved tools or models, unknown node types, static handoff target, duplicate approval tools) is in [Graph node reference](/agents/graph/nodes/) under Validation rules.

## JSON import and export

The toolbar has **Export graph as JSON** and **Import graph from JSON** buttons.

Export downloads the current document as `<agent-name>-graph.json` (lowercase, non-alphanumeric runs collapsed to `-`, fallback `agent-graph.json`). The file contains:

```json
{
  "nodes": { "start": { "type": "core:start" }, "think": { "type": "llm:generate", "prompt": "main", "messages": "$state.messages", "model": { "provider": "openai", "model": "gpt-5" } } },
  "edges": [{ "from": "start", "to": "think" }],
  "layout": { "rankdir": "TB", "positions": { "start": { "x": 0, "y": 0 }, "think": { "x": 0, "y": 80 } } },
  "primary": "think"
}
```

`layout.labels`, `primary`, and `toolPolicy: "explicit"` are optional. Import parses the file with this schema:

- `nodes` must be an object whose values are objects with a string `type` (other fields are kept as written); an empty `nodes` object fails with `Graph has no nodes`.
- `edges` must be an array of `{ from: string, to: string, when?: string }`. Edges whose `from` or `to` is not a node id are dropped and counted; the toast reports `N dangling edges dropped`.
- A `primary` that does not name an existing node is dropped. Invalid JSON or schema errors show **Import failed** with the failing path and message, for example `nodes.think.type: Required`.

A successful import replaces the canvas immediately, fits the view, and clears selection; it is not persisted until you save the dialog. Exported files from one agent can be imported into another, including `custom:*` nodes, which remain editable only as JSON.
