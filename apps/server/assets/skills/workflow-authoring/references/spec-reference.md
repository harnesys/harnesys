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
  node has no `default` edge.
- Limits: 1000 nodes per graph, 4096 nodes total across nested graphs, graph nesting 16, subflow
  depth 8, phases 50, branch cases 32, parallel branches 64, foreach `maxItems` ≤4096, loop
  `maxIterations` ≤1000, `maxAgentCalls` 1000, decision questions 1..16, images ≤16 (exactly 1
  with a `box` question), choice options/score levels 1..50.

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
  `code` must be a `WORKFLOW_ERROR_CODES` value (e.g. `script_failed`, `agent_failed`) or a kebab
  slug (`a-z0-9-`, e.g. `loop-failed`); underscore slugs like `loop_exhausted` are not valid there.
  A custom slug is preserved as the step/run `error.code` and `run.errorCode` (with `stopReason`
  `step-error`), not rewritten to `internal_error`.
- `note`: `{ text: template, level?: "info" | "warning" }` — progress note; handle `out`/`error`.

### `agent`
`prompt` (template, 1..100k), `agentId` (UUID from `agents_list`), optional `outputSchema` (JSON
Schema, draft 2020-12), `workspace` (`{kind:"inherit"|"thread"}`, `{kind:"source", sourceId, subpath?}`,
`{kind:"worktree", sourceId, worktreeId, subpath?}`, `{kind:"folder", path, hostId?}`,
`{kind:"issue"}`, `{kind:"worktree-per-item"}`), `model?`, `effort?`, `tools?` (≤200 names, within
agent capabilities), `budget?` (same shape as workflow budget), `permissions?` (`{ allow?: string[],
deny?: string[] }` — only narrows or grants explicitly), `stallMs?` (1_000..3_600_000).
Each agent step is a root run in a hidden workflow thread (`threads.kind='workflow'`). Its
permissions are the intersection of the initiator/agent/definition policies. The workflow tool
policy removes the `workflows` pack, `ask_user`, `map` and `wait` from agent steps; delegation
tools remain available when the agent has them and the node `tools` field can narrow the set. Human
input only comes from `human` nodes. The step waits for spawned subagents and exit-reporting
background jobs before completing. Output is validated locally
against `outputSchema`; invalid output is repaired up to **5** attempts (`schema_repair_exhausted`),
never silently accepted. Stall watchdog restarts up to **5** times.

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
decision as one step (not an `agentCalls`), marks `costUsd` unknown (`cost_estimate_unknown`),
warns `decision_model_default` when `model` is omitted, and runs with decision steps require
confirmation (`confirmationRequired`). Box/image contract violations surface as `schema_invalid`
on `graph.nodes.<i>.images` (e.g. "requires exactly one image in images"). Validation also checks
templates in `state`, `images`, every `instructions` and criteria description.

### `script`
`command` (template), `args?` (≤64, templates), `shell?` (`bash` default | `zsh` | `sh` |
`powershell`), `env?` (keys `^[A-Z_][A-Z0-9_]*$`; values are templates and may reference the org
Vault), `cwd?` (template), `workspace?`, `inputSchema?`,
`outputSchema?`, `timeoutS?` (1..3600, default 60), `verdict?` (boolean). JSON stdin/stdout, exit
code, cancellation. On a remote/fleet workspace it runs through the worker script command; if the
placement cannot resolve a host the step fails before an attempt with `workspace_unavailable`.
Use it for deterministic checks/gates; declare `outputSchema` when output is parsed.

Vault references in `env` values: whole-value `secret:NAME` / `var:NAME` (exact string) or inline
placeholders `${secret:NAME}` / `${var:NAME}` (multiple allowed, e.g. `Bearer ${secret:API_TOKEN}`).
`NAME` matches `^[A-Za-z][A-Za-z0-9_-]{0,63}$`. Templates (`{{ ... }}`) in `command`, `args`, `env`
values and `cwd` render first, then Vault refs resolve at runtime. `secret:` values are redacted as
`[redacted:NAME]` in stdout/stderr, step output, error messages/tails/details and events; `var:`
values are ordinary non-secret data and are not redacted. A missing/empty key is a preflight error
and fails the step with `vault_secret_missing` before execution; never put secret literals in a
spec.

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
Each branch is a full graph with its own `start`/`end`.

### `foreach`
`items` (expression returning the array — e.g. `inputs.files` or `steps.discover.output.candidates`),
`itemKey?` (expression over `item`/`index`/`items`), `concurrency?` (number 1..256 or expression;
default 2, clamped to org limits), `body` (graph), `maxItems?` (1..4096, default 4096), `errorMode?`
(`fail-fast` default | `collect-null` | `collect-errors`), `streaming?` (default false),
`workspace?` (include `{ kind: "worktree-per-item" }` to give each item its own worktree/branch —
result `{ sourceId, worktreeId, branch, path, policy, warning? }`, policy via `worktreePolicy`).
Inside the body: `item`, `index`, `items` are in scope for templates and expressions. Results are
collected in deterministic item order: `fail-fast` -> array of outputs (first failure fails the
container); `collect-null` -> array with `null` for failed items; `collect-errors` -> `{ values,
errors }`. Handles: `done` (items processed), `empty` (empty array), `error` (fail-fast failure).
Default fan-out is bounded by the 4096 item limit and the 1000 agent-call run limit; keep `maxItems`
realistic so preflight does not flag `limit_max_agent_calls`.

### `loop`
`body` (graph), `until?` and/or `while?` (expressions; at least one is required by schema),
`maxIterations` (1..1000), `errorMode?`. `iteration` is in scope (0-based) in the body and in
conditions; loop conditions may reference body step outputs (`steps.<id>.output`).
- `while` is checked before each iteration (false -> `done`).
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
the active published version at start), `inputs` (record of templates). Depth limit 8; cancellation
cascades to child runs; failures follow the step `onError`/`error` handle. The child workflow's
input/output schemas validate the boundary.

### `human`
`kind` (`approval` | `form` | `question`), `title` (template, ≤200), `prompt?` (template, ≤20k),
`schema?` (JSON Schema; required for `form`, defines the form fields), `options?` (1..50 strings;
required for `question`), `allowAttachments?` (default false), `assignee?` (`actorIds?`,
`orgRoles?`, `issueAssignee?`, `issueAuthor?`, `initiator?`), `onTimeout?` (`fail` default |
`cancel`); use node `timeoutMs` for the deadline. Durable pause on `workflow_human_tasks` (status
`pending|answered|expired|cancelled`), not run-scoped approvals. Inbox/thread card + notification;
the response is stored and the step continues. Approvals return `{ decision: "approved"|"denied",
note? }`, forms `{ kind:"form", values }`, questions `{ kind:"question", answer }`; inspect them in
`workflow_status.humanTasks` (answered/cancelled/expired included). Answer via the UI/human API —
workflow tools do not respond to human tasks.

### `wait`
`waitFor`: `{ kind: "timer", durationMs }` (1..7 days) or `{ kind: "event", eventName, filter? }`
(wait for a platform/add-on event with optional payload filter). Durable timer/event wait with
optional node `timeoutMs` (`wait_timeout`). Prefer `wait` events over agent polling.

### `issueOp`
`operation`: `create | createMany | get | update | move | comment | attach | assign | wait | notify`;
`input`: record of templates matching the operation's contract in
`packages/contracts/src/workflows-issue-ops.ts`. Runs through the single issue-writer port with
permissions/approval/audit; `wait` supports mode `all|any` and `until closed|finished`; `notify`
targets actor/org-role/issue-assignee/issue-author/initiator.

### `notify`
`title` (template), `text` (template), `targets` (1..50 of `{kind:"actor",actorId}` |
`{kind:"org-role",role}` | `{kind:"issue-assignee"}` | `{kind:"issue-author"}` |
`{kind:"initiator"}`; default initiator). Sends inbox notifications via the notification service.

## Data, templates and expressions

Whole run context: `inputs`, `steps.<nodeId>.output`, `item`, `index`, `items` (inside foreach),
`iteration` (inside loop), plus deterministic `now`, `nowIso`, `random()`.

- **Templates** (`{{ ... }}`) are data-only substitution, checked statically. Allowed inside:
  `agent.prompt`, `script.command/args/env/cwd`, `subflow.inputs`, `human.title/prompt`, `notify.title/text`,
  `note.text`, `fail.message`, `end.output`, `issueOp.input`, `decision.state` (string or recursive
  JSON values), `decision.images`, and decision question `instructions`/criteria descriptions
  (choice option keys are static). A whole-value template
  (`"{{ steps.x.output }}"`) preserves the raw JSON type; mixed templates stringify.
  No expressions inside `{{ }}` — `{{ inputs.a + 1 }}` is rejected.
- **Expressions** are pure JS evaluated in the sandbox with the same globals: `when` (transform/branch),
  `until`/`while` (loop), `items`, `concurrency` (when a string), `itemKey`. Use `===`, `&&`/`||`,
  comparisons, array methods; no I/O, no global state. `now`, `nowIso` and `random()` are
  deterministic/seeded per step; do not use `Date.now()`/`Math.random()` expectations.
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
- `{ "kind": "inherit" }` — inherit the run/thread workspace.
- `{ "kind": "thread" }` — the thread workspace.
- `{ "kind": "source", "sourceId": "...", "subpath"?: "..." }` — source root (or its subtree).
- `{ "kind": "worktree", "sourceId": "...", "worktreeId": "...", "subpath"?: "..." }` — a worktree.
- `{ "kind": "folder", "path": "/abs/dir", "hostId"?: "..." }` — a folder on a host.
- `{ "kind": "issue" }` — resolve from the issue snapshot when started from an issue.
- `{ "kind": "worktree-per-item" }` — foreach isolation: one worktree/branch per item.

`worktreePolicy`: `keep` (default) or `cleanup-on-success` (deletes clean, unpushed worktrees on
success only; warnings are reported in the result). `merge` is not part of the initial contract.

## Capabilities and effects

Compiled capabilities (`WorkflowVersion.capabilities`) collect `agents: [{ agentId, nodeIds }]`,
`tools`, `usesScripts`, `usesIssueOps`, `usesNotify`, `usesHuman`, `usesWorktrees`, `usesSubflows`,
`subflowWorkflowIds`. Preflight (`preflightWorkflow`) estimates steps/agent calls/cost ranges from
the spec + inputs (including decision steps inside `foreach`/`loop`/`parallel` and subflows expanded
recursively), lists agents/scripts, and warns about dynamic/large fan-out, unknown cost (`cost_estimate_unknown`,
including decision steps whose token usage is not statically known), the default decision model
(`decision_model_default`), missing script Vault keys (`vault_secret_missing`, severity `error`),
invalid inputs and limit overflow. Runs with decision steps require
confirmation (`confirmationRequired`). Effect nodes: `agent`, `script`, `issueOp`, `notify`; a
failure with unknown effect outcome becomes `indeterminate` and requires an explicit retry with an
idempotency key. `decision` is not an effect node and is not an agent call.
