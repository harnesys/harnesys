# Workflow patterns and anti-patterns

Bundled starter specs live in `apps/server/assets/workflows/*.json` (see `templates.md`); copy
their shapes instead of inventing new ones. Every example below must still pass `workflow_def` action `validate`.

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
- Loop output is `{ iterations, exhausted }`: the last body `end` output is
  `steps.<loop>.output.iterations.at(-1)`, not top-level fields. Connect `done` and `exhausted` to a
  `transform` that reads the last iteration (for example `{ passed, details, rounds }`) and branch
  on that transform's output; `steps.<loop>.output.exhausted === true` means max iterations were hit.
  Make pass/fail explicit in the report.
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
  commands or secrets in the spec. Pass credentials to scripts only via Vault references in
  `script.env` (`secret:NAME` / `${secret:NAME}`, plus non-secret `var:NAME` / `${var:NAME}`).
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
  workflow agents. Reference: `human-approval-gate.json`. Agent steps may delegate to subagents
  when the connected agent has the `agents` tools and wait for those children before completing.

## 9. Decision nodes (System One)

A `decision` node is a leaf step (handles `out`/`error`) that runs a System One decision model
with `state` (text or JSON, templates rendered) and 1..16 questions of type `boolean` (probability),
`choice` (winning key + probabilities), `score` (expected level index) or `box` (normalized box on
exactly one image). It needs no `agentId`, prompt, tools or permissions, returns calibrated
probabilities/confidence instead of prose, counts as one step (not an `agentCalls`) and is not an
effect node. Read `steps.<id>.output.answers.<qid>.choice|probability|score|box`,
`steps.<id>.output.confidence.<qid>` and `steps.<id>.output.legend.<qid>.<key>` in expressions.
Omit `model` to use the org default decision model (preflight warns `decision_model_default`).

- **Triage/classification gate before expensive agents.** Classify with `choice` + `boolean` +
  `score`, then `branch` on the choice **and** confidence so only confident, low-risk requests reach
  an `agent` step; the rest go to a cheap end/queue or human. Example:
  `when: "steps.triage.output.answers.route.choice === 'urgent' && steps.triage.output.confidence.route >= 0.7 && steps.triage.output.answers.needs_review.probability <= 0.5"`.
  Reference: `decision-triage-gate.json`.
- **Confidence-gated human escalation.** Route uncertain results to a durable `human` node
  (`question` or `approval`) instead of guessing:
  `when: "steps.judge.output.confidence.approve < inputs.minConfidence || (steps.judge.output.answers.approve.probability > 0.3 && steps.judge.output.answers.approve.probability < 0.7)"`
  then branch on `steps.review.output.answer` (question) or `.decision` (approval), with a
  `default` edge to a `fail`/handler. Reference: `confidence-human-escalation.json`.
- **Judge/refine loop.** Put a refining `agent`/`script` and a judge `decision` (boolean
  `passed`/score `quality`) in a `loop` body; stop with `until:
  "steps.judge.output.answers.passed.probability >= 0.8 || iteration + 1 >= inputs.maxRounds"` plus
  `maxIterations`; connect both `done` and `exhausted` to a `transform` that summarizes the last
  loop iteration and branch on that transform's output to report pass/fail honestly. Validate the
  judge still references the latest body step output.
- **Parallel arbitration / choose best.** After a `parallel` or `foreach` produces candidates, a
  `decision` arbitrates: use a `choice` with static option keys when candidate ids are known, or
  `score` criteria with a fixed rubric (e.g. correctness/readability) and pick the best in a
  `transform`; branch on `steps.arbiter.output.answers.winner.choice`. Keep `branch` cases few and
  always connect `default`.
- **Foreach filter/sort.** Inside a `foreach` body, add a `decision` filter (`boolean keep`,
  optional `score quality`) and have the body `end.output` emit
  `{ "keep": "{{ steps.filter.output.answers.keep.probability }}", "quality":
  "{{ steps.filter.output.answers.quality.score }}", "item": "{{ item }}" }`; then a `transform`
  filters by `keep` threshold and sorts by `quality`. Count fan-out cost: each item still costs
  one decision step (preflight marks cost unknown and requires confirmation).
- **When NOT to use `decision`.** If the step must generate text/reasoning, call tools, read
  files, run commands or perform effects, use `agent` (or `script`) — a decision returns only
  probabilities/choices/scores/boxes and has no tools or permissions. `decision` is a graph node:
  never try to call it from a `transform`, `branch` expression or `script` (the sandbox has no
  model/I/O; validation/model execution cannot happen there). For a judgment inside an agent step,
  use the `decision` pack `decide` tool (same four question types, static model, ≤16 questions,
  images as data URLs), not a workflow node.

## 10. Subflow

`subflow { workflowId, versionId?, inputs }` calls an already-published workflow; the boundary is
validated by its `inputs`/`outputs` schemas. Pin `versionId` when reproducibility matters; omitted
resolves the active published version at start. Depth limit is 8; cancel cascades to child runs.
Subflows are not in the bundled templates (they need a real target workflow id) — add one only
after `workflow_def` action `list` confirms the published id.

## 11. Typed REST/webhook and direct tool steps (no LLM)

- **Enrichment without an agent.** `http` calls CRM/Jira/Sheets/webhook endpoints deterministically:
  set `method`, `url` (templates allowed), `headers`/`query`/`body`, `outputSchema`, and pass auth
  only through Vault (`auth: "secret:API_TOKEN"` or `{ "ref": "secret:API_TOKEN", "scheme": "header",
  "header": "X-API-Key" }`). Never inline tokens/keys in headers, query, body or URL.
- Output is `{ status, ok, headers, body }`; add `outputSchema` for that envelope (usually
  `properties.body` with the API fields you read). Non-2xx fails `http_failed` (inspect
  `details.status` and capped `details.bodyPreview`); schema mismatch fails `http_invalid_output`
  (failure kind `invalid-output`); retry/timeout (`http_timeout`) and `onError: "error-edge"` work
  like other effect steps.
- **Fan-out over items with `foreach` + `http`.** Use one `http` step in the body instead of an
  agent per item: `items: inputs.rows`, body URL `.../items/{{ item.id }}`, result available as
  `steps.<foreach>.output` (`collect-errors` gives `{ values, errors }`). This costs ~0 tokens
  versus one agent call per item.
- **Call an MCP/pack tool without the model.** `tool { name: "github__list_issues", input:
  { repo: "{{ inputs.repo }}" }, outputSchema }` calls the registered tool directly with Vault refs
  supported in `input`. It runs with the initiating agent's effective tool scope (packs, mode,
  allowlist, permissions), so grant the tool to the initiator first and start from an agent thread;
  non-agent initiators get `permission_denied`, missing grants get `tool_not_found` with
  `details.available`. Read `steps.<id>.output`; failures are `tool_failed`/`tool_timeout`, output
  schema mismatch is `tool_invalid_output`. `workflow_*`, `ask_user`, `map` and `wait` are rejected
  (`tool_not_allowed`).
- **Secrets:** only Vault refs (`secret:NAME` / `${secret:NAME}`) in `http` and `tool.input` values;
  specs with literal secrets in secret-named keys fail validation (`secret_literal_forbidden`).

## 12. Triggers and platform events

A workflow spec has no trigger fields. To run a published workflow on a schedule, webhook or event,
create an automation with `automation_create` (or `automation_update`) and `targetKind: "workflow"`:
`{ workflowId, workflowVersion?, args }` (args values may template `{{payload.path}}`, `{{title}}`,
`{{text}}`, `{{fields}}`, `{{runKey}}`). Platform events emitted by workflow runs:
`platform:workflows:run-started`, `platform:workflows:run-settled`,
`platform:workflows:human-requested`, `platform:workflows:human-responded` (read schemas with
`automation_logs` with `action: "events"` and `name`). `wait` event nodes listen to the same org-wide bus: a wait on
`platform:workflows:run-settled` (or another platform event) without `filter` catches the first
matching event in the org, including child or unrelated runs; set `filter` for a specific
workflow/run (e.g. `{ "workflowId": "<uuid>" }`, `{ "parentRunId": "<uuid>" }`, or
`{ "runId": "<uuid>" }`). `filter` is a shallow exact match on top-level payload fields with static
values; `waitFor` does not support `{{ }}` templates. Workflow triggers require a published version
and are idempotent per trigger fire (`trigger-fire:<instanceId>:<runKey>`). See the `automations`
skill for kind-specific config fields.

## Anti-patterns

- **Huge unbounded fan-out in a template.** `maxItems: 4096` with 2 agents/item estimates 8192
  agent calls and trips `limit_max_agent_calls` in preflight. Set realistic `maxItems` matching the
  input schema.
- **Prompt-driven control flow.** `branch` conditions only see data; an agent without
  `outputSchema` returns prose that cannot be referenced reliably. Always validate structured
  results. Use a `decision` node for cheap calibrated classification/judgment gates instead of an
  agent call that only picks a label.
- **Decision for prose, tools or effects.** A `decision` node generates no text, calls no tools and
  has no permissions; use `agent` for generation, reasoning, tool use or file/command work. Do not
  call a decision from `transform`/`branch`/`script` (those cannot model-call); inside an agent use
  the decision pack `decide` tool.
- **Box question without exactly one image.** Any `box` question requires
  `images` to contain exactly one PNG/JPEG base64 data URL (or a template rendering to one); the
  schema rejects 0 or >1 images (`schema_invalid` on `images`).
- **Putting expressions in `{{ }}`.** `{{ inputs.n + 1 }}` is rejected (`template_expression_invalid`);
  compute in a `transform` or expression field.
- **Forward/sibling references.** Referencing a step that does not dominate the current node fails
  validation; join through the container output instead.
- **Cycles outside loops.** Graph edges must be acyclic; encode repetition with `loop`.
- **Swallowing errors with empty catch-all edges.** Every `error` edge target should either recover
  with typed data or fail with a clear `fail`/report; do not drop failed items silently.
- **Secrets or tokens in specs/templates/exports.** Use vault-backed credentials/connections
  (script env/http/tool Vault refs `secret:NAME`/`${secret:NAME}`, `var:NAME`/`${var:NAME}`) and
  permission gates; exported documents are portable and must stay secret-free. Never inline secret
  literals — specs with literal secrets fail validation.
- **Relying on auto-retry for effects.** `agent`/`script`/`http`/`tool`/`issueOp`/`notify` steps can
  end `indeterminate`; `workflow_run_admin` action `"step_retry"` or action `"retry"` require an
  explicit idempotency key for those. Design effect steps to be
  idempotent (unique client keys, `issueOp` createMany, idempotent scripts/webhooks).
- **Calling `workflow_*` inside an agent step.** The workflow step tool policy removes the
  `workflows` pack and interactive tools; agents cannot create/run/control workflows or call
  `ask_user`/`map`/`wait`. Delegation tools stay available when the agent has them; narrow them via
  the node `tools` field. The step waits for spawned subagents and exit-reporting background jobs
  before completing.
- **Editing a published version.** Published versions are immutable. Update the draft / publish a
  new version; during a run only amendments restricted to unstarted steps are allowed (through the
  run UI/API, not by mutating the spec).
- **Assuming exactly-once.** Completed steps are replayed; uncertain effects become indeterminate
  and are not auto-retried.
