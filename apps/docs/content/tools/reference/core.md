---
title: "Core and control tools"
order: 7
description: "Core loop, plan, image generation and decision model tools."
---

# Core and control tools

Tools in this page come from the `core` pack (`ask_user`, `map`, `wait`, `my_inbox`), the `plan` pack, `image`, and `decision`.

## Core loop tools

| Tool | Group | Side effect | Default gate | Policy key |
| --- | --- | --- | --- | --- |
| `ask_user` | core | none / interactive | allow | `tool:ask_user` |
| `map` | control | none / interactive | allow | `tool:map` |
| `wait` | control | none / interactive | allow | `tool:wait` |
| `my_inbox` | core | read / write | allow | `tool:my_inbox` |

### `ask_user`

Asks the human a question and parks the run. Input: `prompt` (string, required), optional `options` array of `{ id, label }` (both non-empty strings), optional `multi` boolean. The resume schema is built from the options and allows free text. When resumed, the result is the selected option labels and/or text joined with ` · ` (or `answered`). In a sandbox the tool returns a sandbox-denial error instead of parking; otherwise it throws `AskUserInterrupt` with an ask id. Do not use it for confirmations that a tool's own approval gate handles.

### `map`

Queues a fan-out over `items` for a graph `control:map` node. Input: `items` (array, required, max 32), optional `instruction` (non-empty template with `$item`/`$index`, max 8,000 chars; overrides the node default), optional `maxTokensPerItem` (integer ≥ 1, per-item output budget). Each worker is a text-only model call that sees only its item plus the shared instruction and cannot call tools; a tool call fails that item. The tool returns `{ items, count, instruction?, maxTokensPerItem? }`; results arrive as Map results in context when the graph has a `control:map` node, and without one the call fails with that reason. Prefer it for parallel same-graph work; a run ending before the node drains posts a Map results-dropped note. In a sandbox it returns a sandbox-denial text.

### `wait`

Parks the run on a timer or the deprecated signal mode. Provide exactly one of `delayMs` (integer 1 ms–7 days) or `signal` (`"<kind>:<id>"`, e.g. `issue:<issueId>`) plus optional `timeoutMs` for a signal wait (default 30 minutes). An incoming message (subscription fire, human reply, background report) preempts a `delayMs` pause. On resume returns `{ resumed: true, timedOut, cause: 'signal' | 'timer' | 'respond' | 'message' }`. If background subagents or terminal jobs in the thread are still running, the call is refused with `poll_loop_denied: ... do not wait or poll; continue independent work or end your turn`. Parking on the issue this run is itself dispatched to is rejected. Never use `wait` for `agents_spawn` children or background jobs; their completion posts a message or starts a new run. Only available on top-level runs (sandbox returns a denial).

### `my_inbox`

Reads and acknowledges the acting agent's inbox.

- `action: "list"` returns the latest notifications and marks them delivered (`deliveredAt`). `limit` 1–50 (default 20), `includeRead` includes read items. Items carry `shared: true` for shared org notices (never acknowledged here) and `shared: false` for personal notifications, plus a source name and absolute `sourcePath` when the run host can resolve it, otherwise both `null` with `sourceUnavailable: true`.
- `action: "acknowledge"` requires `ids` from a previous list and marks personal ids read (`readAt`); shared org notices and ids not owned by the caller are returned in `skipped`. Missing ids returns `{ error: 'my_inbox acknowledge needs ids from a previous list result' }`.

## Plan tools

`plan` manages the current thread's execution plan. Group `plan`; side effect `write` with `sideEffectFor` making `get` a read; default gate `ask` for writes, `allow` for `get`.

```json
{ "action": "save", "overview": "Ship auth middleware", "items": [
  { "title": "Add session store", "description": "Redis-backed sessions in src/auth", "subagentRole": "coder" }
] }
```

| Action | Input | Behavior |
| --- | --- | --- |
| `save` | `overview` (string), `items` non-empty array of `{ id?, title, description, subagentRole? }` | Create or overwrite the thread plan. Existing items matched by `id` keep their id, status and `resultNote`; new items start pending. `subagentRole` is a free-form role hint (suggested `explore`, `coder`, `verifier`, `general`) or exact agent/subagent name, never an enum. |
| `get` | none | Read the plan and item statuses. |
| `delete` | none | Delete the thread plan. |
| `item_update` | one `{ itemId, status?, resultNote? }` or `items` batch | Update item status (`pending`, `in_progress`, `completed`, `failed`, `cancelled`) and/or note. Status is required unless `resultNote` alone updates the note. `itemId` matches an exact id, a unique id prefix of 8+ chars, or an order number; bare ids only (prefixes like `id:` and surrounding quotes/punctuation are normalized). Batch entries apply in order and write once; a failed entry keeps its old status. |

While the plan has pending work and is not `completed`/`cancelled`/`failed`, the pack injects an `active-plan` context note listing items as `- [status] id:<id> order:<n> title:"..."` and a "Next task" line; the model is told to update statuses in batches with `item_update` and not to invent ids. `item_update` on a thread with no plan returns an error telling the model to call `plan` with `get`.

## Image and decision tools

| Tool | Pack | Side effect | Default gate | Policy key |
| --- | --- | --- | --- | --- |
| `image_generate` | image | write | ask | `tool:image_generate` |
| `decide` | decision | read | allow | `tool:decide` |

### `image_generate`

Generates an image from text and attaches the saved artifact to the chat. Input: `prompt` (string, required; a detailed English prompt), optional `size`, optional `negativePrompt`, optional `seed`. `size` is schema-constrained to the configured model's supported sizes when known, otherwise a free string such as `WIDTHxHEIGHT`; `negativePrompt` and `seed` (0..2147483647) appear only when the model supports them. Returns the attachment tool result with the saved artifact path (relative to the run root when inside it, absolute otherwise). Provider errors are wrapped with hints: a rejected `size` error lists supported sizes and suggests omitting `size`; endpoint/not-found errors point to Image settings and the Image model kind. Model selection comes from the pack spec `provider`/`model` or the first available org Image model.

### `decide`

Submits calibrated probability questions about one shared state to the decision model. Input:

- `state` (required) — a string or a JSON object serialized as structured state.
- `questions` (required) — a non-empty object of named questions, at most 16 per call. Each question has `type` and `instructions`, plus type-specific `criteria`: `boolean` accepts optional `{ true?, false? }` descriptions; `choice` requires a non-empty map of option → description; `score` requires a non-empty ordered array of level descriptions; `box` requires exactly one image and asks for normalized top/bottom/left/right fractions (only models that support box questions; the OpenRouter driver rejects them).
- `images` (optional) — array of base64 data URLs (`data:image/...;base64,...`) for supported decision image types. Images are passed with the state; `box` requires exactly one.

The model is fixed by the pack settings or org decision model; a call cannot select another model. Returns `{ answers, confidence, usage, warnings? }` — for example a `boolean` answer is P(true), `choice` gives the winning key and full probability map, `score` gives the expected level index and distribution. A model that declines fails the whole call and returns an error (or `{ error }` for provider/validation failures), never a fabricated verdict. Validation errors name the question id and field (for example `questions.<id>.criteria`).
