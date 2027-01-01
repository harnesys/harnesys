# WorkflowSpec reference (`schemaVersion: 1`)

Source of truth: `packages/contracts/src/workflows-*.ts` (Zod → JSON Schema).
All ids (node ids, phase ids, branch case ids, parallel branch ids) are lowercase slugs matching
`^[a-z0-9][a-z0-9_-]{0,48}$`; slugs for definitions match `^[a-z0-9][a-z0-9-]{0,63}$`.
`pathKey` values (for retries/events) are built by the runtime, e.g. `root/agent:verify`,
`root/foreach:audit[12]/agent:verify`, `root/loop:fix[3]/agent:work`, `root/parallel:fan/branch:left/...`.

## Top level

| Field | Required | Contract |
|---|---|---|
| `schemaVersion` | default `1` | literal `1` |
| `meta.name` | yes | 1..160 chars; `meta.description?` ≤4000; `meta.tags?` ≤50 strings; `meta.icon?`, `meta.color?` |
| `inputs` | default `{}` | JSON Schema (draft 2020-12) for run inputs; used for the argument form and preflight validation |
| `outputs` | default `{}` | JSON Schema for the run output; a top-level `verdict` token may be part of outputs (board `workflow_settled`/`run_workflow` verdicts) |
| `phases` | default `[]` | ≤50 `{ id, title }`; every `node.phase` must name one |
| `graph` | yes | `{ nodes (≥2), edges, layout? }` — exactly one `start`, at least one `end` |
| `budget` | optional | `{ maxAgentCalls? 1..1000, maxSteps? 1..1_000_000, maxTokens? ≥1, maxCostUsd? ≥0, deadlineMs? 1..30d, onExhaustion? ask\|error\|close (default error) }` |

`onExhaustion` controls budget/deadline exhaustion: `ask` pauses the run and creates an approval
task (resumes on approval); `error` settles the run as failure/timeout with the mapped error;
`close` settles the run as `cancelled` with outcome `cancelled`, `stopReason` `budget-exhausted`
(or `deadline`), and `errorCode` `budget_max_steps` / `deadline_exceeded` (or the exceeded budget
code).

`layout` is presentation only: `{ nodes: { [nodeId]: { x: number, y: number } } }`; changing it does
not change execution hashes.

## Graph rules

- Unique node ids and edge ids within each graph/body.
- Edges: `{ id, from, fromHandle, to, label? }`. One outgoing edge per `from` + `fromHandle`
  (`edge_ambiguous` otherwise). `to` may not be the `start` node.
- No cycles between nodes of one graph (`graph_cycle`); repeated execution is only a `loop` body.
- Every non-terminal node needs an outgoing edge (`node_dead_end`); every node must be reachable from
  `start` (`unreachable_node`). `fail` is terminal like `end`.
- Step references are checked statically: `steps.<id>.output` is allowed only from nodes that run
  before the current node on every path (dominators), plus outer steps inside a container. Sibling
  parallel branches cannot reference each other; forward/self references and dynamic `steps[x]` are
  rejected.
- Warnings (not blocking `valid:true`, but fix before running): `branch_no_default` when a branch
  node has no `default` edge, and warnings for missing expected container outcome handles
  (`foreach` `done`/`empty`/`error`, `loop` `done`/`exhausted`/`error`, `parallel` `done`/`error`).
- Limits: 1000 nodes per graph, 4096 nodes total across nested graphs, graph nesting 16, subflow
  depth 8, phases 50, branch cases 32, parallel branches 64, foreach `maxItems` ≤4096, loop
  `maxIterations` ≤1000, `maxAgentCalls` 1000, llm `maxToolSteps` 1..50, decision questions
  1..16, images ≤16 (exactly 1 with a `box` question), choice options/score levels 1..50.

## Node base fields (all nodes except where noted)

`id`, `phase?`, `label?` (≤160), `retry?`, `timeoutMs?` (1..30 days), `onError?` (`fail` |
`error-edge`), `worktreePolicy?` (`keep` | `cleanup-on-success`).

`retry`: `{ maxAttempts 1..20 (default 1), backoffMs 0..3_600_000 (default 0), backoffMultiplier
1..10 (default 1), maxBackoffMs?, retryOn? subset of ["failed","timeout","stalled","invalid-output"] }`.
`indeterminate` failures are never auto-retried.

## Handles

| Node | Handles |
|---|---|
| `start` | `out` |
| `end`, `fail` | none (terminal) |
| `branch` | `case:<caseId>` for each case, and `default` |
| `foreach` | `done`, `empty`, `error` |
| `loop` | `done`, `exhausted`, `error` |
| `parallel` | `done`, `error` |
| every other node | `out`, `error` |

Container outcome handles (`foreach` `done`/`empty`/`error`, `loop` `done`/`exhausted`/`error`,
`parallel` `done`/`error`) are required by convention; validation emits warnings (not errors) when
expected handles are missing, so specs remain valid. Runtime fallback when an edge is missing: a
missing route handle silently ends the graph early; a foreach item failure without an `error` edge
fails the run with the item error (e.g. `transform_failed`); an empty foreach without an `empty`
edge falls through/ends rather than erroring.

On failure after retries: if an `error` edge exists (or `onError` routes to it) execution continues
there; otherwise the run fails with the node's error.

## Nodes

### `start` / `end` / `fail` / `note`
- `start`: entry; exactly one per graph/body; no incoming edges.
- `end`: `output?: Record<string, JSON value>` — string values are templates
  (`"{{ steps.id.output.field }}"`), other JSON literals (`false`, `0`, arrays, objects) pass
  through unchanged. Whole-template bindings keep raw JSON types (arrays/objects/numbers/booleans);
  mixed templates interpolate strings.
- `fail`: `{ code: WorkflowErrorCode | slug, message: template, details? }` — controlled typed failure.
  Accepted `code` values are a `WORKFLOW_ERROR_CODES` value (e.g. `script_failed`, `agent_failed`)
  or a kebab-case slug (`a-z`, `0-9`, `-`, e.g. `loop-failed`); underscores are rejected
  (`loop_exhausted` is not valid there).
  A custom slug is preserved as the step/run `error.code` and `run.errorCode` (with `stopReason`
  `step-error`), not rewritten to `internal_error`. `details` is a recursive JSON value; templates
  inside it are validated and rendered at runtime just like `message`.
- `note`: `{ text: template, level?: "info" | "warning" }` — progress note; handle `out`/`error`.

### `agent`
`prompt` (template, 1..100k), `agentId` (UUID from `agents_list`), optional `modeId` (agent-local
mode or organization mode preset id; omit to use the agent's default mode, or set `"default"` to
disable mode overrides — the mode's instructions, tool/permission narrowings and force-loaded skills
apply to the step), `outputSchema` (JSON
Schema, draft 2020-12), `workspace` (`{kind:"inherit"|"thread"}`, `{kind:"source", sourceId, subpath?}`,
`{kind:"worktree", sourceId, worktreeId, subpath?}`, `{kind:"folder", path, hostId?}`,
`{kind:"issue"}`, `{kind:"worktree-per-item"}`), `skills?` (≤10 skill names requested with the
step prompt — the hidden run prepends the requested-skills block and sanctions them so the agent
loads each with `load_skill`, same as a composer skill mention), `model?`, `effort?`, `tools?` (≤200 names, within
agent capabilities), `budget?` (same shape as workflow budget), `permissions?` (`{ allow?: string[],
deny?: string[] }` of tool policy keys `tool:<toolName>` or `tool:<toolName>:<action>` — only narrows
or grants explicitly), `stallMs?` (1_000..3_600_000).
Each agent step is a root run in a hidden workflow thread (`threads.kind='workflow'`). Its
`workspace` becomes the run cwd and primary allowed root for that hidden thread; omitting it
defaults to the origin thread workspace, then the issue workspace for issue-origin runs, then the
org default source. Its permissions are the intersection of the initiator/agent/definition
policies. The workflow tool policy removes the `workflows` pack, `ask_user`, `map` and `wait` from
agent steps; delegation tools remain available when the agent has them and the node `tools` field
can narrow the set. Human input only comes from `human` nodes. There is no interactive approval
channel: if the agent triggers a permission `ask`, the child run is cancelled and the step fails
fast with `permission_denied` (details carry askId, tool, operation, path and requiredAllowKey), so
an `error` edge can escalate. `node.permissions.allow` pre-approves tool policy asks (e.g.
`tool:write_file`, `tool:shell`, `tool:fetch`; per-action overrides `tool:<toolName>:<action>` also
work) but never overrides an explicit `deny`, agent tool allowlists, or file-access roots; a file
outside the node workspace root still fails with `permission_denied` — point `node.workspace` at a
directory containing it or grant the agent file access. Other
user-input asks fail fast as `agent_failed`. The step waits for spawned subagents and
exit-reporting background jobs before completing. Output is validated locally against
`outputSchema`; invalid output is repaired up to **5** attempts (`schema_repair_exhausted`), never
silently accepted. Stall watchdog restarts up to **5** times. If the node sets `timeoutMs`, a step
that reaches the deadline is recorded as a timeout (`attempt.status=timeout`, `agent_failed` with
`details.timeoutMs`); a child that finished before the deadline completes normally even if the tick
arrived later, while a child observed terminal after the deadline becomes a timeout. Timeout usage
comes from recorded child `model.usage` events (including model calls finished before or during
cancellation); if no model call finished before cancellation, usage stays 0 and no child usage row
is created, which is expected.

### `llm`
Direct chat-model step without an agent or hidden thread. Handles `out`/`error`; leaf step like
any other (base `retry?`, `timeoutMs?`, `onError?`, `label?`, `phase?` apply). It is an effect
node because selected tools can have side effects.
Fields:
- `prompt` (required): template, 1..100k chars, rendered as the user message for the model call.
- `model?`: explicit `"<provider>/<model>"` string. Omit it to use the project default model from
  Settings → Integrations → Providers; preflight warns `llm_model_default` and marks `costUsd` unknown.
- `effort?`, `generation?`: same tuning shape as an agent `llm:generate` node — `effort` (one of
  the model's supported levels) and `generation` (`temperature`, `topP`, `frequencyPenalty`,
  `presencePenalty`, `seed`, `maxTokens`, `contextWindowTokens`, ...). Blank knobs use provider
  defaults; unsupported knobs are ignored by the model adapter.
- `tools?`: up to 200 organization tool names. Selected tools are offered to the model and called
  through the workflow tool executor with the initiator's permissions. Workflow-control and
  interactive tools (`workflow_*`, `ask_user`, `map`, `wait`) are rejected by validation
  (`tool_not_allowed`); missing catalog tools fail the step (`llm_failed`, code `tool_not_found`).
- `outputSchema?`: JSON Schema draft 2020-12. With it, the step output is the validated structured
  object (`llm_invalid_output` on mismatch); without it, the output is the final text string.
- `maxToolSteps?`: 1..50 model calls when tools are selected (default 8). The final call must
  answer without calling more tools or the step fails with `llm_failed`.

Minimal llm node (translation into a structured format):
```json
{
  "id": "translate",
  "type": "llm",
  "prompt": "Translate the text into English, German and Spanish, adapting tone to a product release note.\n\n{{ inputs.text }}",
  "model": "openai/gpt-4.1-mini",
  "generation": { "temperature": 0.2 },
  "outputSchema": {
    "type": "object",
    "properties": {
      "en": { "type": "string" },
      "de": { "type": "string" },
      "es": { "type": "string" }
    },
    "required": ["en", "de", "es"],
    "additionalProperties": false
  }
}
```
Failures: `llm_failed`, `llm_timeout`, `llm_invalid_output`, `llm_truncated` (model output hit
`generation.maxTokens` or the model's output limit, including reasoning tokens; increase
`maxTokens`), and `permission_denied` when a tool call is denied. Every model call emits
`llm.call.started`/`llm.call.completed` and every selected-tool call emits
`llm.tool_call.started`/`llm.tool_call.completed` workflow events (pathKey, nodeId, attempt,
callIndex, model, status, usage, finishReason, text/reasoning/error, tool input/output/status,
durationMs); read them through `workflow_run_admin` action `"events"`, from action `"status"`
step/attempt `llmTrace`
({ modelCallCount, toolCallCount, llmCalls, toolCalls }), or inspect the step in the run
timeline UI. Preflight checks the model provider/model/kind (`llm_model_unavailable`,
`llm_model_not_chat`), counts an llm step as one step (not an `agentCalls`), and marks `costUsd`
unknown (`cost_estimate_unknown`). Model calls are recorded with usage kind `chat` and purpose
`workflow.llm`; token usage and cost land on the step attempt and run totals.

### `decision` (System One)
Cheap calibrated judgment step. It is **not** an agent: no `agentId`, `prompt`, `tools` or
`permissions`; it does not call tools and does not generate prose. Handles `out`/`error`; leaf
step like any other (base `retry?`, `timeoutMs?`, `onError?`, `label?`, `phase?` apply). It is not
an effect node (`indeterminate` does not apply). For judgments inside an agent step use the
`decision` pack `decide` tool instead. A workflow can use `decision` inside any graph/body
(`foreach` filters, `loop` judges, `parallel` arbiters), but a `transform`, `branch` expression or
`script` cannot invoke a decision node — those are pure/deterministic.

Fields:
- `state` (required): non-empty string (≤100k chars) or non-empty JSON object. Both are rendered
  as templates: `{{ inputs.x }}`, `{{ steps.id.output }}` in a string, or recursively in JSON
  values (whole-template values keep raw JSON types, e.g. numbers/arrays).
- `images?`: up to 16 entries; each is a base64 PNG/JPEG data URL
  (`data:image/png;base64,...` or `data:image/jpeg;base64,...`, ≤2M chars) or a template that
  renders to one, e.g. `"{{ inputs.image }}"`. A `box` question requires **exactly one** image.
  Box support depends on the decision model.
- `model?`: explicit `{ "provider": "...", "model": "..." }` (strict, both non-empty). Omit it to
  use the org decision model or the first available decision model; preflight then warns
  `decision_model_default`.
- `questions` (required): 1..16 questions keyed by id matching `^[A-Za-z][A-Za-z0-9_-]{0,63}$`;
  each `instructions` is a 1..4000 char template, criteria descriptions are 1..2000 char
  templates. Four discriminated types:
  - `boolean`: `{ "type": "boolean", "instructions": "...", "criteria"?: { "true"?: "...", "false"?: "..." } }`
    — returns `P(true)` in `[0,1]`; if `criteria` is present it must define `true` and/or `false`.
  - `choice`: `{ "type": "choice", "instructions": "...", "criteria": { "<optionKey>": "description" } }`
    — 1..50 option keys matching `^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$`; keys are static (never
    templated), descriptions are templates.
  - `score`: `{ "type": "score", "instructions": "...", "criteria": ["low", "medium", "high"] }`
    — 1..50 ordered level descriptions (low → high); returns the expected 0-based level index
    (may be fractional) plus a legend mapping `"0"`..`"N"` to descriptions.
  - `box`: `{ "type": "box", "instructions": "..." }` — returns a normalized bounding box
    `{ top, bottom, left, right }` in `[0,1]` fractions; requires exactly one image.

Output shape (`steps.<id>.output`, contract `WorkflowDecisionOutputSchema`):
```json
{
  "answers": {
    "route": { "type": "choice", "choice": "urgent", "probabilities": { "urgent": 0.82, "normal": 0.18 } },
    "escalate": { "type": "boolean", "probability": 0.2 },
    "risk": { "type": "score", "score": 1.4, "probabilities": { "0": 0.05, "1": 0.5, "2": 0.45 }, "legend": { "0": "low", "1": "medium", "2": "high" } },
    "location": { "type": "box", "box": { "top": 0.1, "bottom": 0.2, "left": 0.3, "right": 0.4 } }
  },
  "confidence": { "route": 0.86, "escalate": 0.9 },
  "legend": { "risk": { "0": "low", "1": "medium", "2": "high" } },
  "usage": { "inputTokens": 120, "outputTokens": 8, "totalTokens": 128, "cost": 0.0004 },
  "warnings": [],
  "modelId": "decider",
  "model": { "provider": "openrouter", "model": "decider" }
}
```
Read it in branch/loop/transform expressions (and data templates without operators):
`steps.triage.output.answers.route.choice == 'urgent'`,
`steps.triage.output.answers.route.probabilities?.urgent`,
`steps.triage.output.answers.escalate.probability > 0.6`,
`steps.triage.output.confidence.route >= 0.7`,
`steps.triage.output.answers.risk.score < 1`,
`steps.triage.output.legend.risk['1']`. Templates may bind the same paths as data references
(`{{ steps.triage.output.answers.route.choice }}`, `{{ steps.triage.output.confidence.route }}`);
put comparisons/arithmetic in expression fields (`when`, `until`, `while`) or a `transform`.

Minimal decision node:
```json
{
  "id": "triage",
  "type": "decision",
  "state": { "request": "{{ inputs.request }}" },
  "questions": {
    "route": {
      "type": "choice",
      "instructions": "Choose how to handle the request.",
      "criteria": { "urgent": "Blocks production", "normal": "Routine work", "ignore": "Spam" }
    },
    "escalate": {
      "type": "boolean",
      "instructions": "Should a human review this?",
      "criteria": { "true": "Ambiguous or risky", "false": "Clear and low risk" }
    },
    "risk": {
      "type": "score",
      "instructions": "Rate the risk of mishandling.",
      "criteria": ["low", "medium", "high"]
    }
  }
}
```
Failures: `decision_failed` (model declined/error/stalled) and `decision_timeout` (node
`timeoutMs`); retries use the node `retry` policy like other leaf steps. Preflight counts one
decision as one step (not an `agentCalls`), marks `costUsd` unknown (`cost_estimate_unknown` is
expected for decision nodes), warns `decision_model_default` when `model` is omitted, and runs
with decision steps require confirmation (`confirmationRequired`). Post-hoc cost is recorded from
provider-reported cost, with org model pricing as fallback when the provider reports none.
Box/image contract violations surface as `schema_invalid`
on `graph.nodes.<i>.images` (e.g. "requires exactly one image in images"). Validation also checks
templates in `state`, `images`, every `instructions` and criteria description.
`workflow_def` action `validate` returns `{ valid, issues }` (no preflight `details`), checks only the spec
schema/questions/images, and does not depend on provider/model availability. Box support by the
model driver and the presence/enabled state/kind of the decision model are checked by preflight
at `workflow_run` (`decision_box_unsupported`, `decision_model_unavailable`,
`decision_model_not_decision`; the run error is `validation_error`). Workflow tools do not list
decision models — inspect the Providers page/provider API for a `kind: decision` model.

### `script`
`command` (template), `args?` (≤64, templates), `shell?` (`bash` default | `zsh` | `sh` |
`powershell`), `env?` (keys `^[A-Z_][A-Z0-9_]*$`; values are templates and may reference the org
Vault), `cwd?` (template), `workspace?`, `input?` (custom JSON value rendered recursively from
templates), `inputSchema?`, `outputSchema?`, `timeoutS?` (1..3600, default 60), `verdict?`
(boolean). JSON stdin/stdout, exit code, cancellation. Stdin is `input` when provided (validated by
`inputSchema` against the rendered value), otherwise the context snapshot
`{ inputs, steps, item?, index?, items?, iteration? }`. Omitting `workspace` inherits the origin
thread workspace, then the issue workspace for issue-origin runs, then the org default source;
`cwd` is composed relative to that root. On a remote/fleet workspace it runs through the worker
script command; if the placement cannot resolve a host the step fails before an attempt with
`workspace_unavailable`. Use it for deterministic checks/gates; declare `outputSchema` when output
is parsed.

`cwd` must stay inside the selected workspace root (relative paths only for remote roots; `..`
escapes and absolute paths outside the root fail with `cwd_outside_workspace`; a missing directory
fails with `cwd_not_found`).

Vault references in `env` values: whole-value `secret:NAME` / `var:NAME` (exact string) or inline
placeholders `${secret:NAME}` / `${var:NAME}` (multiple allowed, e.g. `Bearer ${secret:API_TOKEN}`).
`NAME` matches `^[A-Za-z][A-Za-z0-9_-]{0,63}$`. Templates (`{{ ... }}`) in `command`, `args`, `env`
values and `cwd` render first, then Vault refs resolve at runtime. `secret:` values are redacted as
`[redacted:NAME]` in stdout/stderr, step output, error messages/tails/details and events; `var:`
values are ordinary non-secret data and are not redacted. A missing/empty key is a preflight error
and fails the step with `vault_secret_missing` before execution; never put secret literals in a
spec.

### `http`
Typed REST/webhook effect: `method` (`GET` default | `POST` | `PUT` | `PATCH` | `DELETE` | `HEAD`),
`url` (template), `headers?` (header name → value template), `query?` (name → string/number/boolean
template), `body?` (JSON value rendered recursively; sent only for non-`GET`/`HEAD`), `auth?`
(Vault secret ref), `outputSchema?`. Templates render first, then Vault references resolve.
`auth` accepts `"secret:NAME"` / `"${secret:NAME}"` (Bearer by default) or
`{ "ref": "secret:NAME", "scheme": "bearer" | "basic" | "header", "header"?, "username"? }`.
Secrets may appear only as Vault references in `auth`, `headers`, `query`, `body` and `url` —
sensitive headers and secret-named keys (`authorization`, `token`, `api_key`, `password`, ...)
reject literals with `secret_literal_forbidden`. Requests use the platform egress guard (https only,
private/loopback addresses blocked — this is a platform gate, not a tool grant) and an 8 MiB
response cap; network/transport failures are `http_failed`, timeouts `http_timeout`, missing Vault
keys `vault_secret_missing`. Non-2xx responses fail the step (`http_failed` with `details.status`,
`bodyPreview` capped at 2000 chars and `bodyTruncated`) so retries/`error` edges apply; output is
`{ status, ok, headers, body }` with `body` parsed as JSON when the response is JSON, else text/null.
Sensitive response headers (`set-cookie`, `authorization`, `x-api-key`, ...) are masked as
`[redacted]`; error details never include full response headers or body. `outputSchema` validates
that output object; a mismatch fails with `http_invalid_output` (failure kind `invalid-output`,
retryable via `retryOn: ["invalid-output"]`). Vault secret values are redacted from output, errors
and events. Preflight warns on missing Vault keys (`vault_secret_missing`, severity `error`).
`body` declared on `GET`/`HEAD` is ignored at runtime and produces the `http_body_ignored` warning.

### `tool`
Typed direct MCP/pack tool call without an LLM: `name` (registered MCP/pack tool name), `input`
(JSON value rendered recursively; Vault refs allowed), `outputSchema?`. It runs with the initiating
agent's effective tool scope (packs, mode, tool allowlist, disallowed tools and permissions), plus
the workflow step policy: `ask_user`/`map`/`wait` and `workflow_*` are forbidden (`tool_not_allowed`),
and a non-agent initiator (user, schedule, webhook) cannot run tool steps (`permission_denied`). A
tool not granted/enabled for the initiator fails `tool_not_found` with `details.available` (first 20
granted names, `availableTotal`, hint) and an interactive permission ask fails `permission_denied`
(workflow tool steps have no approval channel; pre-approve via the agent's permissions or durable
rules). Vault refs are allowed in `input`; secret-named keys (including sensitive headers) reject
literals with `secret_literal_forbidden`. Input validation and tool gates are enforced; timeout
`timeoutMs` (default 30000). Failures are `tool_failed`, timeouts `tool_timeout`, missing Vault keys
`vault_secret_missing`; an `outputSchema` mismatch is `tool_invalid_output` (failure kind
`invalid-output`, retryable via `retryOn: ["invalid-output"]`). Output is the tool result; secret
values from Vault refs are redacted. Preflight warns on missing Vault keys.

### `transform`
`code` (JS function body, 1..100k), `when?` (expression), `seed?` (int), `inputSchema?`,
`outputSchema?`, `limits?` (`timeoutMs` default 5000 max 60000, `memoryMb` default 64 max 512,
`maxInputBytes`/`maxOutputBytes` default 1 MiB max 16 MiB).
Runs in the QuickJS-WASM sandbox: no fs/network/process/env/import, whitelisted pure builtins,
deterministic `now`/`nowIso`/`random()`; the function body receives one argument `ctx` (copy of the
expression context: `ctx.inputs`, `ctx.steps.<id>.output`, `ctx.item`, `ctx.index`, `ctx.items`,
`ctx.iteration`) and must `return` a JSON value. Use it for map/filter/reduce/dedupe/rank/format —
never for I/O or side effects.

### `branch`
`cases: [{ id, when, label? }]` (1..32, unique ids), optional `default: { label? }`.
`when` is a pure JS expression evaluated in order; first truthy wins -> `case:<id>`; otherwise
`default` (add a `default` edge; unmatched without default fails with `branch_no_match`).
Example: `steps.route.output.approved === true`, `inputs.count > 2 && !inputs.dryRun`.

### `parallel`
`branches: [{ id, label?, graph }]` (1..64, unique ids), `errorMode?` (`fail-fast` default |
`collect-null` | `collect-errors`). Branches run concurrently and join at `done`; branch results keep
declaration order in an object keyed by branch id (`collect-errors` returns `{ values, errors }`).
Each branch is a full graph with its own `start`/`end`. The container step records an aggregate
attempt (`attempts[]`) for the whole join, while branch steps keep their own attempts/timeline.
On fail-fast the failed container stores the partial aggregate `{ values, errors }` in its `output`
and `error.details.partial`; an `error` edge can read it via `ctx.steps.<parallelId>.output`
(and `failedSteps` does not duplicate the container when the failure is attributed to a child step).

### `foreach`
`items` (expression returning the array — e.g. `inputs.files`, `steps.discover.output.candidates` or a literal array such as `[1, 2, 3]`; preflight estimates an exact count for `inputs.*` arrays and literal arrays, otherwise dynamic 0..`maxItems`),
`itemKey?` (expression over `item`/`index`/`items`; evaluated keys must be unique within the
foreach — duplicates fail with `duplicate_item_key`; keys appear in `collect-errors` `errors[].key`
and paths/worktree branch names, always as strings: `String()` for number/boolean,
`JSON.stringify` for object, fallback `String(index)` for null/undefined), `concurrency?` (number
1..256 or expression; default 2, clamped to org
limits; an expression must evaluate to an integer 1..256 or the container fails with
`limit_max_concurrent_agents`), `body` (graph), `maxItems?` (1..4096, default 4096), `errorMode?`
(`fail-fast` default | `collect-null` | `collect-errors`), `streaming?` (default false),
`workspace?` (include `{ kind: "worktree-per-item" }` to give each item its own worktree/branch —
result `{ sourceId, worktreeId, branch, path, policy, warning? }`, policy via `worktreePolicy`).
Inside the body: `item`, `index`, `items` are in scope for templates and expressions. Results are
collected in deterministic item order: `fail-fast` -> array of outputs (first failure fails the
container); `collect-null` -> array with `null` for failed items; `collect-errors` -> `{ values,
errors }` (including `{ values: [], errors: [] }` for an empty array). A non-array `items`
expression fails with `foreach_items_not_array`. A fail-fast container still keeps the partial
`{ values, errors }` aggregate in `output`/`error.details.partial`, readable from an `error` edge;
the container step also records an aggregate attempt in `attempts[]`. Handles: `done` (items
processed), `empty` (empty array), `error` (fail-fast failure); missing outcome handles are
warnings (specs remain valid) and have the runtime fallbacks described under Handles.
Default fan-out is bounded by the 4096 item limit and the 1000 agent-call run limit; keep `maxItems`
realistic so preflight does not flag `limit_max_agent_calls`.

### `loop`
`body` (graph), `until?` and/or `while?` (expressions; at least one is required by schema),
`maxIterations` (1..1000), `errorMode?`. `iteration` is in scope (0-based) in the body and in
conditions. Each iteration has its own step scope: `steps.<id>.output` in the body and in `until`
refers only to the just-completed/current iteration (never a value left over from an earlier
iteration). `until` may reference only body steps that dominate every end node (guaranteed to run
on every successful iteration path); a skipped/failed step without output fails conditions with
`step_not_executed` instead of a sandbox TypeError or stale value.
- `while` is checked before each iteration (false -> `done`). Because it runs before iteration 0,
  it cannot reference body step outputs; use `until` for data-dependent loop exits.
- `until` is checked after each iteration (true -> `done`).
- Reaching `maxIterations` routes to `exhausted`; body failure routes to `error` (or fails with
  `fail-fast`). Always connect `done`, `exhausted` and (where relevant) `error`; no graph cycles
  outside loop bodies.
- Loop step output is `{ iterations: unknown[], exhausted: boolean }`; `iterations` holds each
  body `end` output in order. It does **not** expose body fields (like `passed`) at the top level.
  Outside the body read `steps.<loopId>.output.exhausted` and `steps.<loopId>.output.iterations`;
  to branch on the final round result, add a `transform` after the loop that reads the last
  iteration (`ctx.steps.<loopId>.output.iterations.at(-1)`) and branch on that transform's output.
  Expressions reject dynamic `steps.<id>[...]` indexing, so do the indexing in the transform.

### `subflow`
`workflowId` (UUID of a published workflow), optional `versionId` (pins a version; omitted resolves
the active published version at start), `inputs` (record of templates). Validation
(`workflow_def` action `validate`; create/update/publish/import) checks links against the org: a missing,
archived or unpublished workflow is `unknown_subflow_workflow`; a missing or unpublished pinned
`versionId` is `subflow_version_missing` (direct self-reference during update/publish is allowed).
The same validation resolves published dependency versions (pinned `versionId` or active) and
rejects cycles such as A→B→A with `subflow_cycle`; shared dependencies (diamonds) are allowed.
At run preflight the same unresolved dependency is reported as `subflow_dependency_missing` /
`subflow_version_missing`; cycles are also `subflow_cycle`. Depth limit 8; cancellation
cascades to child runs; failures follow the step `onError`/`error` handle (the run error stays
`subflow_failed` and carries the child's status/code in `details.childStatus` and
`details.childErrorCode`). The child workflow's input/output schemas validate the boundary.

### `human`
`kind` (`approval` | `form` | `question`), `title` (template, ≤200), `prompt?` (template, ≤20k),
`schema?` (JSON Schema; required for `form`, defines the form fields), `options?` (1..50 strings;
required for `question`), `allowAttachments?` (default false), `assignee?` (`actorIds?`,
`orgRoles?`, `issueAssignee?`, `issueAuthor?`, `initiator?`), `onTimeout?` (`fail` default |
`cancel`); use node `timeoutMs` for the deadline. Durable pause on `workflow_human_tasks` (status
`pending|answered|expired|cancelled`), not run-scoped approvals. Inbox/thread card + notification;
the response is stored and the step continues. Approvals return `{ decision: "approved"|"denied",
note? }`, forms `{ kind:"form", values }`, questions `{ kind:"question", answer }`; inspect them in
`workflow_run_admin` action `"status"` `humanTasks` (answered/cancelled/expired included). Answer via the UI/human API —
workflow tools do not respond to human tasks, and responses require a user session (an agent cannot
self-approve a human gate by design). The task record carries the optional form `schema` beside
`payload` (approval/question tasks have no form schema).

### `wait`
`waitFor`: `{ kind: "timer", durationMs }` (1..7 days) or `{ kind: "event", eventName, filter? }`
(wait for a platform/add-on event with optional payload filter). Durable timer/event wait with
optional node `timeoutMs` (`wait_timeout`). Prefer `wait` events over agent polling.
Events are delivered on an org-wide bus: `platform:workflows:run-settled` (and other platform
events) without `filter` matches the first such event in the org, including child or unrelated
runs. To wait for a specific workflow/run, set `filter` (e.g. `{ "workflowId": "<uuid>" }`,
`{ "parentRunId": "<uuid>" }`, or `{ "runId": "<uuid>" }`). `filter` is a shallow exact match on
top-level payload fields with static values; `waitFor` does not support `{{ }}` templates.

### `issueOp`
`operation`: `create | createMany | get | update | move | comment | attach | assign | wait | notify`;
`input`: record of templates matching the operation's contract in
`packages/contracts/src/workflows-issue-ops.ts`. Validation and runtime check each operation's
schema, required fields and unknown keys (`issue_op_input_invalid`): `create`/`createMany` require
`boardId` + `title` (each `createMany.items[]` needs `boardId`); `get`/`update`/`move`/`comment`/
`attach`/`assign` require `issueId`; `wait` accepts `issueId` or `issueIds[]` plus mode
`all|any` and `until closed|finished`; `notify` targets
actor/org-role/issue-assignee/issue-author/initiator. Runs through the single issue-writer port with
permissions/approval/audit.

### `notify`
`title` (template), `text` (template), `targets` (1..50 of `{kind:"actor",actorId}` |
`{kind:"org-role",role}` | `{kind:"issue-assignee"}` | `{kind:"issue-author"}` |
`{kind:"initiator"}`; default initiator). Sends inbox notifications via the notification service.
Explicit `actor` targets must be active user actors and explicit `org-role` targets must resolve to
at least one active user; otherwise the step fails with `notify_failed` and
`details.unresolved` instead of silently falling back. Explicit actor/org-role failures remain
blocking. Contextual targets (`initiator`, issue assignee/author) are non-blocking; an unresolved
contextual target stays in output `unresolved` (e.g. `{ "kind": "initiator", "reason":
"initiator_unresolved", "blocking": false }` for a `notify` targeting initiator in an agent-origin
run). If no recipient resolves after resolution, the notification service creates an org notice as
a normal fallback (`orgNotice: true`), e.g. `{ delivered: 1, orgNotice: true, notificationIds:
[...], unresolved: [...] }`. The step output carries `{ delivered, duplicates, failed, truncated,
orgNotice, notificationIds, unresolved? }` where `notificationIds` are ids of created notification
records.

## Data, templates and expressions

Whole run context: `inputs`, `steps.<nodeId>.output`, `item`, `index`, `items` (inside foreach),
`iteration` (inside loop), plus deterministic `now`, `nowIso`, `random()`.

Specs are strict: unknown fields on the spec, meta, graph, edges, phases, budgets and nodes are
rejected (`unknown_field`, with a did-you-mean suggestion when close to a contract field).

- **Templates** (`{{ ... }}`) are data-only substitution, checked statically. Allowed inside:
  `agent.prompt`, `script.command/args/env/cwd`, `http.url/headers/query/body`, `tool.input`,
  `subflow.inputs`, `human.title/prompt`, `notify.title/text`,
  `note.text`, `fail.message`, `fail.details`, `end.output`, `issueOp.input`, `decision.state` (string or recursive
  JSON values), `decision.images`, and decision question `instructions`/criteria descriptions
  (choice option keys are static). A whole-value template
  (`"{{ steps.x.output }}"`) preserves the raw JSON type; missing paths render as `null` (key kept);
  mixed templates stringify and missing paths render as an empty string.
  No expressions inside `{{ }}` — `{{ inputs.a + 1 }}` is rejected.
- **Expressions** are pure JS evaluated in the sandbox with the same globals: `when` (transform/branch),
  `until`/`while` (loop), `items`, `concurrency` (when a string), `itemKey`. Syntax is compiled and
  checked at validation (`expression_compile_failed`); runtime evaluation failures use
  `expression_evaluation_failed`, and referencing a step without current output uses
  `step_not_executed`. Use `===`, `&&`/`||`, comparisons, array methods; no I/O, no global state.
  `now`, `nowIso` and `random()` are deterministic/seeded per step; do not use
  `Date.now()`/`Math.random()` expectations.
- **JSON Schemas** (`inputs`, `outputs`, `outputSchema`, `inputSchema`, form schema) must be JSON
  Schema draft 2020-12. Validated: Ajv compile, keyword types, contradictions (`min > max`,
  `required` keys absent from `properties` while `additionalProperties:false`, duplicate enum,
  `const` not in enum), depth and size limits. Keep object schemas strict with
  `additionalProperties: false` and list all required keys in `properties`.
- **References**: never reference a step that is not guaranteed to have executed before this node
  on every path (`step_reference_not_preceding`); use container output (`steps.<foreachId>.output`)
  to pass aggregated results to later nodes. `item`/`index`/`items` are unavailable outside a
  foreach body; `iteration` outside a loop body/condition.

## Workspaces

`workspace` (agent/script/foreach) accepts:

- `{ "kind": "inherit" }` — inherit the run/thread workspace (also the default when omitted).
- `{ "kind": "thread" }` — the origin thread workspace.
- `{ "kind": "source", "sourceId": "...", "subpath"?: "..." }` — source root (or its subtree).
- `{ "kind": "worktree", "sourceId": "...", "worktreeId": "...", "subpath"?: "..." }` — a worktree.
- `{ "kind": "folder", "path": "/abs/dir", "hostId"?: "..." }` — a folder on a host.
- `{ "kind": "issue" }` — resolve from the issue snapshot when started from an issue.
- `{ "kind": "worktree-per-item" }` — foreach isolation: one worktree/branch per item.

Default/inherit resolution order for both agent and script nodes: origin thread `workspaceRef`,
then the issue workspace for issue-origin runs, then the org default source. The selected workspace
is the node cwd AND its primary allowed root.

`worktreePolicy`: `keep` (default) or `cleanup-on-success` (deletes clean, unpushed worktrees on
success only; warnings are reported in the result). `merge` is not part of the initial contract.

## Capabilities and effects

Compiled capabilities (`WorkflowVersion.capabilities`) collect `agents: [{ agentId, nodeIds }]`,
`tools`, `usesScripts`, `usesHttp`, `usesTools`, `usesIssueOps`, `usesNotify`, `usesHuman`,
`usesWorktrees`, `usesSubflows`, `subflowWorkflowIds`. Preflight (`preflightWorkflow`) estimates steps/agent calls/cost ranges from
the spec + inputs (including decision steps inside `foreach`/`loop`/`parallel` and subflows expanded
recursively), lists agents/scripts, and warns about dynamic/large fan-out, unknown cost (`cost_estimate_unknown`,
including decision steps whose token usage is not statically known — expected for decision
nodes; post-hoc cost comes from provider-reported cost or org model pricing fallback), the default
decision model (`decision_model_default`), missing script/http/tool Vault keys (`vault_secret_missing`,
severity `error`), invalid inputs and limit overflow. Runs with decision, agent or script steps
(including inside subflows) or estimated steps > 50 (default `confirmationStepThreshold`, e.g. a
dynamic foreach with high `maxItems` estimates a range crossing the threshold) require
confirmation (`confirmationRequired`); deterministic workflows under the threshold do not.
`http`, `tool`, `issueOp` and `notify` are deterministic, zero-cost effect nodes, so they do not by
themselves trigger `confirmationRequired`; add a `human` gate before side-effecting HTTP/webhook or
tool steps when approval is required. Effect nodes: `agent`, `script`, `http`, `tool`, `issueOp`,
`notify`; a failure with unknown effect outcome becomes `indeterminate` and requires an explicit
retry with an idempotency key. Each new attempt without an explicit `idempotencyKey` gets a deterministic key
`wf:<hash(runId:pathKey:attempt)>`; a retry (attempt 2) without an explicit key is a new attempt
with a new key (no dedupe with attempt 1), so pass the same `idempotencyKey` to repeat an effect
with dedupe; for `indeterminate` an explicit key is required. `decision` is not an effect node and
is not an agent call. `run.usage.steps`
counts started leaf and container step attempts (including retries); `start`/`end` are not counted.
Empty containers still count as one container step.
