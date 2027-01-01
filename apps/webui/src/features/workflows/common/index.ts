/**
 * Workflows common UI kit — frozen public surface for UI-ED (editor) and UI-RUN (live run).
 *
 * Graph primitives (pure model):
 * - Handles: `workflowNodeHandles`, `workflowNodeHandleIds`, `workflowNodeHasHandle`,
 *   `workflowHandleTone`, `workflowEdgeLabel`, `isErrorWorkflowHandle`.
 * - Drill-in: `isWorkflowBodyContainer`, `isWorkflowContainer`, `workflowNodeLabel`,
 *   `workflowContainerChildCount`, `workflowContainerSummary`, `drillPathKey`,
 *   `drillTargetsForNode`, `findWorkflowNode`, `drillIntoContainer`, `graphAtDrillPath`,
 *   `drillBreadcrumbs`.
 * - Dagre layout: `layoutWorkflowGraph`, `layoutWorkflowGraphAtPath`, `toWorkflowGraphLayout`,
 *   `estimateWorkflowNodeSize` and node size constants. Persisted `graph.layout.nodes`
 *   positions are preserved by default; pass `useSavedPositions: false` to re-layout.
 * - Canvas builders: `buildWorkflowCanvas`, `buildWorkflowCanvasNodes`,
 *   `buildWorkflowCanvasEdges` (pure graph + overlays → React Flow nodes/edges).
 * - Inline subflows (single canvas, recursive): `buildWorkflowInlineModel` /
 *   `buildWorkflowInlineCanvas` take a `WorkflowSubflowCatalog` (source specs + availability,
 *   keyed by `workflowId` or `workflowId:versionId`), `collapsed` inline path ids, overlays
 *   keyed by stable inline node ids (`sub/node`, nested `sub/inner/node`), optional edge
 *   overlays, issues and `selectedNodeId`. `computeWorkflowInlineFocus` returns focused/dimmed
 *   node+edge id sets (~0.25 opacity), `resolveWorkflowInlineSelection` /
 *   `resolveWorkflowInlineEdgeSelection` expose read-only + open-subflow targets, and
 *   `WorkflowFlowCanvas` accepts `actions` (`toggleInlinePath`, `openSubflow`) via
 *   `WorkflowCanvasActions`. Expanded subflows render as group frames whose body nodes are
 *   `readOnly`; live UI-RUN can reuse the same builder with step overlays/edge overlays.
 * - Statuses: `WORKFLOW_STEP_STATUS_VISUALS`, `WORKFLOW_RUN_STATUS_VISUALS`,
 *   `workflowStepStatusVisual`, `workflowRunStatusVisual`, `summarizeForeachStatuses`,
 *   `foreachProgressView`, `formatWorkflowDuration`, `workflowNodeOverlayFromStep`,
 *   `workflowForeachOverlay`.
 *
 * JSON Schema (draft 2020-12 subset, safe structured validator without Ajv/new Function):
 * - `resolveJsonSchema`, `jsonSchemaKind`, `jsonSchemaNullable`, `jsonSchemaObjectProperties`,
 *   `jsonSchemaArrayItemSchema`, `jsonSchemaEnumValues`, `jsonSchemaTitle`,
 *   `jsonSchemaDescription`, `initialJsonSchemaValue`, `validateJsonSchemaValue`,
 *   `validateWorkflowInputs`, `parseJsonText`, `errorsFromJsonSchemaIssues`,
 *   `initialWorkflowInputs`.
 *
 * Virtualization (no external dependency):
 * - `computeVirtualWindow`, `computeVariableVirtualWindow`, `virtualListMoveIndex`.
 *
 * UI (`ui/**`, reuse `shared/ui` components/tokens):
 * - `WorkflowFlowCanvas` (React Flow with workflow node/edge types + arrow markers),
 *   `WorkflowNodeView`, `WorkflowEdgeView`, `WorkflowBreadcrumbs`.
 * - `WorkflowStepStatusBadge`, `WorkflowRunStatusBadge`, `WorkflowForeachProgress`,
 *   `WorkflowStatusOverlay`.
 * - `JsonSchemaForm`, `JsonSchemaField`, `WorkflowArgumentsForm`.
 * - `VirtualList` (fixed or estimated item heights, measured viewport, keyboard/a11y).
 * - Inspector panel sections reuse shared `@/shared/ui/detail-sheet`: re-exported as
 *   `WorkflowPanelSection`, `WorkflowKeyValue`, `WorkflowKeyValueList` (no duplicate panel).
 *
 * No API clients, stores or feature imports live here; callers own data fetching.
 */

export {
  DetailKeyValue as WorkflowKeyValue,
  DetailKeyValueList as WorkflowKeyValueList,
  DetailSection as WorkflowPanelSection,
} from '@/shared/ui/detail-sheet';
export type {
  WorkflowCanvasEdgeOverlay,
  WorkflowCanvasEdgesInput,
  WorkflowCanvasInput,
  WorkflowCanvasIssueInput,
  WorkflowCanvasNodesInput,
} from './model/graph-canvas';
export {
  buildWorkflowCanvas,
  buildWorkflowCanvasEdges,
  buildWorkflowCanvasNodes,
  workflowCanvasNodeLabel,
} from './model/graph-canvas';
export type { WorkflowBodyContainerNode } from './model/graph-drill';
export {
  drillBreadcrumbs,
  drillIntoContainer,
  drillPathKey,
  drillTargetsForNode,
  findWorkflowNode,
  graphAtDrillPath,
  isWorkflowBodyContainer,
  isWorkflowContainer,
  workflowContainerChildCount,
  workflowContainerSummary,
  workflowNodeLabel,
} from './model/graph-drill';
export type {
  WorkflowLayoutOptions,
  WorkflowLayoutResult,
  WorkflowLayoutSpacing,
  WorkflowNodeSize,
} from './model/graph-layout';
export {
  estimateWorkflowNodeSize,
  layoutWorkflowGraph,
  layoutWorkflowGraphAtPath,
  toWorkflowGraphLayout,
  WORKFLOW_NODE_CONTAINER_WIDTH,
  WORKFLOW_NODE_HEADER_HEIGHT,
  WORKFLOW_NODE_MIN_HEIGHT,
  WORKFLOW_NODE_PADDING,
  WORKFLOW_NODE_PORT_HEIGHT,
  WORKFLOW_NODE_SUMMARY_HEIGHT,
  WORKFLOW_NODE_WIDTH,
} from './model/graph-layout';
export type { WorkflowNodeNavigation } from './model/graph-navigation';
export { resolveWorkflowNodeNavigation } from './model/graph-navigation';
export type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowDrillCrumb,
  WorkflowDrillStep,
  WorkflowDrillTarget,
  WorkflowEdgeData,
  WorkflowForeachProgressView,
  WorkflowNodeData,
  WorkflowNodeIssue,
  WorkflowNodeIssueSeverity,
  WorkflowNodeOverlay,
  WorkflowPoint,
  WorkflowRankdir,
} from './model/graph-types';
export type { WorkflowInlineCanvasResult } from './model/inline-subflow-canvas';
export { buildWorkflowInlineCanvas } from './model/inline-subflow-canvas';
export {
  buildWorkflowInlineModel,
  computeWorkflowInlineFocus,
  resolveWorkflowInlineEdgeSelection,
  resolveWorkflowInlineSelection,
} from './model/inline-subflow-model';
export {
  countWorkflowGraphNodes,
  resolveWorkflowSubflowSource,
  subflowUnavailableMessage,
  workflowInlineNodeId,
  workflowInlinePathKey,
  workflowInlineSourceKey,
  workflowSubflowAvailabilityOf,
} from './model/inline-subflow-sources';
export type {
  WorkflowInlineCanvasEdgeOverlay,
  WorkflowInlineCanvasInput,
  WorkflowInlineEdge,
  WorkflowInlineEdgeSelection,
  WorkflowInlineFocus,
  WorkflowInlineFrame,
  WorkflowInlineGroup,
  WorkflowInlineInput,
  WorkflowInlineMeta,
  WorkflowInlineModel,
  WorkflowInlineNode,
  WorkflowInlineSelection,
  WorkflowInlineSubflowAvailability,
  WorkflowInlineSubflowInfo,
  WorkflowInlineSubflowState,
  WorkflowSubflowCatalog,
  WorkflowSubflowSource,
} from './model/inline-subflow-types';
export {
  WORKFLOW_INLINE_DIM_OPACITY,
  WORKFLOW_INLINE_FRAME_PADDING,
  WORKFLOW_INLINE_HEADER_HEIGHT,
  WORKFLOW_INLINE_MAX_DEPTH,
  WORKFLOW_INLINE_MIN_FRAME_HEIGHT,
  WORKFLOW_INLINE_MIN_FRAME_WIDTH,
} from './model/inline-subflow-types';
export {
  cloneJsonValue,
  coerceJsonSchema,
  defaultValueForSchema,
  initialJsonSchemaValue,
  mergeInitialFormValue,
} from './model/json-schema-defaults';
export {
  appendJsonSchemaPath,
  enumOptionKey,
  enumOptionLabel,
  errorsFromJsonSchemaIssues,
  formatJsonText,
  hasJsonSchemaErrors,
  initialWorkflowInputs,
  jsonSchemaErrorMessages,
  jsonSchemaFieldId,
  jsonSchemaPathKey,
} from './model/json-schema-form-model';
export {
  JSON_SCHEMA_MAX_REF_DEPTH,
  jsonSchemaArrayItemSchema,
  jsonSchemaDescription,
  jsonSchemaEffectiveFormSchema,
  jsonSchemaEnumValues,
  jsonSchemaKind,
  jsonSchemaNullable,
  jsonSchemaObjectProperties,
  jsonSchemaRequiredKeys,
  jsonSchemaTitle,
  jsonSchemaTypeList,
  resolvedJsonSchemaObject,
  resolveJsonSchema,
} from './model/json-schema-resolve';
export type {
  JsonSchema,
  JsonSchemaFormErrors,
  JsonSchemaIssue,
  JsonSchemaKind,
  JsonSchemaObjectProperty,
  JsonSchemaPath,
} from './model/json-schema-types';
export {
  isJsonSchemaObject,
  isPlainJsonObject,
  toJsonSchema,
} from './model/json-schema-types';
export type { JsonParseResult } from './model/json-schema-validate';
export {
  deepJsonEqual,
  parseJsonText,
  validateJsonSchemaValue,
  validateWorkflowInputs,
} from './model/json-schema-validate';
export type {
  WorkflowHandleKind,
  WorkflowHandleSpec,
  WorkflowHandleTone,
} from './model/node-handles';
export {
  isErrorWorkflowHandle,
  workflowEdgeLabel,
  workflowHandleTone,
  workflowNodeHandleIds,
  workflowNodeHandles,
  workflowNodeHasHandle,
} from './model/node-handles';
export type { WorkflowOverlayOptions, WorkflowStepOverlaySource } from './model/step-overlay';
export {
  workflowForeachOverlay,
  workflowNodeOverlayFromStep,
  workflowStepDurationMs,
} from './model/step-overlay';
export type {
  WorkflowForeachCounts,
  WorkflowForeachSummary,
  WorkflowStatusTone,
  WorkflowStatusVisual,
} from './model/step-status';
export {
  foreachProgressView,
  formatWorkflowDuration,
  isTerminalWorkflowStepStatus,
  summarizeForeachStatuses,
  WORKFLOW_RUN_STATUS_VISUALS,
  WORKFLOW_STEP_STATUS_VISUALS,
  workflowRunStatusVisual,
  workflowStepStatusVisual,
} from './model/step-status';
export type {
  VariableVirtualWindowInput,
  VirtualListKeyAction,
  VirtualWindow,
  VirtualWindowInput,
} from './model/virtual-window';
export {
  computeVariableVirtualWindow,
  computeVirtualWindow,
  indexAtOffset,
  itemsStartingBeforeOffset,
  prefixSums,
  virtualListMoveIndex,
} from './model/virtual-window';
export { JsonSchemaField } from './ui/json-schema-field';
export type { JsonSchemaFieldProps, JsonSchemaFieldRenderer } from './ui/json-schema-field-types';
export type { JsonSchemaFormProps } from './ui/json-schema-form';
export { JsonSchemaForm } from './ui/json-schema-form';
export type { VirtualListProps, VirtualListRenderState } from './ui/virtual-list';
export { VirtualList } from './ui/virtual-list';
export type { WorkflowArgumentsFormProps } from './ui/workflow-arguments-form';
export { WorkflowArgumentsForm } from './ui/workflow-arguments-form';
export type { WorkflowBreadcrumbsProps } from './ui/workflow-breadcrumbs';
export { WorkflowBreadcrumbs } from './ui/workflow-breadcrumbs';
export type { WorkflowCanvasActions } from './ui/workflow-canvas-context';
export { useWorkflowCanvasActions } from './ui/workflow-canvas-context';
export { WorkflowEdgeView } from './ui/workflow-edge';
export {
  workflowEdgeDasharray,
  workflowEdgeStroke,
  workflowEdgeStrokeWidth,
} from './ui/workflow-edge-appearance';
export type { WorkflowCanvasSelection, WorkflowFlowCanvasProps } from './ui/workflow-flow-canvas';
export { WorkflowFlowCanvas } from './ui/workflow-flow-canvas';
export {
  WorkflowInspectorHost,
  WorkflowInspectorPortal,
  WorkflowInspectorProvider,
} from './ui/workflow-inspector-portal';
export { WorkflowNodeView } from './ui/workflow-node';
export type { WorkflowNodeAppearance } from './ui/workflow-node-appearance';
export { workflowNodeAppearance } from './ui/workflow-node-appearance';
export type {
  WorkflowForeachProgressProps,
  WorkflowRunStatusBadgeProps,
  WorkflowStatusOverlayProps,
  WorkflowStepStatusBadgeProps,
} from './ui/workflow-status';
export {
  WorkflowForeachProgress,
  WorkflowRunStatusBadge,
  WorkflowStatusOverlay,
  WorkflowStepStatusBadge,
} from './ui/workflow-status';
