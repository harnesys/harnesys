---
title: "Workflows"
order: 4
description: "Durable versioned orchestrations: workflow concepts, triggers, run lifecycle, permissions, and monitoring. The editor UI is covered in Workspace."
---

# Workflows

## Concepts

A workflow is a durable, versioned orchestration stored per organization. A **definition** has an id, lowercase slug (`a-z0-9-`, max 64), name, description, tags, status (`draft`, `active`, `archived`), an active published version, a draft, immutable version history, and an archived timestamp. Runs always execute an immutable **published version**; editing a definition changes its draft, and publishing promotes the draft to a new active version. A definition without a published version cannot run (`version_not_published`). The graph editor, version diff/settings UI, import/export dialogs, storage tables, and agent authoring tools are described in [Workflow editor](/workspace/workflows/).

A definition's `WorkflowSpec` (`schemaVersion: 1`) contains `meta` (name, description, tags, icon, color), JSON Schema `inputs` and `outputs`, optional `phases` (up to 50), an optional `budget`, and a `graph` of nodes and edges. Node ids are lowercase slugs (`a-z0-9_-`, 1–49). There is exactly one `start`, at least one `end`, no cycles except inside `loop` nodes, and every node is reachable. Node types are grouped into:

- **Flow** — `start`, `end` (an end node may define an output object).
- **Steps** — `agent` (runs a configured agent with a prompt and optional requested `skills`, mode, model, effort, tools, workspace, output schema, permissions, stall timeout; `skills` are sent with the prompt as a requested-skills block, `modeId` binds an agent-local mode or organization preset, omitted uses the agent default, `default` disables mode overrides), `llm` (direct chat-model call with optional tools and structured output, no agent/thread), `decision` (calibrated `choice`/`score`/`boolean`/`box` questions over shared state; not an agent), `script` (shell command in the workspace with timeout, optional typed stdin/output schema, and optional verdict), `transform` (sandboxed deterministic JavaScript with memory/time/byte limits), `http` (typed HTTP request), `tool` (direct tool call), and `human` (durable approval/form/question task).
- **Control** — `branch` (up to 32 cases plus `default`), `parallel` (up to 64 branches), `foreach` (up to 4,096 items, `done`/`empty`/`error`), `loop` (bounded `until`/`while`, max 1,000 iterations, `done`/`exhausted`/`error`), and `subflow` (calls another workflow; max depth 8).
- **Output** — `wait` (timer or event, max 7 days), `issueOp` (`create`, `createMany`, `get`, `update`, `move`, `comment`, `attach`, `assign`, `wait`, `notify`), `notify` (personal notifications to actor, org role, issue assignee/author, or initiator), and `note`.
- **Failure** — `fail` (typed error code or custom slug, message, details).

Handles follow the contract: `start` has `out`; `branch` has `case:<id>` per case plus `default`; `foreach` and `loop` have `done`, `empty`/`exhausted`, and `error`; `parallel` has `done` and `error`; other nodes use `out` and `error`. Templates use data references only (`{{ inputs.x }}`, `{{ steps.id.output.y }}`, `{{ item }}`, `{{ index }}`, `{{ items }}`, `{{ iteration }}`); conditions and arithmetic go in expression fields (`when`, `until`, `while`, `items`, `concurrency`, `itemKey`) or a `transform`. Steps reference only preceding (dominating) steps, and structured outputs are validated against each node's JSON Schema. An agent step with invalid structured output continues the same hidden thread with a corrective prompt up to 5 repair runs (keeping tool side effects and summing usage), then fails with `schema_repair_exhausted` (failure kind `invalid-output` for `retryOn`/error edges). Inputs/outputs use JSON Schema draft 2020-12.

Bundled templates under `apps/server/assets/workflows` (ids `bundled:audit-and-verify`, `fix-until-check`, `parallel-files-worktree`, `review-changes`, `research-cross-check`, `flaky-test-hunt`, `deep-research`, `human-approval-gate`, `pipeline-script-gate`, `decision-triage-gate`, `confidence-human-escalation`) and org templates instantiate into drafts. Templates use placeholder agent ids that must be mapped to real agents (except templates with no placeholder agents). Template actions are explained in the workspace page.

## Triggers

Triggers are not part of the spec. Runs record an origin (`ui`, `thread`, `issue`, `board_rule`, `schedule`, `webhook`, `event`, `api`, `subflow`) and an origin reference:

- **Manual UI** — the **Run** action on a workflow page opens the run dialog (active or pinned published version, argument form from `inputSchema`, preflight preview, confirmation when required). Origin `ui`.
- **Automation targets** — create an automation with `targetKind: "workflow"` (WebUI target **Run a workflow**), choose a published workflow, leave **Version** on **Active published version** or pin a specific published version id, and pass JSON **Arguments**. Argument string values support `{{payload.path}}`, `{{title}}`, `{{text}}`, `{{fields}}`, `{{runKey}}`, `{{label}}`, `{{addonId}}`, `{{triggerId}}`, `{{instanceId}}`; a whole-string template resolves to the native value, embedded templates interpolate strings. Workflow targets do not support trigger scripts. Schedules ([Schedules](/automation/schedules/)) start runs with origin `schedule`; webhooks ([Webhook triggers](/automation/webhooks/)) with origin `webhook`; other triggers with origin `event`. Each fire uses idempotency key `trigger-fire:<instanceId>:<runKey>` and records `originRef` (`triggerKind`, `fireId`, and `scheduleId` or `webhookId`). The automation fire journal records the workflow run id.
- **Board rules and cards** — a board rule action `run_workflow` starts a published workflow with inputs `{ issue, args }` (origin `board_rule`), with `phase: "gate"` (default, blocks the next card dispatch until `workflow_settled`) or `phase: "effect"` (detached), optional pinned published version number, verdict contract, and comment mode; the issue drawer's **Run workflow** form starts an ad-hoc run with origin `issue` and passes the card snapshot as `inputs.issue`. See [Board flow](/work/flow/).
- **Threads and API** — the `workflow_run` tool starts a run from the calling thread (origin `thread`, initiator is the calling agent), and `POST /api/orgs/:orgId/workflow-runs` or `POST /api/orgs/:orgId/issues/:issueId/workflow-runs` starts runs over REST. Subflow nodes start child runs with origin `subflow`.
- **Reactivity** — platform events `platform:workflows:run-started`, `platform:workflows:run-settled`, `platform:workflows:human-requested`, and `platform:workflows:human-responded` are in the subscription catalog; activity feeds also record `workflow.run_settled`, `workflow.human_requested`, and `workflow.human_responded`.

## Running workflows

Starting a run resolves a published version (`versionId` optional; active when omitted), compiles and validates the spec, validates `inputs` against `inputSchema`, then runs preflight over the graph and expanded subflows. Preflight estimates steps, agent calls, agents, scripts, cost, and limits, and adds warnings/errors (for example `vault_secret_missing`, `decision_box_unsupported`, `decision_model_unavailable`, `decision_model_not_decision`, dynamic fan-out, large fan-out). A run is refused if preflight has error-severity warnings (`validation_error`), if confirmation is required and `confirm` is not true (`confirmation_required`), if the organization has workflows disabled (`policy_denied`), or for invalid idempotency reuse (`idempotency_conflict`). Confirmation is required when preflight finds any agent calls, decision nodes, llm nodes, scripts, or estimated steps above 50. The run dialog shows **I confirm this run with the selected version, agents and scripts.** when confirmation applies.

Idempotency keys are unique per organization: replaying the same key for the same workflow (and same explicit version, if given) returns the existing run; reusing it for another workflow or version fails.

Run statuses are `queued`, `running`, `waiting`, `waiting_capacity`, `paused`, `completed`, `failed`, `cancelled`, and `timeout`. Terminal outcomes are `completed`, `failed`, `cancelled`, and `timeout` (`workflowOutcomeOfRunStatus` maps them; waiting states are not outcomes and never produce board `workflow_settled` events).

```mermaid
stateDiagram-v2
  [*] --> queued: run created
  queued --> running: runtime claims run
  queued --> paused: pause
  queued --> cancelled: stop or cancel
  running --> waiting: wait, human, subflow, issue or budget ask
  running --> waiting_capacity: agent step waits for capacity
  running --> paused: pause
  running --> completed: outputs valid
  running --> failed: step or output error
  running --> timeout: deadline or timeout
  running --> cancelled: stop, cancel or parent cancelled
  waiting --> running: wait resolves
  waiting --> paused: pause
  waiting --> cancelled: stop or cancel
  waiting_capacity --> running: capacity slot free
  waiting_capacity --> paused: pause
  waiting_capacity --> cancelled: stop or cancel
  paused --> queued: resume
  paused --> cancelled: stop or cancel
  completed --> [*]
  failed --> [*]
  cancelled --> [*]
  timeout --> [*]
```

Steps have their own statuses (`queued`, `running`, `waiting`, `waiting_capacity`, `ok`, `failed`, `skipped`, `cancelled`, `indeterminate`) and attempt statuses (`running`, `ok`, `failed`, `cancelled`, `timeout`, `stalled`, `indeterminate`).

Controls are available over REST (`POST :runId/control`), the run page, and `workflow_run_admin`:

| Action | Behavior |
| --- | --- |
| `pause` | Stops scheduling new steps; active steps reach a safe point. A paused waiting run is frozen and keeps `waitingReason`. |
| `resume` | Continues a paused run and restores a preserved wait. |
| `stop` / `cancel` | Cancels steps, scripts, agent runs, pending waits, human tasks, and subflows; `stop` records `user-stop`, `cancel` records `user-cancel`. Terminal and not resumable. |
| `soft-stop` | Stops after current steps (`user-stop`). |
| `retry` | New attempt for failed, indeterminate, or cancelled work; optional `stepPathKey`, replacement `input`, and `idempotencyKey`. |
| `step_retry` | Retries one failed/indeterminate/cancelled step; `restart: true` restarts a live attempt of a non-terminal run (completed steps never rerun). Indeterminate/effect retries require an explicit `idempotencyKey`. |

Effects are honest: a completed step never reruns; an effectful step whose outcome is uncertain becomes `indeterminate` and is not auto-retried. Node retries support `maxAttempts` (1–20), backoff, multiplier, max backoff, and `retryOn` (`failed`, `timeout`, `stalled`, `invalid-output`). `onError` is `fail` or `error-edge`; containers support `errorMode` `fail-fast`, `collect-null`, or `collect-errors`. Budget caps `maxAgentCalls`, `maxSteps`, `maxTokens`, `maxCostUsd`, and `deadlineMs`; `onExhaustion` is `ask` (pause plus approval task), `error` (settle failed or timeout for the deadline), or `close` (settle cancelled with `budget-exhausted` or `deadline`). Limits: 4,096 items per foreach (64 branches per parallel), 1,000 agent calls per run, agent concurrency 1–256 (default 16, organization setting `workflowAgentConcurrency`; foreach defaults to the smaller of that setting and its item count), 1,000 loop iterations, 1,000 nodes per graph (4,096 total), nesting 16, subflow depth 8, 5 schema repair attempts, 5 stall restarts, 50 tool rounds per `llm` node, wait max 7 days, timeout/deadline max 30 days, sandbox defaults 5 s / 64 MB / 1 MiB.

`human` nodes create durable tasks (`approval`, `form`, `question`) with optional schema/options, assignee selectors (actor ids, org roles, issue assignee/author, initiator), attachments, and `onTimeout` `fail` or `cancel`; they are answered on the run page's **Waiting for your input** section or through `/api/orgs/:orgId/workflow-human-tasks/:taskId/respond` (see [Inbox](/desk/inbox/)). Subflow nodes call another workflow by id with optional pinned version id and inputs. Artifacts above the organization threshold are replaced in status payloads by `{$artifact: <id>}` references and downloadable through the artifact endpoint. Live runs can be amended: an amendment records an immutable patch derived from the run's version for steps that have not started; **Save as version** writes it to the definition as a draft.

## Permissions

Workflow definition and run REST endpoints sit behind org access plus `desk.read` for reads and `desk.write` for mutations (create/update/import/publish/templates/archive/delete, start run, control, retry, amendment save). The organization setting `workflowsEnabled` is an org-level kill switch: when false, every run launch fails with `policy_denied` (HTTP 403), and `confirm: true` cannot override it. `workflow_def` and `workflow_run`/`workflow_run_admin`/`workflow_template` tools are provided by the `workflows` pack and follow the agent mode's packs and tool permissions.

At runtime, the run cannot widen the initiator's rights. Agent steps use the configured agent's effective scope (including the node's `modeId` mode instructions, tool/permission narrowings and force-loaded skills when set) narrowed by the node's `tools` list and `permissions` override: `allow` entries can grant permissions upfront, while `deny` policies cannot be overridden; file access outside the node workspace cannot be granted by `node.permissions.allow` and must be handled by workspace choice, agent file access, or an error edge. Tool steps (`tool` nodes) run with the initiating agent's effective tool scope; non-agent initiators fail with `permission_denied`. Agents inside workflow steps cannot call `ask_user`, `map`, `wait`, or any `workflow_*` tool (`WORKFLOW_FORBIDDEN_TOOL_NAMES`); human input is a `human` node. Delegation tools remain available when the connected agent has them and can be narrowed by `node.tools`. Decision and LLM nodes use organization/default or explicit models and are subject to provider availability.

Secrets never belong in a spec. `script.env`, `http` auth/headers/query/body, and `tool.input` can reference the organization Vault with whole-value `secret:NAME` / `var:NAME` or inline `${secret:NAME}` / `${var:NAME}`; missing keys fail preflight or the step with `vault_secret_missing`, `secret:` values are redacted, and `var:` values remain ordinary data. Trigger-started runs take the trigger instance's creator as the acting user where available; board and issue runs pass the issue/rule origin; `workflowsEnabled` and workflow definitions still gate what can start. Node-level `workspace` choices include agent default, inherit, thread workspace, issue snapshot, folder, source, worktree, and `worktree-per-item`; `issue` and `worktree-per-item` require the issue/worktree resolver.

## Monitoring

The left-sidebar **Workflows** section is the definitions and runs navigation surface; a definition page switches **Graph**, **Runs**, and **Settings** from its page actions menu and shows status-bar breadcrumbs from the main workflow to drilled containers; the run page streams live updates over SSE (`workflow-run` frames: `snapshot`, `event`, `resync`, `settled`) and shows the graph, timeline, inspector, human tasks, artifacts, amendments, attempts, costs, and events. The UI details are in [Workflow editor](/workspace/workflows/).

Programmatically, `workflow_run_admin` actions `status` and `events` return diagnostic snapshots: run status/outcome/outputs/verdict/usage/budget/stopReason/errorCode/waitingReason/origin/initiator; steps (`nodeId`, `nodeType`, `pathKey`, status, attempt, input/output, artifactRefs, error, attempts with child thread/run/script/human ids, costs, tokens, durations, LLM trace); `failedSteps`; human tasks; amendments; artifacts. `events` pages the durable journal (`run.*`, `step.*`, `attempt.*`, `llm.call.*`, `llm.tool_call.*`, `human.*`, `artifact.created`, `amendment.created`). These calls are not a wait API: repeated unchanged active snapshots/events return `poll_loop_denied`. A run started from a thread posts a settle report that wakes the calling agent on terminal status. `workflow_run_admin` control actions correspond to the control table above.

Board-owned workflow gates are tracked on the card: `issue_get` returns top-level `workflowRuns` (limit 20) with workflow/version/name, run id, phase, status, outcome, verdict, result, error, matched rule, and handled flag; `board_flow_get` lists `workflows` and warns `workflow-dead-ref`, `workflow-duplicate-step`, and `workflow-missing-branch`. Automation-triggered workflow runs are visible in the automation **Run history** and the workflow **Runs** tab. Activity feeds publish workflow run settlement and human-input entries. For failure diagnosis, distinguish error codes such as `agent_failed`, `agent_invalid_output`, `schema_repair_exhausted`, `script_failed`, `script_timeout`, `transform_failed`, `http_timeout`, `tool_invalid_output`, `decision_failed`, `decision_timeout`, `llm_invalid_output`, `vault_secret_missing`, `branch_no_match`, `subflow_failed`, `human_timeout`, `wait_timeout`, `limit_max_items`, `limit_max_agent_calls`, `limit_max_concurrent_agents`, `budget_max_cost`, `budget_max_tokens`, `budget_max_steps`, and `deadline_exceeded`; stop reasons include `user-stop`, `user-cancel`, `deadline`, `budget-exhausted`, `step-error`, `subflow-error`, `parent-cancelled`, `capacity-timeout`, `issue-inactive`, `policy-denied`, and `amendment-conflict`.
