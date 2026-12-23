# `workflow_*` tool reference

All tools are in group `workflows` (pack `workflows`). Every call runs in the caller's organization;
the acting agent/thread is the run initiator/origin. Inputs are validated against contract schemas
from `packages/contracts/src/workflows-*.ts`; tool failures return `{ error, code?, action?, details?,
issues? }` (or throw a guard message).

## Lifecycle

```
workflow_templates_list ─┐
workflow_list / get ─────┼─► (spec) ─► workflow_validate ─► workflow_create / workflow_update
agents_list (agent ids) ─┘                                       │
                                                                 ▼
                                                        workflow_publish
                                                                 │
                                                                 ▼
 work: workflow_run ─► workflow_status / workflow_events ─► workflow_control / workflow_step_retry
 transfer: workflow_export ─► workflow_import           housekeeping: workflow_archive
```

## Tools

### `workflow_list`
- Input: `{ query?, tag?, status?: "draft"|"active"|"archived", sort?, limit?, offset?, detail? }`.
  `sort`: `updated_desc` (default), `updated_asc`, `created_desc`, `created_asc`, `name_asc`,
  `name_desc`; ties break by id. `limit` 1..200 (default 50), `offset` default 0.
- Returns `{ items, count, total, offset, limit, nextOffset? }`; `total` is filtered count before
  pagination, `nextOffset` appears when more rows remain. By default `items` are summary rows
  (`id, slug, name, description, tags, status, activeVersionId, draftVersionId,
  latestVersionNumber, versionCount, runCount, createdAt, updatedAt`) without specs. Pass
  `detail: true` for full `WorkflowDefinition` rows (including activeVersion/draft), or use
  `workflow_get` for one definition. Archived definitions are hidden unless `status: "archived"`.
- Read-only.

### `workflow_get`
- Input: `{ workflowId, versionId? }`.
- Returns: `{ definition, version? }`. Without `versionId` returns activeVersion and draft (specs,
  inputSchema, outputSchema, capabilities, contentHash, version metadata). With `versionId` adds
  that immutable version.
- Use before `workflow_update`, `workflow_publish` and `workflow_run` (inspect `inputSchema`).
- Errors: `workflow_not_found` (use `workflow_list`), `workflow_version_not_found`.

### `workflow_create`
- Input: `CreateWorkflowBody` — `name`, `slug?` (lowercase `a-z0-9-`, derived from name), `description?`,
  `tags?`, `spec` (WorkflowSpec, full schema in the tool input).
- Validates the spec before writing. Returns `{ definition }`.
- Errors: `workflow_validation_failed` (with `issues[]`: `path`, `code`, `message`, `severity`,
  `nodeId?`, `action`), `workflow_slug_taken`, `workflow_archived`, `policy_denied`,
  `workflow_input_invalid` (schema validation details).

### `workflow_update`
- Input: `{ workflowId, name?, description?, tags?, spec? }` — at least one change field.
- Patches metadata and/or replaces the draft spec (validated before writing). Published versions stay
  immutable. Returns `{ definition }`.
- Errors: `workflow_not_found`, `workflow_archived` (restore with `workflow_archive archived:false`),
  `workflow_validation_failed`, `policy_denied`.

### `workflow_validate`
- Input: `{ spec }` (any JSON; a contract-shaped spec gets the richest diagnostics).
- Returns `{ valid, issues }`; each issue has `path`, `code`, `message`, `severity` (`error`|
  `warning`), optional `nodeId` and `action`. `valid: true` means no errors; fix warnings such as
  `branch_no_default` too.
- Checks graph/handles/references/templates/decision questions & images (1..16 questions, box needs
  exactly one image)/JSON Schema/limits. Pure: writes nothing, uses the same CORE validation as
  create/update/publish. Use it after every spec edit.

### `workflow_publish`
- Input: `{ workflowId, spec?, changeNote? }` — publish the current draft, or validate+publish a
  replacement spec. Returns `{ definition, version }` (new immutable version becomes active).
- Errors: `workflow_validation_failed`, `workflow_version_conflict` (a newer draft/version exists:
  re-read `workflow_get` and reapply), `policy_denied`.

### `workflow_archive`
- Input: `{ workflowId, archived? }` (default `true`; `archived:false` restores).
- Hides from live lists and blocks new runs; running runs are not stopped; versions/history kept.
- Returns `{ definition }`. Errors: `workflow_not_found`, `policy_denied`.

### `workflow_run`
- Input: `{ workflowId, versionId?, inputs?, budget?, idempotencyKey?, confirm? }` (origin and
  originRef are set by the host to the calling thread; unknown/origin fields are rejected by the
  tool input schema). `inputs` must satisfy the workflow `inputSchema`; `budget` caps
  `maxAgentCalls/maxSteps/maxTokens/maxCostUsd/deadlineMs` with `onExhaustion: ask|error|close`.
- Returns `{ run }` immediately (status `queued`/`running`...). It is asynchronous: inspect with
  `workflow_status`/`workflow_events` when needed, intervene with `workflow_control`/
  `workflow_step_retry`. Do not poll `workflow_status` in a loop — repeated unchanged active
  snapshots return `poll_loop_denied`. A run started from a thread posts a settle report that wakes
  the calling agent on terminal status; do other work or end your turn instead.
- Pass `idempotencyKey` when retrying this call to avoid duplicate runs.
- **Confirmation.** Runs with agent/script/decision steps (or other preflight thresholds) are
  refused until confirmed: without `confirm: true` the call fails with `confirmation_required` and
  `details`
  containing `confirmationRequired: true`, `workflowId`, `steps`, `agentCalls`, `scripts` and
  `warnings`. Show that plan to the user, ask for explicit confirmation, and only then retry
  `workflow_run` with `confirm: true` (keep the same `idempotencyKey`). Never pass `confirm: true`
  on your own. `policy_denied` (permissions or org settings such as disabled workflows) cannot be
  overridden by `confirm: true` and must not be loop-retried.
- Errors: `version_not_published` (publish first), `workflow_not_found`, `workflow_input_invalid`
  (inputs do not match `inputSchema`), `confirmation_required`, `policy_denied`, `limit_max_items`,
  `limit_max_agent_calls`, `limit_max_concurrent_agents`, `budget_max_cost`/`budget_max_tokens`/
  `budget_max_steps`, `deadline_exceeded`.

### `workflow_status`
- Input: `{ runId, include?, stepOffset?, stepLimit? }`: `include` selects top-level keys (`run`, `steps`, `humanTasks`, `amendments`, `artifacts`; omit for the full payload); `stepOffset` (>=0, default 0) and `stepLimit` (1..500) paginate `steps` (requires `steps` included or `include` omitted) and add `stepsTotal`, `stepsCount`, `stepsOffset`, `nextStepOffset?`.
- One-shot diagnostic snapshot, **not a wait API**. Repeated calls for an active run whose status,
  steps and humanTasks have not changed within the cooldown return `poll_loop_denied`; do not poll
  it to wait for completion — a thread-started run posts a settle report that wakes the caller.
- Returns `{ run, steps, humanTasks, amendments, artifacts }` (projected/paginated when requested).
  - `run`: `status` (`queued|running|waiting|waiting_capacity|paused|completed|failed|cancelled|
    timeout`), `outcome` (`completed|failed|cancelled|timeout`), `outputs`, `verdict`, `usage
    {usd,tokens,steps,agentCalls,cacheReadTokens,cacheWriteTokens}`, `budget`, `stopReason`,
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
  - `amendments`, `artifacts`: applied amendments and artifact references.
- Errors: `workflow_run_not_found`.

### `workflow_events`
- Input: `{ runId, fromSeq?, limit? }` (limit 1..500, default 100; `fromSeq` returns seq > fromSeq).
- Not a wait API: repeated reads with the same `runId`/`fromSeq` and unchanged `latestSeq` return
  `poll_loop_denied`; do not poll the journal.
- Returns `{ runId, events, latestSeq, nextFromSeq }`; events are `{ id, runId, seq, type, payload,
  createdAt }` with `type` from `WORKFLOW_EVENT_TYPES` (`run.*`, `step.*`, `attempt.*`, `human.*`,
  `artifact.created`, `amendment.created`). Page with `nextFromSeq` until `nextFromSeq` is null.
- Errors: `workflow_run_not_found`, `poll_loop_denied`.

### `workflow_control`
- Input: `{ runId, action: "pause"|"resume"|"stop"|"cancel"|"soft-stop"|"retry", reason?,
  stepPathKey?, input?, idempotencyKey? }`. The last three fields are valid only with `action:
  "retry"`.
- `pause`: stop scheduling new steps, active steps reach a safe point; `resume`: continue;
  `stop`/`cancel`: cascade-cancel steps/scripts/agent runs; `soft-stop`: stop after current steps;
  `retry`: new attempt for failed/indeterminate/cancelled work of the run (optional `stepPathKey`
  narrows; `input` replaces the input; pass `idempotencyKey` for effectful/indeterminate work —
  effects are never auto-retried).
- Returns `{ run }`.
- Errors: `workflow_run_not_found`, `workflow_invalid_state` (action does not fit current run
  status — check `workflow_status`), `workflow_conflict` (concurrent control/amendment),
  `workflow_idempotency_required`, `policy_denied`.

### `workflow_step_retry`
- Input: `{ runId, stepPathKey, input?, idempotencyKey?, restart?, reason? }`. `stepPathKey` comes
  from `workflow_status.steps[].pathKey`. `restart:true` restarts a live agent attempt as a new
  attempt while keeping the journal.
- Returns `{ step, run }`. Completed preceding steps are not rerun; changed input invalidates the
  step and descendants.
- Errors: `workflow_run_not_found`, `workflow_step_not_found`, `workflow_step_not_retryable`
  (not failed/indeterminate/cancelled, or already running), `workflow_idempotency_required`,
  `workflow_conflict`, `policy_denied`.

### `workflow_templates_list`
- Input: `{ query?, tag?, sort?, limit?, offset?, detail? }`. `sort`: `name_asc` (default),
  `name_desc`, `updated_desc`, `updated_asc`; `limit` 1..200 (default 50), `offset` default 0.
- Returns `{ items, count, total, offset, limit, nextOffset? }`. By default `items` are compact
  summaries `{ id, source: "bundled"|"org", name, description, tags, createdBy?, createdAt?,
  updatedAt? }` without spec; pass `detail: true` to include the full `spec`. Bundled ids are
  prefixed with `bundled:`:
  `bundled:audit-and-verify`, `bundled:fix-until-check`, `bundled:parallel-files-worktree`,
  `bundled:review-changes`, `bundled:research-cross-check`, `bundled:flaky-test-hunt`,
  `bundled:deep-research`, `bundled:human-approval-gate`, `bundled:pipeline-script-gate`,
  `bundled:decision-triage-gate`, `bundled:confidence-human-escalation`. Template
  specs use placeholder agent ids `11111111-1111-4111-8111-111111111101..108`.

### `workflow_template_instantiate`
- Input: `{ templateId, name?, slug?, description?, tags?, specOverride? }`.
- Omitted fields come from the template; `specOverride` replaces the spec (validated; use it to map
  placeholder agent ids to real agents from `agents_list`). Creates a draft definition. Returns
  `{ definition }`.
- Errors: `workflow_template_not_found` (use `workflow_templates_list`), `workflow_validation_failed`,
  `workflow_slug_taken`.

### `workflow_export`
- Input: `{ workflowId, versionId? }`.
- Returns the `WorkflowExportDocument` directly: `{ format: "harnesys.workflow", version: 1,
  exportedAt, definition, versions: WorkflowVersion[], dependencies: WorkflowDependencyRef[] }`.
  Secrets are never included. Pass this object as `document` to `workflow_import`.
- Errors: `workflow_not_found`, `workflow_version_not_found`.

### `workflow_import`
- Input: `{ document, name?, slug?, agentMapping?, overwrite? }`. `agentMapping` maps exported
  agentIds to new agent ids in this org (`{ "<oldAgentId>": "<newAgentId>" }`). `overwrite: true`
  replaces a definition with the same slug/name; otherwise the conflict is refused.
- Validates the document and every embedded spec before writing (CORE graph/schema issues come back
  in `issues[]` with paths prefixed by `document.versions[i].spec`). The imported definition is a
  draft until validated/published. Returns `{ definition }`.
- Errors: `workflow_import_invalid`, `workflow_validation_failed`, `workflow_slug_taken`,
  `workflow_conflict`, `policy_denied`.

## Error codes and next actions

| Code | Meaning / next action |
|---|---|
| `workflow_input_invalid` | Tool input failed contract schema; fix fields listed in `details.issues` / `error`. |
| `workflow_validation_failed` | Spec/document has validation issues; fix every `issues[]` entry (`action`, `path`, `nodeId`) and re-run `workflow_validate`. |
| `workflow_not_found` / `workflow_run_not_found` / `workflow_template_not_found` / `workflow_version_not_found` / `workflow_step_not_found` | Id does not exist in this org/run; call the matching list/get/status tool for exact ids. |
| `version_not_published` | Workflow has no active published version; call `workflow_publish` or pass a published `versionId`. |
| `workflow_slug_taken` | Choose another `slug` (or `name`); check `workflow_list`. |
| `workflow_archived` | Restore with `workflow_archive { archived: false }`. |
| `workflow_version_conflict` / `workflow_conflict` | State changed concurrently; re-read (`workflow_get`/`workflow_status`) and retry. |
| `workflow_invalid_state` | Control action not valid for current run status; read `workflow_status`. |
| `workflow_step_not_retryable` | Step is not failed/indeterminate/cancelled or is already running. |
| `workflow_idempotency_required` | Pass `idempotencyKey` for effectful/indeterminate retry. |
| `workflow_import_invalid` | Import document failed contract validation; fix `details`/`issues`. |
| `confirmation_required` | Preflight requires explicit confirmation (`details.confirmationRequired: true`, `steps`, `agentCalls`, `scripts`, `warnings`). Show the plan to the user, ask for confirmation, then retry `workflow_run` with `confirm: true` and the same `idempotencyKey`; never confirm on your own. |
| `policy_denied` | Permissions or org policy (e.g. workflows disabled for the org). Report the denial to the user; `confirm: true` does not override it and the call must not be loop-retried. |
| `limit_max_items` / `limit_max_agent_calls` / `limit_max_concurrent_agents` | Reduce fan-out/concurrency or split work; the message names the limit. |
| `budget_max_cost` / `budget_max_tokens` / `budget_max_steps` / `deadline_exceeded` | Raise the run budget intentionally or narrow the workflow. |

HTTP/REST equivalents and audit records are handled by the server adapter; the pack never bypasses
the org permission checks or the confirmation policy.
