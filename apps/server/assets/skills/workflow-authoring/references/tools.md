# `workflow_*` tool reference

All tools are in group `workflows` (pack `workflows`). Every call runs in the caller's organization;
the acting agent/thread is the run initiator/origin. Inputs are validated against contract schemas
from `packages/contracts/src/workflows-*.ts`; tool failures return `{ error, code?, action?, details?,
issues? }` (or throw a guard message).

## Lifecycle

```
workflow_template ──────────┐
workflow_def action list/get ┼─► (spec) ─► workflow_def action validate
agents_list (agent ids) ────┘                │
                                             ▼
                           workflow_def action create/update ─► action publish
                                                              │
                                                              ▼
 work: workflow_run ─► workflow_run_admin (status / events / pause / resume / stop / cancel / soft-stop / retry / step_retry)
 transfer: workflow_def action export ─► action import
 housekeeping: workflow_def action archive / restore
```

## Tools

### `workflow_def`
Manage workflow definitions by action (flat schema: `action` plus action-specific fields).
`list`, `get` and `export` are reads; `validate` is pure; `create`, `update`, `publish`,
`archive` and `import` are writes. Unknown action returns `workflow_input_invalid` naming the
valid actions.

#### action `list`
- Input: `{ action: "list", query?, tag?, status?: "draft"|"active"|"archived", sort?, limit?, offset?, detail? }`.
  `sort`: `updated_desc` (default), `updated_asc`, `created_desc`, `created_asc`, `name_asc`,
  `name_desc`; ties break by id. `limit` 1..200 (default 50), `offset` default 0.
- Returns `{ items, count, total, offset, limit, nextOffset? }`; `total` is filtered count before
  pagination, `nextOffset` appears when more rows remain. By default `items` are summary rows
  (`id, slug, name, description, tags, status, activeVersionId, draftVersionId,
  latestVersionNumber, versionCount, runCount, createdAt, updatedAt`) without specs. Pass
  `detail: true` for full `WorkflowDefinition` rows (including activeVersion/draft), or use
  action `get` for one definition. Archived definitions are hidden unless `status: "archived"`.
- Read-only.

#### action `get`
- Input: `{ action: "get", workflowId, versionId?, summary?, nodeIds? }`.
- Returns: `{ definition, version? }`. Without `versionId` returns activeVersion and draft (specs,
  inputSchema, outputSchema, capabilities, contentHash, version metadata). With `versionId` adds
  that immutable version.
- Large specs never clip: responses over ~24k chars are auto-projected (`autoProjected:true`,
  `originalChars`, `hint`) with specs stripped and `specSummary` included. Use `summary:true` for
  always-compact metadata + `specSummary` (`nodeCount`, `edgeCount`, `nodes` with id/type/label/
  phase/scope, `topLevelEdgeCount`), or `nodeIds:[...]` to project activeVersion/draft/version
  specs to selected nodes plus edges between kept nodes (`projection { nodeIds, matchedNodeIds,
  omittedNodes }`). `summary` and `nodeIds` are mutually exclusive. A `nodeIds`-projected spec is
  a read-only fragment: it drops `start`/`end` and omitted nodes/edges and is **not** a valid spec
  for action `create`/`update`/`publish` as-is; read the full spec or re-read omitted parts before
  saving.
- Use before action `update`, action `publish` and `workflow_run` (inspect `inputSchema`).
- Errors: `workflow_not_found` (use action `list`), `workflow_version_not_found`,
  `workflow_input_invalid`.

#### action `create`
- Input: `{ action: "create", name, slug?, description?, tags?, spec }` (`CreateWorkflowBody` —
  `name` 1..160, `slug?` lowercase `a-z0-9-` max 64 chars derived from name, `description?`,
  `tags?`, `spec` WorkflowSpec, full schema in the tool input and `references/spec-reference.md`).
- `name` is the canonical display name and is kept in sync with `spec.meta.name`: on create the
  wrapper name is written to the draft spec.
- Spec contract (node types including leaf `decision` nodes, graph/handle rules, step references,
  templates/expressions, loop output, JSON Schema, limits): `references/spec-reference.md`.
  Copy-paste complete specs: `references/skeletons.md`.
- Validates the spec before writing; run action `validate` first and fix every error plus
  warnings such as `branch_no_default` and missing container outcome handles. Returns
  `{ definition }`. A new definition stays a draft with no
  runnable version until action `publish` (`workflow_run` fails `version_not_published`).
- Errors: `workflow_validation_failed` (with `issues[]`: `path`, `code`, `message`, `severity`,
  `nodeId?`, `action`, and `details.issues`), `workflow_slug_taken` (call action `list` and pick
  another slug), `workflow_archived`, `policy_denied`, `workflow_input_invalid` (schema validation
  details).

#### action `update`
- Input: `{ action: "update", workflowId, name?, description?, tags?, spec?, specPatch? }` — at
  least one change field. `spec` replaces the draft spec; `specPatch` is an RFC 6902 JSON Patch
  array (`add`, `replace`, `remove`, `test` with JSON Pointer paths such as
  `/graph/nodes/4/prompt` or `/meta/description`) applied to the current draft spec (active spec
  when no draft exists), then validated; `replace` upserts object fields (array indices must
  exist). `spec` and `specPatch` are mutually exclusive. Use `specPatch` to edit large specs
  without resending them.
- Patches metadata and/or replaces/patch-applies the draft spec (validated before writing).
  Renaming with `name` updates `definition.name` and rewrites `spec.meta.name` of the mutable
  draft spec to match (the draft spec stays valid against the new name); published versions stay
  immutable. Returns `{ definition }`.
- Errors: `workflow_not_found`, `workflow_archived` (restore with action `archive` and
  `archived: false`), `workflow_validation_failed` (with issues against the resulting spec),
  `workflow_input_invalid` (patch errors carry `details.issues[].path` = `["specPatch", opIndex]`),
  `policy_denied`.

#### action `validate`
- Input: `{ action: "validate", spec, workflowId? }` (`spec` any JSON; a contract-shaped spec gets
  the richest diagnostics). `workflowId` is optional and supplies the existing-workflow context
  used by update/publish: pass the id of the workflow whose candidate spec you validate so
  self/cycle checks match update/publish (mutual subflow cycles are caught; a direct
  self-reference is allowed); omit it for a create/new spec.
- Returns `{ valid, issues }`; each issue has `path`, `code`, `message`, `severity` (`error`|
  `warning`), optional `nodeId` and `action`. `valid: true` means no errors; fix warnings such as
  `branch_no_default` and missing container outcome handles too (missing handles are warnings,
  not errors; specs remain valid).
- Checks graph/handles/references/templates/decision questions & images (1..16 questions, box needs
  exactly one image)/JSON Schema/limits, and in this org checks subflow links (`unknown_subflow_workflow`
  for missing/archived/unpublished workflows, `subflow_version_missing` for missing/unpublished
  pinned versions, `subflow_cycle` for mutual A→B→A cycles; direct self-reference during
  update/publish or with `workflowId` is allowed). Writes nothing and uses the same validation as
  create/update/publish. Use it after every spec edit. Issue codes, causes and fixes:
  `references/troubleshooting.md` (schema/graph/reference/template/limit codes, `branch_no_default`).

#### action `publish`
- Input: `{ action: "publish", workflowId, spec?, changeNote? }` — publish the current draft, or
  validate+publish a replacement spec. Returns `{ definition, version }` (new immutable version
  becomes active).
- Errors: `workflow_validation_failed`, `workflow_version_conflict` (a newer draft/version exists:
  re-read action `get` and reapply), `policy_denied`.

#### action `archive`
- Input: `{ action: "archive", workflowId, archived? }` (default `true`; `archived:false` restores).
- Hides from live lists and blocks new runs; running runs are not stopped; versions/history kept.
- Returns `{ definition, activeRunIds }`: `activeRunIds` lists non-terminal runs left running by
  archive (or still active on restore); stop them explicitly with `workflow_run_admin` action
  `"stop"` if needed.
- Errors: `workflow_not_found`, `policy_denied`.

#### action `export`
- Input: `{ action: "export", workflowId, versionId? }`.
- Returns the `WorkflowExportDocument` directly: `{ format: "harnesys.workflow", version: 1,
  exportedAt, definition, versions: WorkflowVersion[], dependencies: WorkflowDependencyRef[] }`.
  Secrets are never included. Pass this object as `document` to action `import`.
- Errors: `workflow_not_found`, `workflow_version_not_found`.

#### action `import`
- Input: `{ action: "import", document, name?, slug?, agentMapping?, overwrite? }`. `agentMapping`
  maps exported agentIds to new agent ids in this org (`{ "<oldAgentId>": "<newAgentId>" }`). `slug`
  defaults to the exported slug, but when a new `name` is supplied without `slug`, the slug is
  derived from that name. `overwrite: true` replaces a definition with the same slug; otherwise the
  conflict is refused.
- Each `versions[]` row must carry `spec`, `inputSchema`, `outputSchema`, `capabilities` and
  `contentHash` (plus version metadata). `workflow_input_invalid` is returned when the tool input
  or document fails the import schema (malformed document shape, missing required version fields);
  its `details` contain schema issues.
- `workflow_import_invalid` is for export-document semantic validation after the schema parse
  (e.g. `definitionId` mismatch, duplicate version numbers). `workflow_validation_failed` carries
  spec validation issues.
- Validates the document and every embedded spec before writing (CORE graph/schema issues come back
  in `issues[]` with paths prefixed by `document.versions[i].spec`; subflow links are validated
  against this org). The final definition name (override or exported) is also written into
  `spec.meta.name` of every imported version and `contentHash` is recomputed, so importing with a
  new name changes `contentHash`. The imported definition keeps the exported
  definition/version state (active/published versions stay active with remapped agent ids; draft-only
  stays draft; archived stays archived) and preserves version metadata such as `publishedAt`,
  `publishedBy` and `changeNote`. Returns `{ definition, idMapping }` where `idMapping =
  { definitionId: { from, to }, versionIds: { [oldVersionId]: newVersionId } }` maps exported ids to
  the newly created ids.
- Errors: `workflow_input_invalid` (import input/document schema), `workflow_import_invalid`
  (export-document semantic validation), `workflow_validation_failed`, `workflow_slug_taken`,
  `workflow_conflict`, `policy_denied`.

### `workflow_run`
- Input: `{ workflowId, versionId?, inputs?, budget?, idempotencyKey?, confirm? }` (origin and
  originRef are set by the host to the calling thread; unknown/origin fields are rejected by the
  tool input schema). `inputs` must satisfy the workflow `inputSchema`; `budget` caps
  `maxAgentCalls/maxSteps/maxTokens/maxCostUsd/deadlineMs` with `onExhaustion: ask|error|close`:
  `ask` pauses and creates an approval task; `error` settles the run as `failed` (or `timeout`
  for the deadline) with the mapped error; `close` settles the run as `cancelled` with outcome
  `cancelled`, `stopReason` `budget-exhausted` (or `deadline`) and `errorCode` `budget_max_steps`
  / `deadline_exceeded` (or the exceeded budget code).
- Returns `{ run }` immediately (status `queued`/`running`...). It is asynchronous: inspect with
  `workflow_run_admin` actions `"status"`/`"events"` when needed, intervene with `workflow_run_admin`
  actions `"pause"`/`"resume"`/`"stop"`/`"cancel"`/`"soft-stop"`/`"retry"`/`"step_retry"`. Do not poll action `"status"` in a loop — repeated unchanged
  active snapshots return `poll_loop_denied`. A run started from a thread posts a settle report that
  wakes the calling agent on terminal status; do other work or end your turn instead.
- Pass `idempotencyKey` when retrying this call to avoid duplicate runs. Keys are unique per
  organization; replaying the same key for the same workflow (and same explicit versionId, if
  given) returns the existing run, while reusing a key for another workflow/version fails with
  `idempotency_conflict`.
- **Confirmation.** Runs with agent/script/decision steps or estimated steps > 50 (default
  `confirmationStepThreshold`, e.g. dynamic foreach fan-out with high `maxItems`; or other
  preflight thresholds) are refused until confirmed: without `confirm: true` the call fails with
  `confirmation_required` and
  `details`
  containing `confirmationRequired: true`, `workflowId`, `steps`, `agentCalls`, `scripts` and
  `warnings`. Show that plan to the user, ask for explicit confirmation, and only then retry
  `workflow_run` with `confirm: true` (keep the same `idempotencyKey`). Never pass `confirm: true`
  on your own. `policy_denied` (permissions or org settings such as disabled workflows) cannot be
  overridden by `confirm: true` and must not be loop-retried. Deterministic, zero-cost effect steps
  (`http`, `tool`, `issueOp`, `notify`) do not by themselves set `confirmationRequired`; gate
  side-effecting HTTP/webhook or tool steps behind a `human` node when approval is needed. Tool
  steps run with the initiating agent's effective tool scope (agent initiators only), so they never
  widen the initiator's rights.
- Errors: `version_not_published` (publish first), `workflow_not_found`, `workflow_input_invalid`
  (inputs do not match `inputSchema`), `validation_error` (preflight warnings/errors such as
  `vault_secret_missing` for missing script/http/tool Vault keys or `decision_box_unsupported` when
  a box question targets a provider that cannot evaluate it), `confirmation_required`,
  `policy_denied`,
  `limit_max_items`, `limit_max_agent_calls`, `limit_max_concurrent_agents`, `budget_max_cost`/
  `budget_max_tokens`/`budget_max_steps`, `deadline_exceeded`.

### `workflow_run_admin`
- Flat input: `{ action, runId, ...action-specific fields }`. `action` is `"status"`, `"events"`,
  `"pause"`, `"resume"`, `"stop"`, `"cancel"`, `"soft-stop"`, `"retry"` or `"step_retry"`; an
  unknown action returns `workflow_input_invalid` naming the valid actions. `runId` is required for
  every action. Fields that belong to another action are rejected.
- `action: "status"` — input `{ action: "status", runId, include?, stepOffset?, stepLimit? }`:
  `include` selects top-level keys (`run`, `steps`, `failedSteps`, `humanTasks`, `amendments`,
  `artifacts`; omit for the full payload); `stepOffset` (>=0, default 0) and `stepLimit` (1..500)
  paginate `steps` (requires `steps` included or `include` omitted) and add `stepsTotal`,
  `stepsCount`, `stepsOffset`, `nextStepOffset?`.
  - One-shot diagnostic snapshot, **not a wait API**. Repeated calls for an active run whose status,
    steps and humanTasks have not changed within the cooldown return `poll_loop_denied`; do not poll
    it to wait for completion — a thread-started run posts a settle report that wakes the caller.
  - Returns `{ run, steps, failedSteps, humanTasks, amendments, artifacts }` (projected/paginated
    when requested). For llm steps the full model/tool call timeline is in `action: "events"`
    (`llm.call.*`/`llm.tool_call.*` events keyed by pathKey and attempt). Steps are ordered chronologically by `startedAt`; `failedSteps` lists every
    failed/indeterminate step (including failures routed through an `error` edge) with its error; a
    container whose error is attributed to a failed child step is not duplicated. Container steps
    (`parallel`/`foreach`/`loop`) also carry an aggregate `attempts[]`. `llm` steps and their
    attempts carry `llmTrace: { modelCallCount, toolCallCount, llmCalls[], toolCalls[] }` with each
    model call (model, status, finishReason, tokens, cost, duration, text/reasoning/error) and each
    tool call (toolCallId, name, status, callIndex, input, output, error, durationMs).
    - `run`: `status` (`queued|running|waiting|waiting_capacity|paused|completed|failed|cancelled|
      timeout`), `outcome` (`completed|failed|cancelled|timeout`), `outputs`, `verdict`, `usage
      {usd,tokens,steps,agentCalls,cacheReadTokens,cacheWriteTokens}` (`steps` counts executed
      leaf/container attempts, not `start`/`end`), `budget`, `stopReason`,
      `errorCode`, `error`, `waitingReason`, `origin`, `initiator`, timestamps.
    - `steps`: `nodeId`, `nodeType` (includes `decision`), `pathKey`, `status`
      (`queued|running|waiting|waiting_capacity|ok|failed|skipped|cancelled|indeterminate`),
      `currentAttempt`, `inputHash`, `input`, `output` (for decision: `{ answers, confidence,
      legend, usage, warnings, modelId?, model? }`),
      `artifactRefs`, `error`, `attempts[]` (`attempt`, `status`, `error`, `stallReason`, `childRunId`,
      `childThreadId`, `childWorkflowRunId`, `scriptRunId`, `humanTaskId`, `costUsd`, `tokens`,
      `cacheReadTokens`, `cacheWriteTokens`, `durationMs`).
    - `humanTasks`: durable `approval|form|question` tasks, `status: pending|answered|expired|cancelled`,
      `payload`, `schema?`, `assignee?`, `response?`, `deadlineAt?`, `answeredAt?`. Answer from the
      Inbox/run UI or human-task API.
    - `amendments`, `artifacts`: applied amendments and artifact references. Large step outputs
      (above the org artifact threshold, default 64 KiB) are replaced by `{$artifact: id}` with the
      id in `artifactRefs` and listed in `artifacts`; read the content via the artifact API instead of
      inflating the status payload.
  - Errors: `workflow_run_not_found`.
- `action: "events"` — input `{ action: "events", runId, fromSeq?, limit? }` (limit 1..500, default
  100; `fromSeq` returns seq > fromSeq).
  - Not a wait API: repeated reads with the same `runId`/`fromSeq` and unchanged `latestSeq` return
    `poll_loop_denied`; do not poll the journal.
  - Returns `{ runId, events, latestSeq, nextFromSeq }`; events are `{ id, runId, seq, type, payload,
    createdAt }` with `type` from `WORKFLOW_EVENT_TYPES` (`run.*`, `step.*`, `attempt.*`, `llm.call.*`,
    `llm.tool_call.*`, `human.*`, `artifact.created`, `amendment.created`). llm trace events carry
    pathKey, nodeId, attempt, callIndex, model, status, finishReason, text/reasoning/error, usage and
    toolCallCount (model calls) or toolCallId, name, input, output, error, status and durationMs
    (tool calls). Page with `nextFromSeq` until `nextFromSeq` is null.
  - Errors: `workflow_run_not_found`, `poll_loop_denied`.
- Steering actions: `action: "pause" | "resume" | "stop" | "cancel" | "soft-stop" | "retry"` —
  input `{ action, runId, reason?, stepPathKey?, input?, idempotencyKey? }`. `stepPathKey`,
  `input` and `idempotencyKey` are valid only with `action: "retry"`.
  - `reason?` is an audit reason: for `stop`/`cancel` it is persisted as `run.error.message`
    (`run.error.code: "cancelled"`) and shown in the settle card body; it is also recorded in
    events where applicable.
  - `pause`: stop scheduling new steps, active steps reach a safe point; a `paused` run (including a
    waiting timer/human/subflow run) is frozen — the ticker/recovery does not advance or settle it and
    its `waitingReason` is preserved. `resume`: emit `run.resumed` and continue the run (queued with
    the preserved reason; the first tick restores the wait or finishes an expired timer);
    `stop`/`cancel`: cascade-cancel steps/scripts/agent runs, including pending `wait`, `human` and
    `issueOp wait` steps; cancelled is terminal and the run cannot resume or settle again;
    `soft-stop`: stop after current steps;
    `retry`: new attempt for failed/indeterminate/cancelled work of the run (optional `stepPathKey`
    narrows; `input` replaces the input; pass `idempotencyKey` for effectful/indeterminate work —
    effects are never auto-retried).
  - Returns `{ run }`.
  - Errors: `workflow_run_not_found`, `workflow_invalid_state` (action does not fit current
    run status — check action `"status"`), `workflow_conflict` (concurrent control/amendment),
    `workflow_idempotency_required`, `policy_denied`.
- `action: "step_retry"` — input `{ action: "step_retry", runId, stepPathKey, input?, idempotencyKey?,
  restart?, reason? }`. `stepPathKey` comes from action `"status"` `steps[].pathKey`. `reason?` is
  an audit reason recorded with the retry. `restart:true` is intended only for restarting a
  live/active attempt (a running/waiting/queued step of a non-terminal run) as a new attempt while
  keeping the journal; it cannot restart completed steps, and completed steps never rerun.
  Indeterminate retry requires an explicit `idempotencyKey`.
  - Returns `{ step, run }`: this is an immediate snapshot before the new attempt executes
    (`run.status: "queued"`, `settledAt: null`); read actions `"status"`/`"events"` for progress and
    outcome. Completed steps are never rerun; changed input invalidates the step and descendants.
  - Errors: `workflow_run_not_found`, `workflow_step_not_found`, `workflow_step_not_retryable`
    (completed step, no failed/indeterminate/cancelled work to retry, or `restart:true` without a
    live/active attempt on a non-terminal run), `workflow_idempotency_required`,
    `workflow_conflict`, `policy_denied`.

### `workflow_template`
- Input: `{ action: "list" | "instantiate", ... }` (flat schema). Unknown actions return
  `workflow_input_invalid` naming the valid actions.
- `action: "list"`: input `{ action, query?, tag?, sort?, limit?, offset?, detail? }`. `sort`:
  `name_asc` (default), `name_desc`, `updated_desc`, `updated_asc`; `limit` 1..200 (default 50),
  `offset` default 0.
- Returns `{ items, count, total, offset, limit, nextOffset? }`. By default `items` are compact
  summaries `{ id, source: "bundled"|"org", name, description, tags, createdBy?, createdAt?,
  updatedAt? }` without spec; pass `detail: true` to include the full `spec`. Bundled ids are
  prefixed with `bundled:`:
  `bundled:audit-and-verify`, `bundled:fix-until-check`, `bundled:parallel-files-worktree`,
  `bundled:review-changes`, `bundled:research-cross-check`, `bundled:flaky-test-hunt`,
  `bundled:deep-research`, `bundled:human-approval-gate`, `bundled:pipeline-script-gate`,
  `bundled:decision-triage-gate`, `bundled:confidence-human-escalation`. Template
  specs use placeholder agent ids `11111111-1111-4111-8111-111111111101..108`.
- `action: "instantiate"`: input `{ action, templateId, name?, slug?, description?, tags?,
  specOverride? }`.
- Omitted fields come from the template; `specOverride` replaces the spec (validated; use it to map
  placeholder agent ids to real agents from `agents_list`). Creates a draft definition; the final
  definition `name` is kept in sync with `spec.meta.name`. Returns `{ definition }`.
- Errors: `workflow_template_not_found` (use `workflow_template` action `list`),
  `workflow_validation_failed`, `workflow_slug_taken`.

## Error codes and next actions

| Code | Meaning / next action |
|---|---|
| `workflow_input_invalid` | Tool input (or action `import` document/`versions[]` row) failed contract/import schema; fix fields listed in `details`/`details.issues` / `error` (`versions[]` require `spec`, `inputSchema`, `outputSchema`, `capabilities`, `contentHash`). |
| `workflow_validation_failed` | Spec/document has validation issues; fix every `issues[]` entry (`action`, `path`, `nodeId`) and re-run action `validate`. |
| `workflow_not_found` / `workflow_run_not_found` / `workflow_template_not_found` / `workflow_version_not_found` / `workflow_step_not_found` | Id does not exist in this org/run; call the matching list/get/status tool for exact ids. |
| `version_not_published` | Workflow has no active published version; call action `publish` or pass a published `versionId`. |
| `no_draft_version` | Publish without a draft; call action `update` first or pass a replacement `spec` to action `publish`. |
| `workflow_slug_taken` | Choose another `slug` (or `name`); check action `list`. |
| `workflow_archived` | Restore with `workflow_def` action `archive` `{ archived: false }`. |
| `workflow_version_conflict` / `workflow_conflict` | State changed concurrently; re-read (`workflow_def` action `get` / `workflow_run_admin` action `"status"`) and retry. |
| `idempotency_conflict` | The idempotencyKey already belongs to another workflow/version; use a unique key per workflow or retry with the same workflowId/versionId. |
| `workflow_invalid_state` | Steering action not valid for current run status (pause/resume/stop/cancel/soft-stop are invalid on terminal runs); read `workflow_run_admin` action `"status"`. |
| `workflow_step_not_retryable` | Step is not failed/indeterminate/cancelled, completed steps cannot be retried, or `restart:true` was used without a live/active attempt on a non-terminal run. |
| `workflow_idempotency_required` | Pass `idempotencyKey` for effectful/indeterminate retry. |
| `workflow_import_invalid` | Export-document semantic validation failed after schema parse (e.g. `definitionId` mismatch, duplicate version numbers); fix document per `details`/`issues`. |
| `confirmation_required` | Preflight requires explicit confirmation (`details.confirmationRequired: true`, `steps`, `agentCalls`, `scripts`, `warnings`). Show the plan to the user, ask for confirmation, then retry `workflow_run` with `confirm: true` and the same `idempotencyKey`; never confirm on your own. |
| `policy_denied` | Permissions or org policy (e.g. workflows disabled for the org). Report the denial to the user; `confirm: true` does not override it and the call must not be loop-retried. |
| `limit_max_items` / `limit_max_agent_calls` / `limit_max_concurrent_agents` | Reduce fan-out/concurrency or split work; the message names the limit. |
| `budget_max_cost` / `budget_max_tokens` / `budget_max_steps` / `deadline_exceeded` | Raise the run budget intentionally or narrow the workflow. |

HTTP/REST equivalents and audit records are handled by the server adapter; the pack never bypasses
the org permission checks or the confirmation policy.
