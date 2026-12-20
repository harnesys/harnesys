# Workflow patterns and anti-patterns

Bundled starter specs live in `apps/server/assets/workflows/*.json` (see `templates.md`); copy
their shapes instead of inventing new ones. Every example below must still pass `workflow_validate`.

## 1. Fan-out + structured schema + verification (S1)

`start -> discover (agent, outputSchema { candidates }) -> foreach (items:
steps.discover.output.candidates, itemKey: "item.id") -> body [scan (agent) -> verify (agent,
outputSchema { verified, ... }) -> end output { file: "{{ item.file }}", scan: "...", verification:
"..." }] -> transform (filter false positives) -> report (agent, outputSchema) -> end`.

- Give **every** item agent an `outputSchema` (`additionalProperties: false`, explicit types); put
  "Return ONLY JSON …" in the prompt. Invalid output is repaired/retried up to 5 attempts, then the
  step fails instead of passing prose downstream.
- `foreach` default `errorMode` is `fail-fast`; use `collect-errors`/`collect-null` when one bad
  item should not kill the run, and read `steps.<foreach>.output.values` / `.errors` in a
  `transform`.
- `foreach empty` handle: route it to the same post-processing or an end so an empty list is not a
  dead end.
- Final `end.output` uses whole-template bindings to preserve raw arrays/objects:
  `{ "confirmed": "{{ steps.filter.output.confirmed }}", "dropped": "{{ steps.filter.output.dropped }}" }`.
- Reference template: `audit-and-verify.json`.

## 2. Review changed files -> dedupe/rank -> summary (S4)

`foreach over inputs.files` with `review` agent returning `{ findings: [...] }`; flatten/dedupe/sort
by severity in a `transform` (pure JS, deterministic); final agent writes a ranked summary using
`{{ steps.collect.output }}`. Keep per-file `review` independent; never let a file agent see other
files' output. Reference: `review-changes.json`.

## 3. Parallel files with `worktree-per-item` (S3)

- Put `workspace: { "kind": "worktree-per-item" }` on the `foreach` (and optional `worktreePolicy:
  "keep"` or `"cleanup-on-success"`); keep `concurrency` bounded (`number` or expression from an
  integer input with schema `minimum: 1, maximum: 64`; the runtime clamps to org limits 1..256).
- Keep one or two agents per item (work + verify) and set `maxItems` realistically: 400 items × 2
  agents = 800 estimated agent calls, below the 1000 limit. The hard contract ceiling stays 4096.
- Each item result should return the `worktree` reference from the work step (`sourceId, worktreeId,
  branch, path`) so a human/agent can inspect or merge after the run. Do not build automatic merge
  in the template.
- Reference: `parallel-files-worktree.json`.

## 4. Loop-until-check / no-progress (S2, S6)

- Bound every loop: `until` and/or `while` **and** `maxIterations` (≤1000). In conditions use
  `iteration` (0-based) and body step outputs (`steps.check.output.passed`).
- After a failed check command, script steps normally fail; set `onError: "error-edge"` and route
  the `error` handle into a `transform` that normalizes `{ passed: false, details }` so the loop
  continues to the next round instead of killing the run. Then `until: "steps.track.output.passed ||
  iteration + 1 >= inputs.maxRounds"`.
- Connect both `done` and `exhausted` to a branch that checks `steps.<loop>.output.passed` and makes
  pass/fail explicit in the report. `exhausted` means max iterations were hit.
- No-progress variant: have the checker/fixer return a `progressKey` or `progressed` boolean; stop
  early when `!steps.<id>.output.progressed` or when `iteration + 1 >= inputs.noProgressLimit`.
  If you need to compare sets across rounds (flaky tests), canonicalize the set (dedupe + sort +
  signature) in a `transform` and branch on the signature/emptiness; see `flaky-test-hunt.json`.
- Reference: `fix-until-check.json`, `flaky-test-hunt.json`.

## 5. FSM via loop + branch

A loop body is a graph with its own `start`/`end`. Model a state machine as `loop { until:
"steps.decide.output.state === 'done'", maxIterations: N }` whose body has a `branch` with one
`case:<state>` per state → the transition agent/script → `decide` transform/agent returning the
next state, with a `default` edge to a `fail`/terminal state. Keep every state's handler bounded and
make the exit condition check the final state. This avoids graph cycles outside loops while keeping
state transitions explicit and auditable.

## 6. Parallel branches

`parallel` branches are independent graphs with separate `start`/`end`; they cannot reference each
other's steps (`step_reference_not_preceding`). Join results arrive at `done` keyed by branch id:
`{ left: <end output>, right: ... }` (or `{ values, errors }` with `errorMode: "collect-errors"`).
Use it for genuinely independent probes; use `foreach` when the count is data-driven.

## 7. Pipeline with a script gate

`plan (agent) -> implement (agent) -> gate (script command, outputSchema { passed, details }) ->
branch case:pass -> report (agent) / default -> fail (code: "script_failed")`.
- Script `onError: "error-edge"` sends a non-zero exit straight to the failure node; `passed:false`
  output routes through the default branch. Both paths produce a typed failure or report.
- Put user-provided commands in inputs (templates `{{ inputs.gateCommand }}`), never hardcode
  commands or secrets in the spec.
- Reference: `pipeline-script-gate.json`.

## 8. Human gate (`human` node)

`start -> human (kind: "approval" | "form" | "question", title/prompt templates, assignee: {
initiator: true }, timeoutMs, onTimeout: "fail"|"cancel") -> branch cases on
steps.gate.output.decision (approval) -> ...`
- Approvals: output `{ decision: "approved"|"denied", note? }`; branch cases `=== 'approved'` and
  `=== 'denied'`; add a `default` edge to a `fail` node (unexpected decision) rather than a silent
  end. For `form`, declare `schema` (JSON Schema) and read `steps.<id>.output.values`; for
  `question`, declare `options` and read `answer`.
- Set `timeoutMs` for durable deadlines (`onTimeout` fail/cancel). The task survives restarts on
  `workflow_human_tasks`; answer from the Inbox/run UI (no workflow tool answers it).
- Do not use `ask_user` or run-scoped approvals in `agent` steps — they are removed/forbidden in
  workflow agents. Reference: `human-approval-gate.json`.

## 9. Subflow

`subflow { workflowId, versionId?, inputs }` calls an already-published workflow; the boundary is
validated by its `inputs`/`outputs` schemas. Pin `versionId` when reproducibility matters; omitted
resolves the active published version at start. Depth limit is 8; cancel cascades to child runs.
Subflows are not in the bundled templates (they need a real target workflow id) — add one only
after `workflow_list` confirms the published id.

## 10. Triggers and platform events

A workflow spec has no trigger fields. To run a published workflow on a schedule, webhook or event,
create an automation with `automation_create` (or `automation_update`) and `targetKind: "workflow"`:
`{ workflowId, workflowVersion?, args }` (args values may template `{{payload.path}}`, `{{title}}`,
`{{text}}`, `{{fields}}`, `{{runKey}}`). Platform events emitted by workflow runs:
`platform:workflows:run-started`, `platform:workflows:run-settled`,
`platform:workflows:human-requested`, `platform:workflows:human-responded` (read schemas with
`automation_events { name }`). Workflow triggers require a published version and are idempotent per
trigger fire (`trigger-fire:<instanceId>:<runKey>`). See the `automations` skill for kind-specific
config fields.

## Anti-patterns

- **Huge unbounded fan-out in a template.** `maxItems: 4096` with 2 agents/item estimates 8192
  agent calls and trips `limit_max_agent_calls` in preflight. Set realistic `maxItems` matching the
  input schema.
- **Prompt-driven control flow.** `branch` conditions only see data; an agent without
  `outputSchema` returns prose that cannot be referenced reliably. Always validate structured
  results.
- **Putting expressions in `{{ }}`.** `{{ inputs.n + 1 }}` is rejected (`template_expression_invalid`);
  compute in a `transform` or expression field.
- **Forward/sibling references.** Referencing a step that does not dominate the current node fails
  validation; join through the container output instead.
- **Cycles outside loops.** Graph edges must be acyclic; encode repetition with `loop`.
- **Swallowing errors with empty catch-all edges.** Every `error` edge target should either recover
  with typed data or fail with a clear `fail`/report; do not drop failed items silently.
- **Secrets or tokens in specs/templates/exports.** Use vault-backed credentials/connections and
  permission gates; exported documents are portable and must stay secret-free.
- **Relying on auto-retry for effects.** `agent`/`script`/`issueOp`/`notify` steps can end
  `indeterminate`; `workflow_step_retry`/`workflow_control retry` require an explicit idempotency key
  for those. Design effect steps to be idempotent (unique client keys, `issueOp` createMany,
  idempotent scripts).
- **Calling `workflow_*` inside an agent step.** The workflow step tool policy removes the
  `workflows` pack and delegation/interactive tools; agents cannot create/run/control workflows,
  cannot `ask_user`/`map`/`wait`/`agents_spawn`. Use an outer workflow node or a human node.
- **Editing a published version.** Published versions are immutable. Update the draft / publish a
  new version; during a run only amendments restricted to unstarted steps are allowed (through the
  run UI/API, not by mutating the spec).
- **Assuming exactly-once.** Completed steps are replayed; uncertain effects become indeterminate
  and are not auto-retried.
