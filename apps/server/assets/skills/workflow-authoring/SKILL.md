---
name: workflow-authoring
description: Author, validate, publish and operate Harnesys Workflows with the workflow_* tools - WorkflowSpec JSON (nodes, edges, handles, expressions, templates, JSON Schemas), System One decision nodes (triage/confidence-gated judgment), fan-out/loop/parallel/subflow/human-gate patterns, bundled templates, validation errors and run control.
when_to_use: "Whenever the task asks to create, edit, validate, publish, run, pause/resume/stop/retry or debug a multi-step workflow, to add a decision/triage/judge node, or to choose between a workflow, an issue board and agents. Load before calling workflow_def (actions create/update/validate) or workflow_run, or interpreting workflow validation/run errors."
---

# Workflow Authoring

Workflows are durable, versioned multi-step orchestrations: agent steps, System One decision
nodes, shell scripts, typed HTTP/webhook and direct tool-call steps, sandboxed JavaScript
transforms, branches, parallel/foreach/loop containers, subflows, durable human gates,
issue/notify effects. A workflow is defined by a `WorkflowSpec` JSON
document (`schemaVersion: 1`) and run through immutable published versions.

Use the `workflow_*` tools for authoring and operation. Use `automation_*` to attach a schedule,
webhook or event trigger to a workflow (target `workflow`); triggers are not part of the spec.

## How to use this skill

Load a reference file with `load_skill` `{ "name": "workflow-authoring", "file": "references/<name>.md" }`
only when the task needs it:

| File | Contents | Load when |
|---|---|---|
| `references/spec-reference.md` | Exact WorkflowSpec contract: meta/inputs/outputs/phases/budget, every node type and its fields, handles, expressions, templates, JSON Schema rules, limits, retries and errors | Writing or editing any spec, or checking a field name |
| `references/skeletons.md` | Copy-paste complete valid specs for common patterns (minimal, agent, branch, foreach, loop, human gate, script+Vault, decision gate, parallel) | Start any new or edited workflow from the closest valid skeleton |
| `references/tools.md` | Every `workflow_*` tool: inputs, outputs, lifecycle order, error codes and next actions | Choosing which tool to call or fixing a tool error |
| `references/patterns.md` | Recipes: fan-out + outputSchema, fan-out/in (S1/S4), parallel worktree-per-item (S3), loop-until (S2/S6), FSM via loop+branch, parallel, subflow, human gate, decision triage/human escalation/judge loop/filter patterns, typed HTTP/tool steps, wait, issueOp/notify, triggers, anti-patterns | Designing a workflow, not just translating a spec |
| `references/templates.md` | The 11 bundled starter templates, their inputs/outputs/placeholder agent ids and how to instantiate/override them | A starter template fits, or the user asks what templates exist |
| `references/troubleshooting.md` | Validation issue codes and fixes, runtime error/stop codes, control-state errors, effect/indeterminate semantics | `workflow_def` action `validate` or a tool returned issues/errors |

## Quick start

1. **Choose the surface.** Use a workflow when work fans out, loops until a check passes, waits on
   people/timers, returns typed data, or must be versioned/reusable. Use an issue board when cards
   and columns are the source of truth; use a single agent/delegation for one bounded request.
   Inside a workflow, use a `decision` node for cheap calibrated classification/judgment gates,
   an `llm` node for one-shot generation/translation/formatting with optional tools and structured
   output, and an `agent` step when you need a full agent run with instructions, skills (use node
   `modeId` to bind a mode whose skills are force-loaded) or effects.
2. **Inspect first.** `workflow_def` action `list` (existing definitions), `workflow_def` action `get` with `{ workflowId }`
   (activeVersion/draft/inputSchema; large specs auto-project — use `summary:true` for the node
   overview or `nodeIds:[...]` to read selected nodes; edit with `workflow_def` action `update` `specPatch`),
   `workflow_template` action `list` (summaries; `detail:true` for specs), `agents_list` (exact agent ids
   for `agent` nodes). Never invent ids or input names.
3. **Author the spec.** Follow `references/spec-reference.md`. Give every
   agent/script/transform/http/tool step an `outputSchema` when its result drives control flow or
   later steps. For REST/webhooks and MCP tool calls use typed `http`/`tool` steps (no LLM cost);
   pass secrets only as Vault references. Include a `branch default` edge
   and explicit `error` edges where failures should route to a handler.
4. **Validate before saving.** `workflow_def` action `validate` with `{ spec }` returns `{ valid, issues }`; each issue
   has `path`, `code`, `message`, `severity`, optional `nodeId` and `action`. Fix **every** error and
   warnings such as `branch_no_default` and missing container outcome handles, then validate again.
5. **Create/update, then publish.** `workflow_def` action `create` (new definition, starts as draft) or
   `workflow_def` action `update` (existing definition, edits the draft; use `specPatch` RFC 6902 ops for
   large specs), then `workflow_def` action `publish` to create the immutable active version. A workflow without a published version cannot run
   (`version_not_published`).
6. **Run and observe.** `workflow_run` returns immediately with `{ run }`; it is asynchronous.
   `workflow_run_admin { action: "status", runId }` is a one-shot diagnostic snapshot (status, steps,
   attempts, humanTasks, artifacts, usage, error), **not a wait API**: do not poll it in a loop —
   repeated calls for an unchanged active run return `poll_loop_denied`. The same applies to
   `workflow_run_admin { action: "events", runId, fromSeq? }` (same runId/fromSeq unchanged returns
   `poll_loop_denied`). A run started from a thread posts a settle report back into that thread and
   wakes the calling agent when it finishes; do other work or end your turn, and inspect only when
   you need progress or to diagnose a failure. Action `"events"` reads the durable journal, actions
   `"pause"`/`"resume"`/`"stop"`/`"cancel"`/`"soft-stop"`/`"retry"` steer the run, and
   action `"step_retry"` with `runId` + `stepPathKey` retries one step. Human gates appear in
   `workflow_run_admin` action `"status"` `humanTasks` and are answered from the Inbox/run UI — no
   workflow tool answers them.
7. **Reuse/transfer.** `workflow_def` action `export` with `{ workflowId }` returns a portable document; pass it as
   `document` to `workflow_def` action `import` with optional `agentMapping` (old agentId → new agentId) and
   `overwrite`; a new `name` without `slug` derives the slug and rewrites `spec.meta.name` (and
   recomputes `contentHash`) of imported versions, and the response includes `idMapping` (old → new
   definition/version ids). `workflow_def` action `archive`
   archives/restores a definition; running runs are not stopped and are reported in the response as
   `activeRunIds`.

## Minimal valid spec

```json
{
  "schemaVersion": 1,
  "meta": { "name": "Audit target files", "tags": ["audit"] },
  "inputs": {
    "type": "object",
    "properties": { "target": { "type": "string" } },
    "required": ["target"],
    "additionalProperties": false
  },
  "outputs": {
    "type": "object",
    "properties": {
      "ok": { "type": "boolean" },
      "summary": { "type": "string" }
    },
    "required": ["ok", "summary"],
    "additionalProperties": false
  },
  "phases": [{ "id": "audit", "title": "Audit" }],
  "graph": {
    "nodes": [
      { "id": "start", "type": "start" },
      {
        "id": "audit",
        "type": "agent",
        "phase": "audit",
        "agentId": "11111111-1111-4111-8111-111111111111",
        "prompt": "Audit {{ inputs.target }}. Return ONLY JSON {\"ok\":true|false,\"summary\":\"...\"}.",
        "outputSchema": {
          "type": "object",
          "properties": { "ok": { "type": "boolean" }, "summary": { "type": "string" } },
          "required": ["ok", "summary"],
          "additionalProperties": false
        }
      },
      { "id": "done", "type": "end", "output": {
          "ok": "{{ steps.audit.output.ok }}",
          "summary": "{{ steps.audit.output.summary }}"
      } }
    ],
    "edges": [
      { "id": "e1", "from": "start", "fromHandle": "out", "to": "audit" },
      { "id": "e2", "from": "audit", "fromHandle": "out", "to": "done" }
    ]
  }
}
```

(The agent id above is a placeholder; use a real id from `agents_list` or a template override.)

## Small-model checklist (follow literally)

1. Prefer a bundled template (`workflow_template` actions `list` + `instantiate`) or the
   closest skeleton from `references/skeletons.md`; do not write a large spec from scratch.
2. Keep the graph small and add nodes gradually. After every change call `workflow_def` action `validate` and fix
   **all** issues with severity `error` plus warnings such as `branch_no_default` and missing
   container outcome handles.
3. Pass tool arguments as top-level fields: `workflow_def` action `validate` with `{ "spec": { ... } }` — never wrap in
   `{"input": ...}` or `{"arguments": ...}`. If the tool input schema rejects the call, read the
   required fields and rewrite the call; never repeat the same call. Identical repeated errors stop
   the run (`loop_exceeded`).
4. Before validating, check the invariants: exactly one `start`, at least one `end`, every node is
   reachable and has an outgoing edge (unless terminal), ids are lowercase slugs, each edge is
   `{ "id", "from", "fromHandle", "to" }`, every branch has a `default` edge, `foreach` has
   `done`/`empty`/`error`, `loop` has `done`/`exhausted`/`error`, `parallel` has `done`/`error`
   (required by convention: validation warns when missing, specs remain valid, but runtime falls
   back — missing route ends the graph early, foreach item failure without `error` fails the run,
   empty foreach without `empty` falls through), and regular nodes use `out`/`error` where needed.
5. Reference only dominating steps: `{{ steps.<id>.output.<field> }}` with no expressions inside
   `{{ }}`; use underscore node ids (`agent_step`) for nodes referenced in templates — hyphens can
   break `{{ steps.<id>... }}` parsing. Put conditions/arithmetic in `when`/`until`/`while`/`items`/`transform`.
6. Any `agent`/`script`/`transform`/`http`/`tool` whose output is read later needs a strict
   `outputSchema`
   (`type: "object"`, `properties`, `required`, `additionalProperties: false`) and the agent prompt
   must say "Return ONLY JSON".
7. Use `transform` for deterministic logic (no I/O), `decision` for classification/scoring (not an
   agent: no `agentId`/tools), `llm` for a direct chat-model call (prompt + model + optional
   tools/outputSchema, no agent/thread), and `human` for human input (never `ask_user` inside an
   agent).
   Effects (`agent`/`script`/`http`/`tool`/`issueOp`/`notify`) are not auto-retried when outcome is
   indeterminate.
8. After `workflow_def` action `publish`, call `workflow_run`. On `confirmation_required`, show the user the plan
   and wait for explicit confirmation; pass `confirm: true` only after the user confirms.
9. If validation still fails after 2–3 attempts, simplify the graph (remove containers/branches) to
   the minimal working version and grow it back one node at a time.

## Decision nodes (System One) in brief

A `decision` node answers calibrated questions about one shared `state` (text or JSON object, with
`{{ ... }}` templates) instead of generating text. It is **not** an agent: no `agentId`, prompt,
tools or permissions; handles `out`/`error`; not an effect node. Full contract, output shape and
examples are in `references/spec-reference.md` (`### decision`); recipes in `references/patterns.md`.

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
    "risk": {
      "type": "score",
      "instructions": "Rate the risk of mishandling.",
      "criteria": ["low", "medium", "high"]
    },
    "escalate": {
      "type": "boolean",
      "instructions": "Should a human review this?",
      "criteria": { "true": "Ambiguous or risky", "false": "Clear and low risk" }
    }
  }
}
```

- Question ids: `^[A-Za-z][A-Za-z0-9_-]{0,63}$`, 1..16 per node. Types: `boolean` (with optional
  `criteria.true`/`criteria.false`), `choice` (non-empty `criteria` map optionKey → description,
  1..50 keys), `score` (`criteria` ordered level array, 1..50), `box` (needs exactly one `images`
  entry: base64 PNG/JPEG data URL or `{{ ... }}` template rendering to one). `images` max 16.
- `model?` is `{ "provider": "...", "model": "..." }`; omit it for the org decision model (preflight
  warns `decision_model_default`, cost is `cost_estimate_unknown` — expected for decisions; post-hoc
  cost comes from provider-reported cost or org model pricing fallback — and decision runs need
  confirmation). `workflow_def` action `validate` does not check provider/model/driver (schema/questions/images
  only); preflight at `workflow_run` reports `decision_box_unsupported`,
  `decision_model_unavailable` or `decision_model_not_decision` as `validation_error`. Workflow
  tools do not list decision models — inspect the Providers page/provider API.
- Branch/loop expressions read `steps.<id>.output.answers.<qid>.choice|probability|score|box`,
  `steps.<id>.output.confidence.<qid>` and `steps.<id>.output.legend.<qid>.<key>`; e.g.
  `steps.triage.output.answers.route.choice === 'urgent' && steps.triage.output.confidence.route >= 0.7`
  or `steps.judge.output.answers.approve.probability > 0.6`. Route low confidence to a `human` node
  when guessing is unacceptable.
- Use it for triage gates before expensive agents, confidence-gated human escalation, judge/refine
  loops, parallel arbitration, and foreach filter/sort. **Do not** use it when the step must write
  text, reason with tools or perform effects — use `agent`. A `transform`/`branch`/`script` cannot
  invoke a decision (it is a graph node; the sandbox has no model/I/O); inside an agent step use the
  decision pack `decide` tool instead. Errors: `decision_failed`, `decision_timeout`.

## Ground rules

- **No invented fields, types or handles.** The contract is `packages/contracts/src/workflows-*.ts`;
  `references/spec-reference.md` mirrors it. Unknown fields are rejected (`unknown_field` with a
  did-you-mean suggestion). Node ids and case ids are lowercase slugs (`a-z`, `0-9`, `_`, `-`).
- **One start, at least one end per graph/body; no cycles** except loop bodies. Repeated execution
  is only a `loop` node with `until` or `while` and `maxIterations`.
- **Reference only preceding steps.** `steps.<nodeId>.output` is valid only from nodes that run
  before (dominate) the current node or are outer steps. Templates use data references only
  (`{{ inputs.x }}`, `{{ steps.id.output.y }}`, `{{ item }}`, `{{ index }}`, `{{ items }}`,
  `{{ iteration }}`); put conditions/arithmetic in expression fields (`when`, `until`, `while`,
  `items`, `concurrency`, `itemKey`) or a `transform` step.
- **Structured results are validated.** A step's `outputSchema` validates its returned JSON; invalid
  agent output is repaired up to 5 attempts and then fails with `agent_invalid_output` /
  `schema_repair_exhausted`. Always give structured outputs a strict schema and ask the model for
  JSON only.
- **Decision nodes are not agents.** `decision` has no tools/permissions/prompt/agentId and returns
  probabilities/choices/scores/boxes (`decision_failed`/`decision_timeout`); use `agent` for
  generated text, reasoning, tools or effects. `decision` is a node, never callable from
  `transform`/`branch`/`script`; inside an agent step use the decision pack `decide` tool.
- **Effects are honest.** Completed steps never rerun and cannot be retried;
  `workflow_run_admin { action: "step_retry", restart:true }` only restarts a live/active attempt
  (running/waiting/queued step of a non-terminal run). After an uncertain failure an effect step
  (`agent`, `script`, `issueOp`, `notify`) becomes `indeterminate` and is not auto-retried; retry
  explicitly with `workflow_run_admin` action `"step_retry"` (or action `"retry"`) and an explicit
  `idempotencyKey`.
- **Human input is a `human` node**, durable on `workflow_human_tasks` — never `ask_user` or
  run-scoped approvals inside an agent step. Agents inside workflow steps cannot call `ask_user`,
  `map`, `wait` or any `workflow_*` tool (`WORKFLOW_STEP_TOOL_POLICY`). Delegation tools stay
  available when the connected agent has them (narrow with the node `tools` field), and an agent
  step waits for its spawned children and exit-reporting background jobs before completing.
- **Secrets never go in a spec.** Prompt/script/http/tool text and exported documents are portable; use
  vault-backed credentials/connection names and existing permissions. `script.env`, `http` and
  `tool.input` may reference
  the org Vault with whole-value `secret:NAME` / `var:NAME` or inline `${secret:NAME}` / `${var:NAME}`
  (resolved at runtime after `{{ }}` templates; missing keys fail preflight/step with
  `vault_secret_missing`; `secret:` values are redacted in output/errors/events, `var:` values are
  ordinary data). Never put secret literals in specs. Declare agent/script
  permissions as narrowly as possible; a workflow cannot widen the initiator's rights.
- **Respect limits:** up to 4096 items per foreach/parallel, 1000 agent calls per run, agent
  concurrency 1..256 (default 16, foreach default 2), loop iterations ≤ 1000, 1000 nodes per graph /
  4096 total, nesting 16, subflow depth 8, schema repair attempts 5, stall restarts 5.
- **Run confirmation.** A run may require confirmation: preflight sets `confirmationRequired` when it
  has agent/script/decision steps or estimated steps > 50 (default `confirmationStepThreshold`,
  e.g. dynamic foreach fan-out with high `maxItems`). `workflow_run`
  without `confirm: true` then fails with `confirmation_required` and `details` containing
  `confirmationRequired: true`, `steps`, `agentCalls`, `scripts` and `warnings` (no run is created).
  Show that plan to the user, ask for explicit confirmation, then retry `workflow_run` with
  `confirm: true` and the same `idempotencyKey`. Never pass `confirm: true` on your own; never
  loop-retry `policy_denied` (permissions or org settings such as disabled workflows — `confirm`
  does not override it). Deterministic, zero-cost effect steps (`http`, `tool`, `issueOp`, `notify`)
  do not by themselves trigger confirmation; add a `human` gate before side-effecting HTTP/webhook or
  tool steps when approval is required. Tool steps run with the initiating agent's effective tool
  scope (agent initiators only; non-agent initiators fail `permission_denied`), so they never widen
  the initiator's rights.
- **Bundled templates use placeholder agent ids** (`11111111-1111-4111-8111-111111111101` …
  `...108`). Instantiate with `specOverride` that maps them to real agents from `agents_list`.

## Failure playbook (short)

| Symptom | Fix |
|---|---|
| `workflow_validation_failed` / `valid:false` | Read each issue's `path`, `nodeId` and `action`; fix the spec and run `workflow_def` action `validate` again. Full code table: `references/troubleshooting.md`. |
| `branch_no_default` warning | Add an edge from handle `default` of the branch node. |
| Missing container outcome handle warning | Spec stays valid, but runtime falls back (missing route ends early; foreach item failure without `error` fails run; empty foreach without `empty` falls through). Add the expected `done`/`empty`/`exhausted`/`error` edge. |
| `step_reference_not_preceding` | Reference only steps that run before on every path; move computation after the container or pass data via container output. |
| `version_not_published` on run | Call `workflow_def` action `publish` first (or pass a published `versionId`). |
| `workflow_invalid_state` on pause/resume/stop/cancel/soft-stop/retry | Read `workflow_run_admin` action `"status"` first; only non-terminal runs can pause/resume (`pause` freezes a waiting run and preserves `waitingReason`, `resume` continues it), and a retry needs failed/indeterminate/cancelled work. |
| `workflow_step_not_retryable` | Completed steps cannot be retried; `restart:true` only restarts a live/active attempt of a non-terminal run. Retry only failed/indeterminate/cancelled steps (indeterminate needs an explicit `idempotencyKey`). |
| `workflow_idempotency_required` | Pass `idempotencyKey` when retrying an indeterminate/effectful step or run. |
| `confirmation_required` | Show `details` (`steps`, `agentCalls`, `scripts`, `warnings`) to the user, get explicit confirmation, then retry `workflow_run` with `confirm: true`. |
| `policy_denied` | Report the permission/policy denial (e.g. workflows disabled); `confirm: true` does not override it; do not loop-retry. |
| `agent_invalid_output` / `schema_repair_exhausted` | Tighten the node `outputSchema` / prompt ("Return ONLY JSON…"), then `workflow_run_admin` action `"step_retry"` with the same output contract. |
| `decision_failed` / `decision_timeout` | Decision model declined, errored or exceeded `timeoutMs`; check question criteria/state, add retry/error-edge, or route low confidence to a `human` step. |
| `schema_invalid` on decision `images` | A `box` question requires exactly one image data URL (PNG/JPEG) or template in `images`; fix the node and re-run `workflow_def` action `validate`. |
| `limit_max_agent_calls` / `limit_max_items` | Reduce fan-out `maxItems`, loop `maxIterations`, or batch the input; limits are named in the error. |
| `must have required property 'spec'` / `received keys: input` | Pass `spec` as a top-level field: `workflow_def` action `validate` with `{ "spec": { ... } }`; do not wrap arguments in `{"input": ...}` or `{"arguments": ...}`. |
| `loop_exceeded` | Do not repeat the same call or identical error; change the call shape or stop and report the blocker. |
| `vault_secret_missing` | Add the missing key to the org Vault, or fix the `secret:NAME`/`${secret:NAME}`/`var:NAME`/`${var:NAME}` reference in `script.env`, `http/auth/headers/query/body` or `tool.input`. |
