# Workflow validation and runtime troubleshooting

## Fast path before the first validation call

- Pass the spec as a JSON object under `spec`: `{ "spec": { "meta": { "name": "..." }, "graph": { "nodes": [...], "edges": [...] } } }`.
  Never stringify `spec` (`{ "spec": "{\"meta\":...}" }` is rejected) and never wrap arguments in
  `input`/`arguments`/`body`.
- Required shape: `meta.name` (string) and `graph { nodes, edges }`. `schemaVersion` defaults to 1;
  `inputs`, `outputs` and `phases` default to empty. Start from a copyable skeleton in
  `references/skeletons.md` or a bundled template instead of hand-building the first spec.
- Every graph needs exactly one `start`, at least one `end`, unique node/edge ids, valid
  `fromHandle`s, and `branch` nodes need a `default` edge. Do not put container bodies inline as
  bare arrays — `foreach`/`loop` use `body: { nodes, edges }`, `parallel` uses
  `branches: [{ id, graph: { nodes, edges } }]`.
- Loop output is `{ iterations, exhausted }`; branching directly on `steps.<loop>.output.passed`
  or `.summary` fails because those fields live on the last element of `iterations`. Add a
  `transform` after the loop to read `ctx.steps.<loop>.output.iterations.at(-1)`.

## Validation issues (`workflow_def` action `validate`, `workflow_def` actions `create`/`update`/`publish`, import)

Every issue is `{ path, code, message, severity, nodeId?, action? }`. Fix all `error` issues; also
fix `branch_no_default` warnings and warnings for missing expected container outcome handles
(`foreach` `done`/`empty`/`error`, `loop` `done`/`exhausted`/`error`, `parallel` `done`/`error`;
missing handles are warnings, not errors, so specs remain valid). Re-run `workflow_def` action `validate` until
`{ valid: true, issues: [] }`. Runtime fallback for missing container handles: a missing route
handle silently ends the graph early; a foreach item failure without an `error` edge fails the run
with the item error (e.g. `transform_failed`); an empty foreach without an `empty` edge falls
through/ends rather than erroring.

Import errors: `workflow_input_invalid` means the tool input or import document failed the import
schema (malformed shape, `versions[]` row missing `spec`/`inputSchema`/`outputSchema`/
`capabilities`/`contentHash`; see `details`); `workflow_import_invalid` means the export document
failed semantic validation after schema parse (e.g. `definitionId` mismatch, duplicate version
numbers). Importing with a new name rewrites `spec.meta.name` and recomputes `contentHash`.

| Code | Cause | Fix |
|---|---|---|
| `schema_invalid` | Contract Zod validation failed (missing required field, bad enum/id, wrong type). | Read `path` (e.g. `graph.nodes.2.outputSchema`, `graph.nodes.1.images`) and the message; fields are listed in `spec-reference.md`. |
| `unknown_field` | A key is not part of the workflow contract at that path (typos like `outputShema`, `timoutMs`, `promt`, or stray root fields). | Remove the key or rename it to the did-you-mean field; specs are strict. |
| `expression_compile_failed` | `when`/`until`/`while`/`items`/`concurrency`/`itemKey` or transform `code` has invalid JS syntax. | Fix the JS syntax; the same sandbox wrapper is checked at validation. |
| `schema_invalid` on decision `questions` / `images` | Empty or >16 questions, choice criteria empty/>50 options, score criteria empty/>50 levels, boolean criteria without `true`/`false`, non-PNG/JPEG image or box without exactly one image (`decision node with a box question requires exactly one image in images`). | Fix `questions` (1..16) and `images` (base64 PNG/JPEG data URL or template; exactly 1 when a `box` question is present), then `workflow_def` action `validate`. |
| `issue_op_input_invalid` | `issueOp.input` does not match the operation contract: unknown field, missing required field (`boardId`/`title`, `issueId`/`issueIds`), or wrong type. | Fix `input` per `spec-reference.md` (§ issueOp); use whole-value templates for ids from prior steps. |
| `schema_contradiction` / `schema_dialect` / `schema_*` | JSON Schema bounds conflict, required missing from properties with `additionalProperties:false`, enum/const mismatch, non-2020-12 `$schema`. | Use draft 2020-12; make `required` a subset of declared properties; fix min/max bounds. |
| `duplicate_node_id` / `duplicate_edge_id` / `duplicate_branch_case` / `duplicate_parallel_branch` | Ids repeat in one graph/container. | Use unique lowercase slug ids. |
| `start_count` / `end_count` / `start_has_incoming` | Graph/body lacks exactly one start or an end, or an edge targets start. | Every graph and container body needs one `start`, at least one `end`, and no incoming edge to start. |
| `edge_endpoint_missing` | Edge references a node id not in the same graph. | Fix `from`/`to` or create the node. |
| `poll_loop_denied` | Repeated unchanged `workflow_run_admin` actions `"status"`/`"events"`, `agents_run` action `status` or terminal snapshot while target is still active. | Stop polling — continue independent work or end the turn; re-check only after a state change or user request. |
| `edge_handle_invalid` | Handle not exposed by source node. | `out`/`error`; branch `case:<id>`/`default`; foreach `done`/`empty`/`error`; loop `done`/`exhausted`/`error`; parallel `done`/`error`. |
| `edge_ambiguous` | Two edges leave the same handle of one node. | Keep one outgoing edge per handle; use a branch node for alternatives. |
| `node_dead_end` | Non-terminal node has no outgoing edge. | Connect `out`/`done`/`exhausted`/`default`/`case:<id>` or remove the node. |
| `unreachable_node` | Node is not reachable from start. | Connect it or remove it. |
| `graph_cycle` | Edges form a cycle outside a loop body. | Use a `loop` node; only loop bodies repeat. |
| `branch_no_default` (warning) | Branch has no `default` edge; an unmatched expression fails the node with `branch_no_match`. | Add a `default` edge (to a handler/end/fail node). |
| Missing container outcome handles (warning) | `foreach`/`loop`/`parallel` lacks an expected handle edge (`done`/`empty`/`exhausted`/`error`). Not an error: spec stays valid, but runtime falls back (missing route ends graph early; foreach item failure without `error` fails run; empty foreach without `empty` falls through). | Connect the expected handles from the container node. |
| `unknown_phase` | `node.phase` is not in `spec.phases`. | Add the phase or remove `node.phase`. |
| `step_reference_not_preceding` / `unknown_step_reference` | `steps.<id>` is not guaranteed executed before the node (forward/self/sibling branch), or a loop `until` references a step that does not dominate every end, or `while` references a body step. | Reference only dominating/outer steps; pass data through container output; use `until` (not `while`) for body step outputs in loops. |
| `steps_reference_missing_node` / `dynamic_step_reference` | `steps` used without an id or with `steps[expr]`. | Use static `steps.<nodeId>.output.field`. |
| `scope_variable_unavailable` | `item`/`index`/`items` outside foreach, or `iteration` outside loop. | Move the expression into the container body/condition or reference an outer input. |
| `template_syntax` / `template_expression_invalid` / `template_reference_unknown` | `{{ }}` malformed, expression/arithmetic inside template, unknown root. Also reported for paths in decision `state` (string or JSON), `images`, `questions.<id>.instructions` and criteria descriptions. | Templates allow only data references `inputs/steps/item/index/items/iteration` (e.g. `{{ steps.x.output.y }}`); compute in a transform or expression field. Choice option keys are static and never templated. |
| `loop_missing_condition` | Loop has neither `until` nor `while`. | Add at least one bound condition (schema requires it). |
| `secret_literal_forbidden` | Literal secret in `http` auth/url/headers/query/body or `tool.input` secret-named key (including sensitive headers). | Move it to the Vault and reference it as `secret:NAME` or `${secret:NAME}`. |
| `http_invalid_url` | `http.url` is not an absolute http/https URL (or has userinfo). | Use an absolute `https://` URL (templates allowed); pass credentials via `auth`. |
| `http_body_ignored` (warning) | `http.body` is declared on `GET`/`HEAD`. | Remove `body` or switch to `POST`/`PUT`/`PATCH`/`DELETE`. |
| `tool_not_allowed` | `tool.name` is a workflow-control or interactive tool (`workflow_*`, `ask_user`, `map`, `wait`). | Use a concrete MCP or pack tool name. |
| `limit_max_items` / `limit_max_concurrency` / `limit_max_agent_calls` / `limit_loop_iterations` / `limit_nodes` / `limit_total_nodes` / `limit_graph_nesting` | Exceeds contract limits. | Reduce fan-out/iterations/nodes; split the workflow; concurrency 1..256; agent calls ≤1000/run; 1000 nodes/graph, 4096 total; nesting 16. |
| `subflow_depth_exceeded` / `unknown_subflow_workflow` | Subflow depth >8, or `workflowId` is missing, archived, or has no published version in this org. Checked by `workflow_def` action `validate`, create/update/publish and import. | Reduce nesting; use an existing workflow id from `workflow_def` action `list` and publish it first (direct self-reference during update/publish is allowed). |
| `subflow_version_missing` | Pinned subflow `versionId` does not exist or is not published. | Publish that version, or omit `versionId` to use the child's active published version. |
| `subflow_cycle` | Subflow references form a cycle through resolved published versions (e.g. A→B→A), including cycles reachable through currently updated/published workflows. | Break the cycle: remove the subflow link that closes the loop or split the shared logic into an acyclic workflow. |

## Runtime error codes (`WorkflowRunError.code`) and stop reasons

`Workspace unavailable`: `workspace_unavailable` (placement/workspace could not resolve),
`cwd_not_found` (script `cwd` directory missing), `cwd_outside_workspace` (script `cwd` escapes
the workspace root); these fail before an attempt with no side effects. Fix the workspace binding
or `cwd`.

Agent: `agent_failed`, `agent_not_found` (unknown agent id; preflight also reports it),
`agent_stalled` (stall watchdog exhausted ≤5 restarts), `agent_invalid_output` (output failed
`outputSchema` after repair attempts), `schema_repair_exhausted` (repair attempts exhausted ≤5),
`permission_denied` (agent triggered a permission ask; workflow agent steps have no interactive
approval channel, so the child run is cancelled and the step fails fast — `node.permissions.allow`
pre-approves tool policy asks (`tool:<toolName>` / `tool:<toolName>:<action>`) but never overrides deny or file-access roots; widen the node
workspace for paths outside it or handle it on an `error` edge). Tighten prompt/outputSchema; retry
explicitly.

Decision: `decision_failed` (decision model declined/errored/stalled) and `decision_timeout`
(node `timeoutMs`); decision is not an effect node. Script: `script_failed`, `script_timeout`,
`vault_secret_missing` (script/env/http/tool references a Vault key that is absent/empty — set it in
the Vault or fix the `secret:NAME`/`var:NAME`/`${secret:NAME}`/`${var:NAME}` reference).
HTTP: `http_failed` (network/non-2xx/egress blocked; non-2xx details carry `status`,
`bodyPreview` capped at 2000 chars, `bodyTruncated`; sensitive response headers are masked and full
headers/body are not copied into errors), `http_timeout`, `http_invalid_output` (response did not
match `outputSchema`; failure kind `invalid-output`, retryable via `retryOn: ["invalid-output"]`),
`vault_secret_missing`. Tool: `tool_failed` (tool error/unsupported tool), `tool_timeout`,
`tool_invalid_output` (result did not match `outputSchema`, failed as `invalid-output`),
`tool_not_found` (not granted/enabled in the initiating agent's effective scope; details carry
`available`, `availableTotal`, hint), `permission_denied` (tool gate asks for interactive approval,
or a non-agent initiator tried a tool step), `vault_secret_missing`. Literal secrets in
`http`/`tool` specs (including `tool.input` sensitive keys) fail validation with
`secret_literal_forbidden`; workflow-control/interactive tools fail with `tool_not_allowed`;
`http.body` on `GET`/`HEAD` warns `http_body_ignored`.
Transform: `transform_failed`, `transform_timeout`
(sandbox limits/syntax/runtime; source has no I/O). Expressions: `expression_compile_failed`
(syntax), `expression_evaluation_failed` (runtime), `step_not_executed` (condition references a
step with no output in the current scope/iteration). Branch: `branch_no_match` (no case matched and
no default route). Subflow: `subflow_failed` (carries `details.childStatus` and
`details.childErrorCode`), `subflow_depth_exceeded`. Human: `human_timeout`.
Wait: `wait_timeout`. Effects: `issue_op_failed`, `notify_failed` (unresolved explicit
actor/org-role targets carry `details.unresolved`). Effect ambiguity: `indeterminate`
(requires explicit retry with idempotencyKey). Foreach: `foreach_items_not_array`,
`duplicate_item_key`, `limit_max_items`, `limit_max_concurrent_agents`; fail-fast containers keep
partial `{ values, errors }` in `output`/`error.details.partial` for the `error` edge, and without
an `error` edge an item failure fails the run with the item error (e.g. `transform_failed`);
`errors[].key` and paths/worktree branches use stringified keys (`String()` for number/boolean,
`JSON.stringify` for object, fallback `String(index)` for null/undefined). Limits/budget:
`limit_max_agent_calls`, `budget_max_cost`, `budget_max_tokens`, `budget_max_steps`,
`deadline_exceeded`, `capacity_unavailable` (node-level `node.budget` failures carry
`details.scope: "node"` and the node id/limit/usage). Lifecycle/policy: `cancelled`,
`workflow_not_found`, `version_not_published`, `policy_denied`, `internal_error`.

Preflight warnings (severity `warning`, do not block `valid:true`): `decision_model_default` when a
decision node omits `model` (org default/first available decision model is used),
`cost_estimate_unknown` when decision/model token usage or dynamic fan-out makes cost
non-static (expected for decision nodes; post-hoc cost is recorded from provider-reported cost or
org model pricing fallback), `dynamic_fanout`, `large_fanout`. Preflight errors (severity `error`, block
`workflow_run` and are returned by the preflight API/run dialog): `workspace_source_missing`
(static source/worktree workspace id not found; message lists available sources),
`agent_not_found` (static agent node id not found; message lists available agents),
`subflow_dependency_missing` (missing/archived/unpublished subflow workflow at run preflight; `workflow_def` action `validate` uses `unknown_subflow_workflow`),
`subflow_version_missing` (missing/unpublished pinned version; also used by `workflow_def` action `validate`), `vault_secret_missing` (a `script.env`, `http` or `tool` Vault reference points to a
missing/empty key; message names the storage key, node type/id and field), `decision_box_unsupported`
(a `decision` node has a `box` question but the resolved decision model driver — e.g. OpenRouter —
cannot evaluate boxes; use a typesafe provider such as Alibaba/Qwen or remove the box question),
`decision_model_unavailable` / `decision_model_not_decision` (box-decision model is missing, disabled
or not kind Decision; `workflow_def` action `validate` checks only schema/questions/images and does not depend on
provider/model, returning `{ valid, issues }` without preflight details — these driver/model checks
run at `workflow_run` preflight and surface as `validation_error`; workflow tools do not list
decision models, so inspect the Providers page/provider API), invalid inputs and limit overflow.
Preflight recursively expands subflows
(scripts, agents, decisions, estimates, warnings and confirmation), and reports unresolved subflow
dependencies/versions, cycles (`subflow_cycle`) and depth overflow (`subflow_depth_exceeded`) as
errors. Runs with decision or agent/script steps — including scripts/agents inside subflows — or
estimated steps > 50 (default `confirmationStepThreshold`, e.g. a dynamic foreach with high
`maxItems`) set `confirmationRequired: true` and need explicit confirmation. Deterministic
workflows below the step threshold do not require confirmation.

`run.stopReason`: `user-stop`, `user-cancel`, `deadline`, `budget-exhausted`, `step-error`,
`subflow-error`, `parent-cancelled`, `capacity-timeout`, `issue-inactive`, `policy-denied`,
`amendment-conflict`. `run.outcome`: `completed`, `failed`, `cancelled`, `timeout` — a run
`verdict` is a separate optional business-result token from the output.

## Step and run statuses

- Run statuses: `queued`, `running`, `waiting`, `waiting_capacity`, `paused` (non-terminal);
  `completed`, `failed`, `cancelled`, `timeout` (terminal).
- Step statuses: `queued`, `running`, `waiting`, `waiting_capacity`, `ok`, `failed`, `skipped`,
  `cancelled`, `indeterminate`.
- Attempt statuses: `running`, `ok`, `failed`, `cancelled`, `timeout`, `stalled`, `indeterminate`;
  stall reasons `stalled`, `lost_reply`, `abandoned`.

## Control and retry errors

- `pause` freezes a run (including a `waiting` timer/human/subflow run): while `paused` it is not
  advanced by the ticker/recovery, keeps its `waitingReason`, and does not settle. `resume` emits
  `run.resumed`, returns the run to `queued` with the preserved reason, and the first tick continues
  or re-enters the wait (a timer deadline that passed during the pause completes immediately after
  resume).
- `workflow_invalid_state`: e.g. pause on a terminal run, retry on a completed run, resume on a
  running run. Read `workflow_run_admin` action `"status"` and choose an action matching
  the status.
- `workflow_step_not_retryable`: step has no failed/indeterminate/cancelled work to retry, is a
  completed step (completed steps cannot be retried and never rerun), or `restart:true` was used
  without a live/active attempt (running/waiting/queued step of a non-terminal run).
  `restart:true` only restarts a live/active attempt as a new attempt; indeterminate retry still
  requires an explicit `idempotencyKey`.
- `workflow_idempotency_required`: an effectful/indeterminate step or run retry needs an explicit
  `idempotencyKey`. Do not omit it for effects. A new attempt without an explicit key gets a
  deterministic key `wf:<hash(runId:pathKey:attempt)>`; retry attempt 2 therefore uses a new key
  and does not dedupe against attempt 1 — pass the same `idempotencyKey` to repeat an effect with
  dedupe (for `indeterminate`, an explicit key is required).
- `workflow_conflict`: concurrent control/amendment; re-read state and retry.
- `version_not_published`: publish first (`workflow_def` action `publish`).
- `confirmation_required`: `workflow_run` needs explicit confirmation (`details` carries
  `confirmationRequired: true`, `steps`, `agentCalls`, `scripts`, `warnings`). Show the plan to the
  user, ask for confirmation, then retry `workflow_run` with `confirm: true` (same
  `idempotencyKey`). Never pass `confirm: true` without the user's confirmation; no run was
  created by the refused call.
- `policy_denied`: permission or org policy denial (e.g. `workflowsEnabled=false`). Report it to
  the user; `confirm: true` does not override it and a policy denial is not retried in a loop.

## Debugging a stuck or failed run

1. `workflow_run_admin { action: "status", runId }`: read `run.status`, `waitingReason`, `stopReason`, `errorCode/error`,
   `failedSteps` (failed/indeterminate steps, including failures handled by error edges; a container
   whose error is attributed to a failed child step is not duplicated), steps (container steps also
   have an aggregate attempt in `attempts[]`) and the last attempts (`error`, `stallReason`, child
   ids, cost). `run.usage.steps` counts executed leaf/container attempts (not `start`/`end`).
2. `workflow_run_admin { action: "events", runId, fromSeq: 0, limit: 200 }`: trace `run.*`, `step.*`, `attempt.*`,
   `human.*` events in seq order; page with `nextFromSeq`.
3. For agent failures: inspect the step attempt (`childRunId`/`childThreadId`) and fix prompt or
   `outputSchema`; for script failures inspect exit/stdout/`scriptRunId`; for transform failures
   check `code` syntax and sandbox limits.
4. Retry only the failed step with `workflow_run_admin { action: "step_retry", runId, stepPathKey,
   ...(idempotencyKey) }` (prefer `input` unchanged unless the input itself was wrong); use
   `workflow_run_admin` action `"retry"` for whole-run retry.
5. For `waiting_capacity`, inspect the named capacity/limit in the event detail; it resumes
   automatically when capacity frees or the org limit is raised.
6. Human gates: `workflow_run_admin` action `"status"` `humanTasks` shows pending/answered/expired/cancelled tasks and
   responses; answer `approval` with `{ decision: "approved"|"denied", note? }`, `form` with
   `{ values }`, `question` with `{ answer }` via the Inbox/run UI or human-task API.
