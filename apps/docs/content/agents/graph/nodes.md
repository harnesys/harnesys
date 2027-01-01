---
title: "Graph node reference"
order: 1
description: "Every built-in graph node type: fields, defaults, runtime behavior, outputs, resume schemas, and validation rules."
---

## Overview

The editor palette exposes thirteen node types across four groups. The runtime also accepts registered `custom:*` nodes when the host supplies a `CustomNodeImpl`; an unregistered `custom:*` node fails the static check with `unsupported_node`, and at run time an unknown type fails with `node_unsupported`. Field labels below match the inspector; keys in code font are the JSON fields. Expression syntax is covered in [Graph expressions](/agents/graph/expressions/).

## Start and End

### Start (`core:start`)

The single entry node. It has no fields and no incoming edge; validation requires exactly one `core:start`. On every run and after a handoff onto a new agent, execution begins here.

On execution, Start normalizes the run input into state messages: a string input becomes a user message; an object input with `text` and/or `attachments` becomes a user message (an `input.messages` array is preserved when the state has no message array); `UserPromptSubmit` hooks may block with `user_prompt_blocked`. Start then records context events and completes with `$output = { input }`.

### End (`core:end`)

Terminal node with no outgoing edges; at least one `core:end` is required. It has one optional field:

| Field | Key | Notes |
| --- | --- | --- |
| Output | `output` | Expression evaluated on arrival. Empty uses the last entry of the message history. |

Before completing, End repairs dangling tool calls in the message history (each gets a `tool.skipped` event and "run ended before tool execution; no result recorded"), drops queued control state (`$state.spawns`, `$state.mapItems`) with a `control.dropped` note, emits the `Stop` hook (a `stop` effect ends the run with `stoppedByHook`; a `block` effect returns to the last Generate node with a `[stop-hook]` user message until `maxStopAttempts` is exhausted, recording `hook.stop_exhausted`), and may nudge back to the last Generate node when the memory policy requires a write (`[memory]` user message). A failed `output` expression falls back to the raw expression string. If the result is an object with `content` or `text`, that text becomes the `run.completed` text; otherwise the string result does. The result is the run's output.

## Generate (`llm:generate`)

Calls a model with one of the agent's prompts.

| Field | Key | Required | Notes |
| --- | --- | --- | --- |
| Prompt | `prompt` | yes | Prompt id; must exist in `agent.prompts`. Agent UI stores the Identity tab instructions under `main`. |
| Messages | `messages` | no | Must be a `$state.*` path expression; `$state.messages` is the running history. If omitted, the model gets no history messages. If the state key is missing, it is initialized from `input.messages` or `[]`. |
| Tools | `tools` | no | Omitted = all agent tools (`toolRegistry` keys). `[]` = no tools. A list = only those names; names the agent does not have are simply absent from the registry and not sent. |
| Model | `model` | no | Provider/model reference object (plus optional `effort` and `generation`). Blank uses the agent model when the definition has one; server-mapped agents store models on nodes. Every node is independent and never inherits settings from another node. |
| Output | `output` | no | JSON Schema for a structured reply. It adds a `[structured-output]` system prompt section and is sent as the provider's output schema. |

Runtime behavior:

- The prompt text is the agent prompt with `{$expr}` slots substituted; the system prompt also includes core conduct, pack instructions, runtime/environment lines, the static skills hint (when skills are enabled), structured-output section, prompt guidance, and the list of available tools. This full string plus the sorted tool set and output schema produces the provider prompt cache key — see [Graph templates](/agents/graph/templates/#prompt-caching-and-tool-sets).
- The node's model binding is resolved from `node.model`, falling back to the agent model. If no binding resolves, the run fails with `model_unresolved`. Provider fallback models configured on the agent are tried after the primary binding. A model without a context window and without `generation.contextWindowTokens` fails with `model_context_window_missing`.
- Messages are resolved from the `messages` path; the assistant reply is appended to that array as `{ role: "assistant", content, reasoning?, toolCalls?, finishReason, sources?, files?, usage? }`.
- `finishReason: "length"` triggers automatic continuation messages up to `generation.context` `lengthCutContinuations` (default 2), then a closing phase.
- With `output` set, the reply is parsed or taken from the provider's structured output and validated. Validation failures are repaired up to `structuredOutputRepairAttempts` (default 5), then the node completes with `structuredError`/`structuredIssues` instead of `structured`. Top-level properties of a valid structured object are copied onto `$output` (except `finishReason`, `text`, `toolCalls`).

`$output` is the model result object:

| Field | Meaning |
| --- | --- |
| `finishReason` | `"tool-calls"` when the model requested tools, `"stop"` on a normal reply, `"length"` when cut off. |
| `text` | Reply text, when present. |
| `reasoning` | Reasoning text, when the provider returns it. |
| `toolCalls` | Array of requested tool calls, when any. |
| `structured` | Validated structured value when `output` was set and valid. |
| `structuredRaw`, `structuredError`, `structuredIssues` | Raw structured value and validation details. |
| `sources`, `files`, `usage` | Provider metadata when present. |
| extra keys | Top-level structured properties when `structured` is an object. |

Generate emits `model.requested`, `model.completed` (with model, route-independent metadata, usage, and finish reason), `tool.requested` on `tool-calls`, and runs `PreModelCall`/`PostModelCall` hooks.

## Tool call (`tool:call`)

Executes tool calls. The schema is a strict XOR of two shapes; anything else fails `tool_call_shape`.

### Batch mode (editor: **Calls from the model**)

| Field | Key | Notes |
| --- | --- | --- |
| Calls | `calls` | Expression evaluating to an array of `{ name, args?, id?, ... }`, max 32 calls (`tool_call_limit`). Template default `$output.toolCalls`. |
| Concurrency | `concurrency` | `parallel` or `sequential`, or a `$` expression resolving to one of them (`concurrency_invalid` otherwise). |
| Barrier | `barrier` | Optional `{ "policy": "all" }`; any other policy fails `barrier_policy`. The runtime waits for all calls and only then exposes `$output.results`. During the node, reading `$output.results` fails with `output_not_ready`. |
| Ask before running | `approve` | Optional `{ tools: string[], reason: string, resumeSchema: JsonSchema }`. |

String values in `args` that start with `$` are expressions; other values are used as written. `id` defaults to `${runId}:${nodeId}:${idx}`. A batch containing any call whose tool side effect is mutating runs sequentially in emission order even when `concurrency` is `parallel`; pure-read batches run in parallel capped by the host concurrency limit.

### Fixed mode (editor: **Fixed tool call**)

A fixed call has `name` (the tool) and `args` (an object); it has no `calls` or `concurrency`. It runs with sequential concurrency and id `${runId}:${nodeId}:0`. In the inspector, **Args** is a list of key/value rows; a value that starts with `$` is an expression, otherwise valid JSON is sent as that JSON value (`123`, `true`, `"text"`) and anything else is sent as a plain string. The `Tool` dropdown lists the agent's tools; tools the agent cannot call are disabled, and an unavailable saved name is shown with `(not available to this agent)`.

### Approval and interrupts

When `approve` is present, calls to tools not listed in `approve.tools` run first without approval. Each call to a listed tool then parks the run with an `AskUserInterrupt` (`source: "approve"`, interrupt id `batch/<nodeExecutionId>/<callIdx>`, prompt = `approve.reason`, `resumeSchema` = `approve.resumeSchema`). A resume payload with `{ "approved": true }` runs the call; `approved: false` or a rejected run records `{ result: "skipped...", isError: true, skipped: true }` for that call. Completed calls are checkpointed in state under the node id so re-entering the node after an interrupt does not re-run them; the checkpoint is cleared when the node finishes. Calls that end without a result are recorded as `skipped: true`. In sandboxed runs approval is replaced by a denial result.

Tools themselves can also park the run: `WaitInterrupt` (source `tool_wait`), `AskUserInterrupt` from `ask_user` (default resume schema `{ text: string, optionIds: string[] }`), and permission asks raised by tool permission policies (`{ approved: boolean }`, or with `scope: "once" | "run" | "always"` in sandbox). Those are documented with tools and permissions; the node-level approval interrupt is the `approve` field.

### Output

`$output.results` is the array of `ToolCallResult`: `{ id, name, result, isError, input?, skipped?, cancelled?, approval?, pollDenied? }`. A fixed call includes `input`. Each call records a `tool.completed` or `tool.failed` event and updates the message history at the active `messages` path. Successful `agents_handoff` and `map` tool results write queued control state to `$state.handoffAgentId` and `$state.mapItems` (+ `mapInstruction`, `mapMaxTokensPerItem`); a legacy `agents_spawn_legacy` result is likewise recognized for `$state.spawns`. If the agent's graph has no matching control node, the tool call returns an explanatory error instead of queuing.

## Assign and Route

### Assign (`control:assign`)

Writes keys into run state.

| Field | Key | Notes |
| --- | --- | --- |
| Patch | `patch` | JSON object of key → value. A string starting with `$` is evaluated as an expression (falling back to the raw string on error). A string containing `{$...}` slots has each slot replaced with `String(value)` (failed slots are left as written). |

Each write goes through the state reducer for that key (`state.reducers[k] === "replace"` replaces; otherwise `deepMerge`, with arrays concatenated; a host `mergeState` hook can override). `$output` is `{ patched: string[] }` listing the keys written. The inspector edits `patch` as JSON and only applies valid JSON objects.

### Route (`control:route`)

Asks a model to pick one labeled route.

| Field | Key | Notes |
| --- | --- | --- |
| Instruction | `prompt` | Optional extra guidance for the decision model. `{$expr}` slots are substituted (values JSON-stringified). Empty uses the generic "Decide which single route fits the state best." instruction. |
| Routes | `routes` | Non-empty array of `{ key, label?, description? }`. `key` must match `[A-Za-z][A-Za-z0-9_-]*` and be unique. |
| Model | `model` | A model ref, or the sentinel string `org-decision` (inspector option **Org decision model (System One)**). Blank uses the agent model. |
| Min confidence | `minConfidence` | Number 0..1. |
| Fallback on error | `onError` | `fail` (default) or `default`. Inspector switch is on for `default`. |

Execution:

- The route model comes from `node.model` (`org-decision` resolves the organization's decision model: `models.decisionModel()` or the first enabled provider with a model of kind `decision`), else the agent model. No binding fails with `model_unresolved`.
- Model kind `decision` evaluates one choice question `route` whose criteria map each key to `label — description` (or the label/key); the state is passed as data. Chat models receive the same instruction text asking for JSON only `{"route": "<key>", "confidence": <0..1>}`, with a JSON output schema restricting `route` to the route keys.
- A key not in `routes`, an invalid answer, or a confidence below `minConfidence` (when confidence is reported) makes the decision unresolved. Chat-model confidence is self-reported; decision-model confidence is calibrated.
- Success sets `$output = { route: key, confidence? }` and records `model.completed` with `purpose: "graph.route"`, route, confidence, source, and usage.
- Failure with `onError: "default"` (and a non-aborted run) sets `$output = { route: null, fallback: true, error: { code, message } }` and records `model.failed`; the node then follows its edges, normally the unlabeled default edge. With `onError: "fail"` (or an aborted run) the run fails.

The inspector draws one port per route key, matched to edge conditions of the exact form `$output.route = "key"`, and a default port for all other outgoing edges. Validation warns `route_edge_missing` when no outgoing edge mentions a route key; the default edge catches it.

## Spawn and Handoff

### Spawn (`control:spawn`)

Starts child runs in background.

| Field | Key | Notes |
| --- | --- | --- |
| Calls | `calls` | Expression evaluating to an array of spawn calls, max 32 (`spawn_item_limit`). Template default `$state.spawns`. |

A spawn call is `{ agentId, input, budget, modeId?, permissions?, placement?, workspace?, sourceIds?, sourceLevels?, spawnId? }`. `budget` is required per call and may contain only a positive integer `maxSteps`; `maxTokens`, `deadlineMs`, `policy`, and any other budget key are rejected (`spawn_budget_invalid`), and the effective quota is `{ ...targetAgent.budget, ...call.budget }`. Targets may be top-level agents or the current agent's own delegates; other agents' delegates, unknown agents, and unknown modes are denied into `$output` with an error code (`spawn_target_missing`, `spawn_mode_missing`). `workspace` is validated (`spawn_workspace_invalid`).

Execution:

- The node evaluates `calls`, validates the call shapes (`spawn_calls_shape`, `spawn_budget_required`, `spawn_budget_invalid`, etc.), emits `agent.spawned` for each started child, and starts every accepted target in background through the thread's background spawn registry. It continues immediately. Each child's settle report enters the parent thread as a steering message and wakes a new run; a background note is appended to the message history listing the started spawn IDs.
- Attempted spawn IDs are tracked in state (`spawnStarted`) so re-entering the node does not start the same call twice. `$state.spawns` is cleared when the node finishes.
- `$output` is the array of **denied** children only (`{ agentId, spawnId, output: null, error: { code, message } }`), and each denial also records `agent.failed`; when all targets start it is `[]`.
- Spawn is rejected in sandboxed runs (`spawn_in_sandbox`) and on fleet-placed runs without thread report wiring (`spawn_unavailable_placed`). Spawned children inherit the parent's auto-mode classifier port, and each call is judged against the child agent's own settings. Standard agents delegate with the `agents_spawn` tool (durable child threads); the legacy `agents_spawn_legacy` schema is not registered by the standard agents pack and only queues calls for graph spawn handling when a legacy result is processed. A custom graph drives `control:spawn` from its own `$state.spawns` state (for example an Assign node or custom tool).
- Fields `barrier`, `concurrency`, `maxConcurrency`, `timeoutMs`, `onTimeout` are deprecated: compilation drops them with warning `spawn_deprecated_field`.

See [Subagents and delegation](/agents/subagents/) for the delegation model.

### Handoff (`control:handoff`)

Moves the thread to another agent and continues in that agent's graph.

| Field | Key | Notes |
| --- | --- | --- |
| Agent id | `agentId` | String agent id or expression returning one. Template default `$state.handoffAgentId`. |
| Input | `input` | What the next agent receives: a `$` expression or an object whose values that start with `$` are expressions. Template default `$state.messages`. |

Execution resolves the target agent (live refresh so agents created earlier in the run are visible), loads its graph, compiles it, rebuilds its tool registry and capability set, emits `agent.handoff` (`metadata: { agentId, handoff: true }`), appends the assistant note `Thread handed off to you. You own the conversation from here.`, sets `$output = { agentId }`, clears `$state.handoffAgentId`, and jumps to the target graph's `core:start` node. The origin thread stays the same. The target continues only if it resolves; constraints:

- Handoff is not allowed in sandboxed runs (`handoff_in_sandbox`), onto the current agent (`handoff_self`), onto a delegate (`handoff onto a delegate is not allowed: <id>`), or when the current speaker does not know the target (`handoff_target`).
- The target definition must resolve a model (`model` or `models`). The server mapper populates `model` from the target graph's primary model-bearing node, so a graph-modeled target resolves normally; a target with no model fails with `handoff_model_unresolved`.

`agents_handoff` only queues a target when the graph contains a `control:handoff` node.

## Goto and Map

### Goto (`control:goto`)

Jumps unconditionally.

| Field | Key | Notes |
| --- | --- | --- |
| Target | `target` | Node id or expression resolving to a node id. Required (`goto_target`). |

The target expression is evaluated; if it throws or the result is not an existing node id, the run fails with `goto_target_missing`. Goto does not need an outgoing edge and does not use edges; the runtime counts a step and checks the budget after the jump. Outgoing edges from Goto are still allowed by validation (only `core:end`, `control:goto`, and `control:yield` are exempt from the outgoing-edge rule) but are ignored when Goto jumps.

### Map (`control:map`)

Fans out over a list of items.

| Field | Key | Notes |
| --- | --- | --- |
| Items | `items` | Expression evaluating to an array, max 32 items (`map_item_limit`). Template default `$state.mapItems`. |
| Body | `body` | Non-empty array of node ids, unique, none in another Map body. Must contain a `control:yield`; cannot contain `core:end`, `control:map`, or `control:handoff`. Edges from body nodes must stay inside the body (`map_escape`). |
| Enter | `enter` | First body node; must be in `body`. |
| Concurrency | `concurrency` | `parallel`, `sequential`, or a `$` expression resolving to either. |
| Barrier | `barrier` | Optional `{ "policy": "all" }`; anything else fails `barrier_policy`. |
| Instruction | `instruction` | Optional text (1..8000 characters) prepended for each worker; `$item` and `$index` are replaced literally. |
| Max tokens per item | `maxTokensPerItem` | Optional integer ≥ 1; truncates each worker's `content` to `maxTokensPerItem * 4` characters. |
| Timeout ms | `timeoutMs` | Optional positive number; aborts all workers after this many milliseconds. |
| On timeout | `onTimeout` | `fail` (default) or `partial`; requires `timeoutMs`. |

Each item runs a child graph: the parent body nodes plus a synthetic `core:start` connecting to `enter`, and parent edges whose endpoints are both in the body. `control:yield` body nodes are rewritten to `core:end` carrying the yield value. The worker state clones the parent state, removes `spawns`, `handoffAgentId`, `mapItems`, `mapInstruction`, `mapMaxTokensPerItem`, and `$resume`, and empties `messages`. The worker input is `Map item [<index>]:\n<item>` (objects pretty-printed as JSON) with the instruction prepended when set; without an instruction it appends `Respond with the result for this item only.` The worker has **no tools** — it runs sandboxed with an empty tool registry, ignores skills, and is budgeted with the parent agent budget forced to `policy: "error"` (or `maxSteps: 50`). A worker that ends with tool calls fails with `map_item_tool_call`; an empty or non-text reply fails with `map_item_empty`.

Queued map state (`$state.mapItems` written by the `map` tool) can override the node's `items`; `$state.mapInstruction` and `$state.mapMaxTokensPerItem` override the node's instruction and limit when set. The queue is cleared when the node finishes.

`$output = { results: MapResultItem[] }` where each item is `{ index, item, output, error?: { code, message } }`. Timeout with `onTimeout: "fail"` records the run as `timed_out` with code `map_timeout`; with `partial` the completed items are kept, unfinished items carry `{ code: "timeout", message: "map timed out" }`, and results are returned. The node emits `map.started`, `map.item.started`/`completed`/`failed`, and `map.completed`, and appends a results message to the active message history.

## Yield, Wait, Interrupt

### Yield (`control:yield`)

Terminates one Map worker.

| Field | Key | Notes |
| --- | --- | --- |
| Value | `value` | Optional `$` expression; becomes that item's result. Empty uses the worker's last reply. |

Yield is only valid inside a Map body; elsewhere it fails validation (`yield_outside_map`) and at run time (`yield_outside_map`). A non-expression value fails `yield_value`.

### Wait (`control:wait`)

Parks the run in `waiting` state in one of three modes. Exactly one of `delayMs`, `untilMs`, or `awaitKey` may be set (`wait_mode`); `timeoutMs` is not valid with sleep.

| Mode | Fields | Behavior |
| --- | --- | --- |
| Sleep | `delayMs` (1..604,800,000 ms) or `untilMs` (`$` expression resolving to a finite epoch ms) | Parks with a timer. When the timer fires, the run resumes with `$resume = { timedOut: false, cause: "timer" }`. An incoming message can preempt sleep with `cause: "message"`. |
| Gate | no sleep field; optional `timeoutMs`, `onTimeout` (`fail` \| `continue` \| `interrupt`), `resumeSchema` | Parks as `needs_input` (`source: "wait"`) waiting for a human answer validated against `resumeSchema` (default `{ "type": "object", "properties": { "timedOut": { "type": "boolean" } } }`). With `timeoutMs`: `fail` fails the run (`wait timed out`), `continue` resumes with `{ timedOut: false, cause: "timer" }`, `interrupt` turns the timeout into a human ask with `reason` and `resumeSchema`. `onTimeout` requires `timeoutMs`; the default with a timeout is `fail`. |
| Await | `awaitKey` (`$` expression resolving to a non-empty string) plus required `timeoutMs` | Parks with `wakeKey`. Resumes with `{ timedOut: false, cause: "signal" }` when the signal settles (`issue:<issueId>` when the issue's latest execution is no longer active, or a key marked fired in the signal store), or when `wake(wakeKey)` is called. On timeout: `continue` (default for Await) resumes with `{ timedOut: true, cause: "timer" }`; `fail` fails the run; `interrupt` asks a person. |

`reason` overrides the interrupt reason (default `wait`). Wait is blocked in sandboxed runs (`sandbox_blocked`) and does not change `$output`; outgoing edges run after resume, and `$resume` holds the payload. The UI warns when `Await key` has no `Timeout ms` ("otherwise the run fails when it reaches this node"); the runtime error is `wait_await_timeout`. Validation codes are `wait_mode`, `wait_delay` (`delayMs must be >= 1` / exceeds max), and `wait_timeout` (`timeoutMs must be >= 1`, invalid `onTimeout`, `onTimeout` requires `timeoutMs`).

### Interrupt (`control:interrupt`)

Pauses the run for human input.

| Field | Key | Notes |
| --- | --- | --- |
| Reason | `reason` | One of `human_review`, `policy`, `uncertain_effect`, `definition_migrated`, `work`, `wait`. Default in the palette is `human_review`. |
| Resume schema | `resumeSchema` | Required JSON Schema for the payload a person submits. Default in the palette is `{ "type": "object" }`. |

Execution sets status `needs_input`, stores the interrupt (`source: "interrupt"`, reason, schema, node id, current output), emits `interrupt.triggered`, and stops the run until it is responded to or rejected. On response, the submitted payload is validated against `resumeSchema` (AJV; failure code `resume_validation_failed`), becomes `$resume`, and the node's outgoing edges run. A rejection sets `$resume = null`. Interrupt is blocked in sandboxed runs (`sandbox_blocked`). The inspector edits `resumeSchema` as JSON; invalid JSON is ignored.

## Outputs and resume schemas

| Node | `$output` | Notes |
| --- | --- | --- |
| `core:start` | `{ input }` | Input also normalized into `$state.messages`. |
| `core:end` | `output` expression, else last message | Completes the run. |
| `llm:generate` | Model result object (see Generate) | `text`, `toolCalls`, `finishReason`, `structured`, usage, etc. |
| `tool:call` | `{ results: ToolCallResult[] }` | Batch result array; fixed call includes `input`. |
| `control:assign` | `{ patched: string[] }` | Keys written to state. |
| `control:route` | `{ route, confidence? }` or `{ route: null, fallback: true, error }` | Fallback only when `onError: "default"`. |
| `control:spawn` | `SpawnDeniedItem[]` | Denied children only; `[]` when all started. |
| `control:handoff` | `{ agentId }` | After the jump, `$output` is the target's start output. |
| `control:goto` | Unchanged | Jumps to `target`. |
| `control:map` | `{ results: MapResultItem[] }` | One entry per item. |
| `control:yield` | Worker result | Only inside a Map body. |
| `control:wait` | Unchanged from before the node | Payload is in `$resume`. |
| `control:interrupt` | Unchanged from before the node | Payload is in `$resume`. |

Resume payload schemas used by graph runs:

- `control:interrupt`: the node's `resumeSchema`.
- `control:wait`: the node's `resumeSchema` or `{ type: "object", properties: { timedOut: { type: "boolean" } } }`; runtime wake payloads add `cause` (`"timer" | "signal" | "message" | "respond"`).
- `control:wait` await timeout with `interrupt`: the node's `resumeSchema`; the human response is validated and placed in `$resume`.
- `tool:call` batch approval: `approve.resumeSchema`. The inspector default is `{ "type": "object", "properties": { "approved": { "type": "boolean" } }, "required": ["approved"] }`.
- Tool permission asks: `{ approved: boolean }` (sandbox: plus optional `scope: "once" | "run" | "always"`).
- `ask_user`: `{ text?: string, optionIds?: string[] }` unless the tool supplies its own schema.

## Validation rules

The editor runs `validateStructural` plus `validateMapWaitNodes`. Compilation (`compile`/`compileOrThrow`) adds the same diagnostics and rejects errors with `agent_invalid`; `check()` adds static checks when tools, providers, custom nodes, or the agent roster are supplied.

| Code | Severity | Trigger / message |
| --- | --- | --- |
| `start_count` | error | `expected exactly 1 core:start, got N` |
| `end_count` | error | `expected at least 1 core:end, got N` |
| `edge_endpoint` | error | Edge `from` or `to` is not a node id. |
| `expr_syntax` | error | Expression fails to parse (edges, node fields, prompt/assign interpolation slots). |
| `outgoing_required` | error | Any node except `core:end`, `control:goto`, `control:yield` has no outgoing edge. |
| `missing_default` | error | A node has conditional edges but no unconditional edge. |
| `default_edge` | error | More than one default edge, or a default edge is not last. |
| `prompt_missing` | error | Generate `prompt` is not in `agent.prompts`. |
| `messages_path` | error | `messages` is not a pure `$state.*` path. |
| `output_key_reserved` | warning | Generate output schema property uses a reserved key. |
| `route_routes_required` | error | Route has no routes. |
| `route_key_invalid` / `route_key_duplicate` | error | Route key not matching `[A-Za-z][A-Za-z0-9_-]*` / repeated. |
| `route_edge_missing` | warning | No outgoing edge condition mentions the route key; the default edge catches it. |
| `route_min_confidence` | error | `minConfidence` not a number 0..1. |
| `route_on_error` | error | `onError` not `fail` or `default`. |
| `tool_call_shape` | error | `tool:call` is neither fixed (`name`+`args`, no `calls`/`concurrency`) nor batch (`calls`+`concurrency`, no `name`/`args`). |
| `barrier_policy` | error | `barrier.policy` not `"all"`. |
| `goto_target` | error | Goto target missing or empty. |
| `expr_path` | error | `$state.<key>` used where `state.initial` exists but does not define `<key>`. |
| `cycle_budget` | error | Graph has a cycle but no `budget.maxSteps` or `budget.deadlineMs`. |
| `budget_policy` / `budget_value` | error | Budget policy not `ask`/`error`; maxSteps/maxTokens/deadlineMs not positive. |
| `unreachable` | warning | Node not reachable from Start (Map body nodes count as reachable when the Map is). |
| `spawn_targets_dynamic` | warning | Spawn `calls` is not a literal JSON array (filtered out of the editor issue list). |
| `yield_outside_map` | error | `control:yield` id not in any Map body. |
| `yield_value` | error | Yield `value` set but not a `$` expression. |
| `map_fields` | error | Missing items, empty/invalid body, duplicate body id, empty body entry, or a body node shared by two Maps. |
| `map_items_dynamic` | warning | Items not a literal JSON array (filtered out of the editor). |
| `map_item_limit` | error | Literal items array longer than 32. |
| `map_body_unknown` / `map_nested` / `end_in_map_body` / `handoff_in_map_body` | error | Body references unknown node, another Map, End, or Handoff. |
| `map_enter` | error | Missing `enter` or `enter` not in `body`. |
| `concurrency_invalid` | error | Map concurrency not `parallel`/`sequential` or a `$` expression. |
| `map_timeout` | error | Invalid `timeoutMs`, invalid `onTimeout`, or `onTimeout` without `timeoutMs`. |
| `map_instruction` | error | Instruction empty or longer than 8000 characters. |
| `map_max_tokens` | error | `maxTokensPerItem` not an integer ≥ 1. |
| `map_escape` | error | Edge from a Map body node leaves the body. |
| `map_no_yield` | error | Map body has no `control:yield`. |
| `wait_mode` | error | Sleep fields combined, `timeoutMs` with sleep, invalid `untilMs`, `onTimeout` with sleep, or `onTimeout: "interrupt"` with sleep. |
| `wait_delay` | error | `delayMs` < 1 or exceeds 7 days. |
| `wait_timeout` | error | `timeoutMs` < 1, invalid `onTimeout`, or `onTimeout` without `timeoutMs`. |
| `spawn_deprecated_field` | warning | Compilation drops deprecated spawn fields. |
| `tools_unresolved` | error (`check`) | Node references a tool not in the registry. |
| `model_unresolved` | error (`check`) | Node or agent model cannot be resolved; `org-decision` with no enabled decision model and `onError` not `default`. |
| `unsupported_node` | error (`check`) | Unknown node type or unregistered `custom:*`. |
| `handoff_target` | error (`check`) | Static handoff `agentId` does not resolve. |
| `duplicate_hitl` | error (`check`) | The same tool appears twice in `approve.tools`. |

Runtime failure codes you may see from graph execution include `agent_invalid`, `no_matching_edge`, `model_unresolved`, `model_context_window_missing`, `goto_target_missing`, `node_unsupported`, `yield_outside_map`, `map_timeout`, `map_items_shape`, `map_item_limit`, `map_item_tool_call`, `map_item_empty`, `spawn_*`, `handoff_*`, `wait_*`, `concurrency_invalid`, `tool_call_limit`, `tool_call_shape`, `output_not_ready`, `sandbox_blocked`, and `user_prompt_blocked`.
