/**
 * Workflows live run UI — public surface for UI-ED integration.
 *
 * Components:
 * - `WorkflowRunPage` — route-agnostic live run page. Props: `{ orgId, runId,
 *   workflowId?, className?, onNavigateBack? }`. Fetches the run via
 *   `workflowRunQuery` + the version via `getWorkflowVersion`, subscribes to
 *   the per-run SSE stream (`getWorkflowRunEventsStream` / `streamWorkflowRunEvents`)
 *   with `fromSeq` reconnect/resync and batches frame updates. Renders the live
 *   React Flow graph, drill-in breadcrumbs, virtualized foreach items, step
 *   inspector, controls, pending human forms and amendment dialog.
 *   UI-ED mounts it at `/o/:orgId/workflows/:workflowId/runs/:runId` (see
 *   `workflowRunPath`); the route must pass `orgId` and `runId` and may pass
 *   `workflowId` as a fallback before the run loads.
 * - `WorkflowRunCard` — compact live progress/status card for chat, sidebar or
 *   threads. Props: `{ orgId, runId?, run?, onOpen?, href?, showControls?,
 *   showHumanForm?, onResponded?, className?, testId? }`. Subscribes to the same
 *   per-run SSE stream; controls use the shared run control APIs. Use
 *   `workflowRunPath(orgId, workflowId, runId)` for `href` or provide `onOpen`.
 * - `WorkflowHumanForm` — standalone human-task form (approval/form/question).
 *   Props: `{ orgId, task, onResponded?, compact?, className?, testId? }`.
 *   Renders form schemas through `WorkflowArgumentsForm`/`JsonSchemaForm` and
 *   submits via `respondWorkflowHumanTask`; refreshes run/human-task query keys.
 * - `WorkflowRunsList` — virtualized, filterable/searchable workflow runs list
 *   for UI-ED's Runs tab. Props: `{ orgId, workflowId?, activeRunId?, onSelect?,
 *   onOpen?, height?, className?, testId? }`. Live-refreshes on the
 *   `workflow-runs` events-watch topic (`watchWorkflowRuns`).
 *
 * Route/testids:
 * - Route: `/o/:orgId/workflows/:workflowId/runs/:runId`.
 * - Page: `workflow-run-page`, `workflow-run-header`, `workflow-run-status`,
 *   `run-connection-state`, `run-controls-bar`, `run-control-{pause,resume,soft-stop,stop,cancel,retry,amend}`,
 *   `run-graph-canvas` / `run-graph-list`, `run-graph-viewport`, `run-graph-keyboard`,
 *   `run-graph-toolbar`, `run-active-node`, `run-active-node-label`, `run-graph-zoom-{in,out}`,
 *   `run-graph-zoom-level`, `run-graph-fit-view`, `run-graph-focus-active`,
 *   `run-graph-nav-hint`, `run-breadcrumbs`,
 *   `run-foreach-items-panel`, `run-foreach-search`, `run-foreach-items-item-*`,
 *   `run-inspector`, `run-step-{retry,restart,retry-input,drill}`,
 *   `run-human-tasks`, `run-amendment-dialog`, `run-confirm-dialog`.
 * - Card: `workflow-run-card`, `workflow-run-card-open`,
 *   `workflow-run-card-control-*`.
 * - Human form (default testId): `workflow-human-form`, `workflow-human-approve`,
 *   `workflow-human-deny`, `workflow-human-note`, `workflow-human-submit`.
 * - Runs list: `workflow-runs-list`, `workflow-runs-search`,
 *   `workflow-runs-status-filter`, `workflow-runs-origin-filter`,
 *   `workflow-runs-virtual-list`, `workflow-run-row-${runId}`.
 *
 * No API clients, stores or feature-shell edits live here; UI-ED owns route,
 * sidebar, chat/thread embedding, and ink/notification wiring.
 */

export {
  effectiveAmendmentForRun,
  effectiveRunSpec,
} from './model/run-amendments';
export { workflowRunPath, workflowRunsPath } from './model/run-routes';
export type { WorkflowHumanFormProps } from './ui/workflow-human-form';
export { WorkflowHumanForm } from './ui/workflow-human-form';
export type { WorkflowRunCardProps } from './ui/workflow-run-card';
export { WorkflowRunCard } from './ui/workflow-run-card';
export type { WorkflowRunPageProps } from './ui/workflow-run-page';
export { WorkflowRunPage } from './ui/workflow-run-page';
export type { WorkflowRunsListProps } from './ui/workflow-runs-list';
export { WorkflowRunsList } from './ui/workflow-runs-list';
