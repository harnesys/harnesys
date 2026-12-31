---
title: "Workflow editor"
order: 10
description: "The Workflows library, graph editor, validation, versioning, run inspection, and agent tooling for durable workflows in the workspace."
---

# Workflow editor

## What workflows do

The workspace Workflows area is a library and editor for durable workflow definitions. Definitions own immutable version history; published versions run with their own steps, attempts, events, artifacts, and human tasks. Concepts, triggers, execution, and permissions live in [Workflows](/automation/workflows/); this page covers the UI and storage.

The library (`/o/:orgId/workflows`) has **Definitions** and **Runs** views, plus **Import** and **New workflow**. Definitions form a subflow tree: referenced workflows nest under parents with badges for active, draft, unpublished, or missing targets, a `cycle` tag, and `nested deeper` at depth 8. Search matches name, slug, description, and tags; the tag selector filters by tag; **Show archived** includes archived definitions. Deleting confirms and archives: the definition leaves the list, cannot start runs, and keeps runs and history. The **Runs** view has search, status/origin filters, sort, and an archived toggle.

A definition page has a header with name, slug, version label, error count, and an `unsaved` badge while dirty. The header toolbar has icon-only **Save**/**Publish** and **Run** buttons plus a menu with **Delete**: the single save button shows **Save** while the graph has unsaved edits, **Publish** when a saved draft differs from the published version, and a disabled **Save** when the saved content is already published. Tabs are **Graph**, **Runs**, and **Settings**. **New workflow** asks for a name, optional description, and **Starting point**: **Blank graph** (start and end joined by an edge) or a bundled/org template. **Import** accepts pasted or uploaded `harnesys.workflow` JSON.

## Nodes and edges

The Graph tab is a React Flow canvas with a palette grouped as **Flow** (`start`, `end`), **Steps** (`agent`, `llm`, `decision`, `script`, `transform`, `http`, `tool`, `human`, `wait`), **Control** (`branch`, `parallel`, `foreach`, `loop`, `subflow`), **Output** (`issueOp`, `notify`, `note`), and **Failure** (`fail`). Click or drag a palette button to add a node; ids derive from type slugs (`issueOp` becomes `issue-op`) with suffixes on collisions. New nodes have valid defaults (for example `script` runs `echo ok`, `foreach` uses `inputs.items`, `human` is an approval).

Drag from a source handle to a target handle to connect nodes. Handles follow the contract: `start` has `out`; `branch` has `case:<id>` per case plus `default`; `foreach` has `done`, `empty`, `error`; `loop` has `done`, `exhausted`, `error`; `parallel` has `done`, `error`; other nodes have `out` and `error`; `end` has none. Invalid connections show **Cannot connect nodes**. Click an edge to edit its optional label or remove it. Dragging saves positions in `graph.layout.nodes`; **Auto layout** recalculates them. The bottom toolbar switches **LR** / **TB** direction, **Graph** / **JSON** mode, and offers **Fit**. JSON mode edits the full `WorkflowSpec` in Monaco; parse or schema errors are listed below, and edits apply only when both pass.

Clicking a node opens the inspector. Common fields are label, phase, timeout, retry attempts/backoff/multiplier, **On error** (`Default`, `Fail run`, `Follow error edge`), and **Worktree policy** (`Default (keep)`, `Keep`, `Cleanup on success`). Agent and LLM nodes use **General**, **Prompt**, **Model**, **Tools**, and **Limits** tabs; agents add workspace selection. Other types expose their own fields; expression fields list variables available at that nesting path; subflow nodes choose a target workflow, optional pinned version, and inputs.

`parallel`, `foreach`, and `loop` contain nested graphs. Double-click a container or use **Open …** under **Nested graphs** to drill in; the status bar shows breadcrumbs, counts, and errors/warnings. Subflow nodes expand inline as read-only previews with target name, node count, validation badges, **Collapse**, and **Open subflow**. Clicking inside a preview opens a read-only inspector; editing the parent there is disabled. **Expand all** / **Collapse all** control previews, **Back to overview** exits a focused preview, and Escape clears inline selection. Double-clicking a subflow node opens the referenced workflow or version.

Validation runs immediately on the client, then debounces the spec by 650 ms and calls server validation (checking subflow targets, cycles, and org limits) for saved workflows; server issues replace local ones when available. Issues carry a path, severity, message, optional `nodeId`, and suggested action. Nodes show error/warning borders and badges; the inspector lists issues for the selected node; the empty-selection panel shows **Validation** issues that jump to nodes. Publishing requires zero errors. Specs reject unknown fields and enforce one start node, at least one end node, unique ids, valid handles, bounded containers, graph/node limits, acyclic node graphs (repetition belongs in `loop` nodes), subflow cycle/depth rules, and draft 2020-12 JSON Schema constraints. See [Limits](/reference/limits/).

## Triggers

Specs contain no schedules or event subscriptions. Settings states that triggers (schedule, webhook, platform events) are configured in Automations with the workflow as target. Automation targets choose a workflow, **Active published version** or a pinned version, and JSON arguments whose string values may reference payloads (`{{payload.path}}`, `{{title}}`, `{{text}}`, `{{fields}}`). See [Schedules](/automation/schedules/), [Webhooks](/automation/webhooks/), and [Workflows](/automation/workflows/).

## Running and inspecting

**Run** lists **Active version (latest published)** and each published version (warning and disabled **Start run** when none exist), editable **Inputs** from the selected version's input schema (free-form object inputs use a JSON field), and a **Preflight** preview of estimated steps, agent calls, cost, scripts, and warnings. When preflight reports `confirmationRequired` (or is unavailable, since confirmation defaults to required), the user must check **I confirm this run with the selected version, agents and scripts.** before **Start run** in the dialog footer. Success opens the run page.

While a top-level run is active, the Graph tab mirrors step status on nodes from the run SSE stream. The status bar shows the active node; the view follows it until the user pans, then the active-node button resumes following. The **Runs** tab lists that workflow's runs with status, version, origin, time, duration, and cost.

The run page (`/o/:orgId/workflows/:workflowId/runs/:runId`) loads the run's version and live state. The header shows connection state (`Connecting`, `Live`, `Reconnecting`, `Offline`, etc.), version, short run id, origin, time, status, and actions: **Pause**, **Resume**, **Stop after current steps**, **Stop**, **Cancel**, **Retry run**, and **Amend**. Stop and Cancel ask confirmation; Retry is available for failed, cancelled, or timeout runs. Pending human tasks appear under **Waiting for your input** with approval, question, or form controls and idempotent submissions.

The center toggles **Graph** / **Timeline**. Graph supports container drill, foreach items, breadcrumbs, zoom, fit, and centering the active node. Timeline lists steps with path key, attempt, status, timing, duration, error, container/subflow markers, and agent/LLM calls; search filters rows, and **Show on graph** navigates back. LLM and tool calls share one chronological **Execution trace** (each tool call follows the model call that produced it, with tokens, duration, and cost) across the timeline, inspector, and step transcript dialog. Selecting a node opens the inspector: **Overview**, **Prompt & config**, decision result, agent transcript/tool calls, LLM trace, **Input**, **Result**, **Error**, **Human input**, **Artifacts**, **Cost & usage**, **Attempts**, and **Events**; the inspector header has a close button to clear the selection. Step actions are **Retry**, **Restart** (active agent/script/transform/human steps), and **Retry with input** (opens a viewport-bounded dialog with internal scrolling).

Run updates stream over SSE (`workflow-run` frames: `snapshot`, journal `event`, `resync`, `settled`). Clients resume from `fromSeq` or `Last-Event-ID`, coalesce events, reconnect with backoff capped at 30 s, and stop on terminal status, 403, or 404; a **Live updates interrupted** banner offers **Reload**. Org run lists and the library subscribe to watch topics (`workflow-runs`, `workflows`) to update caches without polling.

**Amend** is offered on unfinished runs. The dialog edits JSON for nodes that have not started; started, completed, and waited-on steps are locked. Saving records an immutable amendment based on the run's version that applies to remaining steps. **Save as version** writes the amended spec as a new draft version of the definition with an optional change note; future runs use it only after publishing. Invalid node JSON, identity changes, or validation errors block saving.

## Storage

Workflow data persists per organization in SQLite or Postgres workflow tables (definitions, versions, templates, runs, steps, attempts, amendments, human tasks, artifacts, events, issue links). Artifact bytes live under the organization data directory at `workflows/artifacts/<artifactId>`; the database stores `storageRef`, and reads are audited as `workflow_artifact_read`.

Versions store `versionNumber`, `status` (`draft` or `published`), `spec`, schemas, `capabilities`, `contentHash`, optional `changeNote` (max 2,000 characters), publication metadata, and timestamps. **Save draft** sends `PATCH`; an existing draft updates in place, otherwise the next version number becomes a new draft. **Publish** requires zero errors, asks for a change note, promotes the draft to the immutable active published version, and records the publisher. Runs resolve published versions only; unpinned subflows resolve the target's active published version, while pinned versions must exist and be published.

Settings edits `meta` name, description, and tags, input/output JSON Schemas, lists versions newest first with status, short hash, and change note, and compares two versions by metadata/schema/phase/budget plus node/edge changes. **Save as template** stores the current spec as an org template. **Export JSON** refuses unsaved edits and downloads `<slug>.workflow.json` containing `format: "harnesys.workflow"`, `version: 1`, the definition, all versions ascending, and resolved subflow `dependencies`, without secrets. Import regenerates ids, validates embedded specs, supports agent mapping, and rejects an existing slug unless `overwrite` is set; the UI dialog sends the document unchanged. Templates come from bundled files in `apps/server/assets/workflows` (11 examples) plus org templates; instantiation creates a draft definition.

## Agent-authored workflows

The `workflows` pack provides:

- `workflow_def` actions `list`, `get`, `create`, `update`, `validate`, `publish`, `archive`, `export`, `import`. `get` supports `summary` and `nodeIds` projection; `update` accepts `spec` or RFC 6902 `specPatch` operations; `validate` returns issues with `nodeId` and `action`; `archive` accepts `archived: false` to restore.
- `workflow_run` starts a run asynchronously from the calling thread with inputs, optional pinned version, budget, and idempotency key.
- `workflow_run_admin` actions `status`, `events`, `pause`, `resume`, `stop`, `cancel`, `soft-stop`, `retry`, `step_retry`. `status`/`events` are diagnostic snapshots, not a wait API; repeated unchanged reads can return `poll_loop_denied`. A thread-started run posts a settle report that wakes the caller.
- `workflow_template` lists bundled/org templates and instantiates one with overrides.

Agents are instructed to author JSON against the schema, validate, save, and publish, and to load the bundled `workflow-authoring` skill for references and patterns. Workflow tools are removed from workflow agent steps, so a step cannot create, run, or control workflows. REST controllers expose the same definition, version, template, run, control, retry, amendment, archive, artifact, and SSE endpoints under `/api/orgs/:orgId/workflows` and `/api/orgs/:orgId/workflow-runs`.
