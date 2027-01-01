import type {
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowSpec,
  WorkflowStepStatus,
} from '@harnesys/contracts';
import type { WorkflowLayoutSpacing, WorkflowNodeSize } from './graph-layout';
import type { WorkflowNodeOverlay, WorkflowPoint, WorkflowRankdir } from './graph-types';

export type WorkflowInlineSubflowAvailability =
  | 'available'
  | 'missing'
  | 'draft'
  | 'unpublished'
  | 'cycle'
  | 'depth-limit';

export type WorkflowInlineSubflowState = 'expanded' | 'collapsed' | 'unavailable';

/**
 * Resolved subflow source supplied by the caller (editor, live run graph).
 * Catalog entries are keyed by `workflowId` or `workflowId:versionId`.
 */
export interface WorkflowSubflowSource {
  workflowId: string;
  versionId?: string;
  name?: string;
  spec?: WorkflowSpec | null;
  availability?: Exclude<WorkflowInlineSubflowAvailability, 'cycle' | 'depth-limit'>;
  message?: string;
}

export type WorkflowSubflowCatalog = Readonly<Record<string, WorkflowSubflowSource | undefined>>;

export interface WorkflowInlineSubflowInfo {
  workflowId: string;
  versionId?: string;
  workflowName?: string;
  availability: WorkflowInlineSubflowAvailability;
  state: WorkflowInlineSubflowState;
  childNodeCount?: number;
  message?: string;
}

export interface WorkflowInlineFrame {
  width: number;
  height: number;
  headerHeight: number;
}

export type WorkflowInlineContainerState = 'expanded' | 'collapsed';

/** Inline preview state of a loop/foreach/parallel container body on the parent canvas. */
export interface WorkflowInlineContainerInfo {
  state: WorkflowInlineContainerState;
  childNodeCount: number;
  branchCount?: number;
}

export interface WorkflowInlineMeta {
  path: string;
  depth: number;
  readOnly: boolean;
  containingGroupId: string | null;
  ancestorGroupIds: readonly string[];
  subflow?: WorkflowInlineSubflowInfo;
  container?: WorkflowInlineContainerInfo;
  frame?: WorkflowInlineFrame;
}

export interface WorkflowInlineNode {
  id: string;
  node: WorkflowNode;
  path: readonly string[];
  depth: number;
  position: WorkflowPoint;
  size: WorkflowNodeSize;
  readOnly: boolean;
  containingGroupId: string | null;
  ancestorGroupIds: readonly string[];
  subflow?: WorkflowInlineSubflowInfo;
  container?: WorkflowInlineContainerInfo;
}

export interface WorkflowInlineGroup {
  id: string;
  node: WorkflowNode;
  kind: 'subflow' | 'container';
  path: readonly string[];
  depth: number;
  position: WorkflowPoint;
  frame: WorkflowInlineFrame;
  workflowId?: string;
  workflowName?: string;
  branchCount?: number;
  childNodeCount: number;
  directChildIds: string[];
  containingGroupId: string | null;
}

export interface WorkflowInlineEdge {
  id: string;
  edge: WorkflowEdge;
  source: string;
  target: string;
  path: readonly string[];
  depth: number;
  containingGroupId: string | null;
}

export interface WorkflowInlineModel {
  nodes: WorkflowInlineNode[];
  groups: WorkflowInlineGroup[];
  edges: WorkflowInlineEdge[];
  rankdir: WorkflowRankdir;
}

export interface WorkflowInlineInput {
  graph: WorkflowGraph;
  rankdir?: WorkflowRankdir;
  spacing?: WorkflowLayoutSpacing;
  /** Use `graph.layout.nodes` for the root graph only; nested bodies always auto-layout. */
  useSavedPositions?: boolean;
  /** Live drag overrides for direct root nodes (action-handle coordinates). */
  positions?: Readonly<Record<string, WorkflowPoint>>;
  catalog?: WorkflowSubflowCatalog;
  /** Subflow node keys collapsed by the user (explicit collapse beats expansion). */
  collapsed?: readonly string[];
  /** Subflow node keys expanded by the user. */
  expanded?: readonly string[];
  /** Expand available subflows that are not in `collapsed` (default: true). */
  expandByDefault?: boolean;
  maxDepth?: number;
  /** Current workflow id, used to detect recursive subflows at the root. */
  rootWorkflowId?: string;
}

export interface WorkflowInlineFocus {
  focusedNodeIds: string[];
  dimmedNodeIds: string[];
  focusedEdgeIds: string[];
  dimmedEdgeIds: string[];
  focusGroupId: string | null;
  focusedPath: string[];
}

export interface WorkflowInlineSelection {
  node: WorkflowInlineNode;
  isGroup: boolean;
  readOnly: boolean;
  openWorkflowId: string | null;
  openVersionId?: string;
  subflowId: string | null;
  subflowName?: string;
}

export interface WorkflowInlineEdgeSelection {
  edge: WorkflowInlineEdge;
  readOnly: boolean;
  openWorkflowId: string | null;
  openVersionId?: string;
  subflowId: string | null;
  subflowName?: string;
}

export interface WorkflowInlineCanvasEdgeOverlay {
  active?: boolean;
  status?: WorkflowStepStatus;
  locked?: boolean;
}

export interface WorkflowInlineCanvasInput extends WorkflowInlineInput {
  overlays?: Readonly<Record<string, WorkflowNodeOverlay>>;
  edgeOverlays?: Readonly<Record<string, WorkflowInlineCanvasEdgeOverlay>>;
  issues?: readonly { nodeId?: string; message: string; severity?: 'error' | 'warning' }[];
  selectedNodeId?: string | null;
}

export const WORKFLOW_INLINE_MAX_DEPTH = 4;
export const WORKFLOW_INLINE_HEADER_HEIGHT = 40;
export const WORKFLOW_INLINE_FRAME_PADDING = 16;
export const WORKFLOW_INLINE_MIN_FRAME_WIDTH = 240;
export const WORKFLOW_INLINE_MIN_FRAME_HEIGHT = 100;
export const WORKFLOW_INLINE_DIM_OPACITY = 0.25;
