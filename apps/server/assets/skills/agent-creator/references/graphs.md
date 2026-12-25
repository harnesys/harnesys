# Agent Creator — Handoff and Custom Graphs

Reference for `agent-creator` §7. Load when using `agents_handoff`, inspecting the default graph, or authoring/validating a custom agent graph.

## 7. Handoff and custom graphs

`agents_handoff({ agentId })` passes the current thread to another top-level agent: same run, message history preserved, the graph jumps to `control:handoff`, limits come from the target's stored budget, counters keep their values. Use it for ownership ("Coder owns this fix now"), not for parallel research (that is spawn).

The default graph the host stores when `graph` is omitted (you rarely need to write this by hand):

```json
{
  "nodes": {
    "start":   { "type": "core:start" },
    "think":   { "type": "llm:generate", "prompt": "main", "messages": "$state.messages" },
    "act":     { "type": "tool:call", "calls": "$output.toolCalls", "concurrency": "parallel" },
    "spawn":   { "type": "control:spawn", "calls": "$state.spawns" },
    "handoff": { "type": "control:handoff", "agentId": "$state.handoffAgentId", "input": "$input" },
    "end":     { "type": "core:end" }
  },
  "edges": [
    { "from": "start", "to": "think" },
    { "from": "think", "to": "act", "when": "$output.finishReason = \"tool-calls\"" },
    { "from": "think", "to": "end" },
    { "from": "act", "to": "spawn", "when": "exists($state.spawns) && length($state.spawns) > 0" },
    { "from": "act", "to": "handoff", "when": "exists($state.handoffAgentId)" },
    { "from": "act", "to": "think" },
    { "from": "spawn", "to": "handoff", "when": "exists($state.handoffAgentId)" },
    { "from": "spawn", "to": "think" },
    { "from": "handoff", "to": "end" }
  ]
}
```

Write a custom graph only for shapes the loop cannot express (forced pipelines, fixed tool calls, conditional exits). Node types: `core:start`, `core:end` (optional `output` expr), `llm:generate` (`prompt`, optional `messages` as `$state.*`, required `model`, `tools`, `output` JSON schema), `control:route` (routes; `model` is a model ref or `"org-decision"` for the org System One decision model, optional `onError: "default"` to skip routing via the default edge when the route model is unavailable or fails), `tool:call` (fixed `name`+`args` XOR batch `calls`+`concurrency`, optional `approve`), `control:assign` (`patch`), `control:goto`, `control:spawn`, `control:map`, `control:handoff`, `control:wait`, `control:interrupt`, `control:yield`. A `control:map` body is text-only: it runs one model call per item with no tool registry, so keep the body to `llm:generate` (set `tools: []`) plus `control:yield`; a tool call fails that item.

Validation you must satisfy (errors otherwise):

- Exactly one `core:start`; at least one `core:end`.
- Every node except `core:end` / `control:goto` / `control:yield` needs an outgoing edge.
- From any node with conditional (`when`) edges there must be exactly one default (no `when`) edge and it must be listed last.
- Cycles require `budget.maxSteps` or `deadlineMs`.
- `barrier.policy` must be `"all"` (enforced on `tool:call` batches at validation and on `control:map` at run); `onTimeout` requires `timeoutMs` (`control:map` — a `control:spawn` node carries just `type` and `calls`; removed spawn fields are stripped at compile with a visible diagnostic).
- `llm:generate.prompt` must exist in prompts; via tools that is always `"main"`. `messages` must be a `$state.*` path.
- `control:spawn` inside a sandboxed definition is rejected at run start (`spawn_in_sandbox`).
- Warnings (not fatal): unreachable nodes, non-static parallel spawn targets.

Expression language in `when`/`patch`/`args`: paths (`$input.x`, `$state.x`, `$output.x`, `$resume.x`), literals, `!`, `&&`, `||`, `=`, `==`, `!=`, `>`, `<`, `>=`, `<=`, parentheses, `exists($path)`, `length($path)`. There is NO arithmetic: `"$state.attempts + 1"` fails to parse. Reserved output keys to avoid: `input`, `state`, `output`, `resume`, `messages`, `toolCalls`, `finishReason`, `text`.

Example: a fixed pipeline (no loop, so no budget required, though you should still set one):

```json
{
  "nodes": {
    "start": { "type": "core:start" },
    "plan":  { "type": "llm:generate", "prompt": "main" },
    "save":  { "type": "tool:call", "name": "memory_write",
               "args": { "action": "write", "text": "$output.text", "scope": "long", "key": "digest" } },
    "end":   { "type": "core:end", "output": "$output.text" }
  },
  "edges": [
    { "from": "start", "to": "plan" },
    { "from": "plan", "to": "save" },
    { "from": "save", "to": "end" }
  ]
}
```
