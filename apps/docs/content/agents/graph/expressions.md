---
title: "Graph expressions"
order: 2
description: "The expression language used by graph edge conditions, node fields, and prompt interpolation: roots, operators, functions, errors, and examples."
---

## Overview

Graph expressions are short strings evaluated by `evalExpr` in `packages/harnesys/src/application/expr-eval.ts`. They are used for edge `when` conditions, node fields such as `messages`, `items`, `calls`, `target`, `agentId`, `patch` values, `output`, `value`, and `awaitKey`, and inside `{$...}` slots in prompts and patches.

## Roots and variables

| Root | Meaning | Availability |
| --- | --- | --- |
| `$input` | The input that started this run (string or object). Inside a Map worker it is the generated item prompt text; use `$item` for the item value. | Everywhere. |
| `$state` | Run state object. Exposes `messages` plus any keys written by Assign, state initial values, or control queues. | Everywhere. |
| `$output` | Result of the previous node, or the current node's in-progress output where defined. | Everywhere; edges see the completed source node's output. |
| `$resume` | Payload submitted to resume an Interrupt, Wait, or approval interrupt. Set for the resumed Wait/Interrupt node's outgoing edge evaluation (and, for tool approval/permission/`ask_user` resumes, visible to that tool node during execution); cleared before the next node runs. Outside a resume it is `null`. | Everywhere. |
| `$item` | The current Map item. | Only inside a Map body; accessing it outside throws `unknown_path`. |
| `$index` | Zero-based position of the current Map item. | Only inside a Map body; accessing it outside throws `unknown_path`. |

Paths support dot notation and bracket access:

```text
$state.messages
$state.ticket.priority
$state.list[0]
$state.map["customer name"]
$output.results[0].isError
$item.title
```

- Dot segments must start with a letter or `_` and continue with letters, digits, or `_`.
- Bracket access accepts a quoted string (single or double quotes) or an integer index, including negative indexes in syntax; negative indexes always fail the bounds check at evaluation.
- Spaces inside bracket segments are skipped (`$state.list[ 0 ]`).
- A path that cannot resolve (missing property, wrong container type, out-of-bounds index, non-object, or `$item`/`$index` outside a Map body) throws an error with code `unknown_path`. `$input`, `$output`, `$resume`, and `$state` exist as roots even when their value is `null`.

`$state` keys used in expressions are checked at validation time when the agent definition has `state.initial`: every `$state.<key>` in edge conditions, `messages`, tool `calls`/`args`, Assign `patch`, Goto `target`, Spawn `calls`, Handoff `agentId`/`input`, and prompt interpolation must name a top-level key present in `state.initial`, or validation reports `expr_path` (`state key "<key>" not in state.initial`). The check is skipped when `state.initial` is empty or absent.

The runtime queues three control-tool state keys that expressions commonly read:

| State key | Written by | Read by |
| --- | --- | --- |
| `$state.spawns` | Graph state (for example an Assign node or custom tool; legacy `agents_spawn_legacy` tool result) | Spawn node `calls` |
| `$state.handoffAgentId` | `agents_handoff` tool result | Handoff node `agentId` |
| `$state.mapItems` (`mapInstruction`, `mapMaxTokensPerItem`) | `map` tool result | Map node `items` (and instruction/limit overrides) |

## Operators

| Precedence (high to low) | Operators | Semantics |
| --- | --- | --- |
| Primary | literals, paths, `( expr )`, `exists(path)`, `length(path)` | Values. |
| Unary | `!` | Logical negation: `!value` returns `!Boolean(value)`. |
| Multiplicative / additive | — | Not supported; there is no arithmetic. |
| Comparison | `>`, `<`, `>=`, `<=` | JavaScript relational comparison of the two evaluated operands. Numbers are the intended use. |
| Equality | `=`, `==`, `!=` | Strict equality/inequality (`===`/`!==`). `=` and `==` are synonyms. |
| And | `&&` | Short-circuit. Returns the left operand when it is falsy, otherwise the right operand (not coerced to boolean). |
| Or | `\|\|` | Short-circuit. Returns the left operand when truthy, otherwise the right operand. |

Literals: single- or double-quoted strings with `\n`, `\t`, `\r` escapes (any other backslash sequence yields the escaped character), numbers (integers and decimals, optional leading `-`), `true`, `false`, and `null`. Unknown identifiers are syntax errors; there are no variables other than the six `$` roots and no array/object literals.

## Functions

Only two functions exist, and each takes a single path argument, not an arbitrary expression:

- `exists(path)` — returns `true` when the path resolves to any value (including `null`), and `false` when resolution fails with `unknown_path`. Syntax errors still throw.
- `length(path)` — returns the character length of a string, the number of elements of an array, or the number of own keys of a non-null object. Any other value fails with `length not countable at <path>`.

```text
exists($state.spawns) && length($state.spawns) > 0
exists($state.handoffAgentId) && $state.handoffAgentId
exists($output.structured) && length($output.structured.items) > 0
```

## Interpolation

Slot interpolation is separate from expression evaluation:

- **Prompts and Route instruction** use `substitutePrompt`: every `{$...}` is replaced with `JSON.stringify(evalExpr(inner))`. Strings therefore appear quoted (`"urgent"`), numbers and booleans unquoted, objects as JSON. A slot whose expression fails is left literally as written. Compilation still validates the inner expression syntax and `$state` keys.
- **Assign patch values** use a simpler replacement: a string that itself starts with `$` is evaluated as a full expression (falling back to the raw string on error). Otherwise, a string containing `{$...}` replaces each slot with `String(value)` (no JSON quoting; failed slots stay literal). The pattern is not applied recursively to non-string values, and only top-level string values in `patch` are processed.
- **Map instruction** is not expression-interpolated: `$item` and `$index` are plain textual placeholders replaced for each item (`renderMapInstruction`), and the item text is pretty-printed JSON for non-strings. The worker also receives `$item`/`$index` as expression roots in body nodes.
- **Generate prompt interpolation** uses the slots available at that node: `input`, `state`, node `output`, and `resume: null`.

## Conditions and edges

Edge conditions are boolean expressions evaluated when execution leaves the source node. The runtime evaluates outgoing edges in order:

1. An edge with no `when` matches unconditionally and is taken immediately.
2. Otherwise the condition is evaluated; a truthy result takes the edge.
3. If evaluation throws (for example `unknown_path` or a syntax error that slipped past validation), the error is swallowed and that edge is skipped.
4. If no edge matches, the run fails with `no_matching_edge`.

Validation enforces the same ordering contract: if a node has any conditional edge it must also have exactly one unconditional edge, and that default edge must be last (`missing_default`, `default_edge`). Conditions in `when` are still parsed and `$state` keys are checked even when they are not statically boolean.

Common condition shapes:

```text
$output.finishReason = "tool-calls"
$output.finishReason = "stop"
$output.route = "simple"
exists($state.spawns) && length($state.spawns) > 0
exists($state.handoffAgentId) && $state.handoffAgentId
exists($state.mapItems)
```

Route nodes derive their labeled output ports from conditions matching exactly `$output.route = "key"` with a valid route key. Any other edge from a Route is drawn on the default port. When an Interrupt or Wait node is resumed (or rejected), its outgoing edge conditions are evaluated with `$resume` set to the submitted payload (or `null` on rejection).

## Examples

Use the previous model reply as a summary in state:

```json
{
  "type": "control:assign",
  "patch": {
    "summary": "$output.text",
    "route": "$output.route",
    "label": "Finished {$state.ticket} with {$output.text}"
  }
}
```

With `$output.text = "Done"` and `$state.ticket = "T-14"`, `summary` becomes `Done`, and `label` becomes `Finished T-14 with Done` (`String` interpolation, no quotes). The same `{$state.ticket}` inside prompt text would become `"T-14"` with JSON quotes because prompts use `JSON.stringify`.

Call a fixed tool with path-derived arguments:

```json
{
  "type": "tool:call",
  "name": "read_file",
  "args": {
    "path": "$state.targetPath"
  }
}
```

A string arg or patch value that begins with `$` is always parsed as an expression (there is no escape for a leading `$`), so literal values that start with `$` must come from state or be transformed before use.

Guard a spawn branch and consume the queue:

```text
Edge act → spawn: exists($state.spawns) && length($state.spawns) > 0
Spawn node calls: $state.spawns
```

Loop over generated items with a Map body:

```json
{
  "type": "control:map",
  "items": "$state.mapItems",
  "enter": "map_item",
  "body": ["map_item", "map_done"],
  "concurrency": "parallel",
  "barrier": { "policy": "all" },
  "instruction": "Summarize item $index: $item",
  "timeoutMs": 60000,
  "onTimeout": "partial"
}
```

Inside `map_item` (a Generate node), `$item` and `$index` are available to expressions; `map_done` is a Yield node whose optional `value` expression becomes that item's result in `$output.results`.
