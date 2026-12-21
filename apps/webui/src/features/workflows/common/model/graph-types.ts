import type {
  WorkflowHandle,
  WorkflowNode,
  WorkflowNodeId,
  WorkflowStepStatus,
} from '@harnesys/contracts';
import type { Edge as FlowEdge, Node as FlowNode } from '@xyflow/react';
import type { WorkflowInlineMeta } from './inline-subflow-types';

export type WorkflowRankdir = 'LR' | 'TB';

export type WorkflowNodeIssueSeverity = 'error' | 'warning';

export interface WorkflowNodeIssue {
  message: string;
  severity: WorkflowNodeIssueSeverity;
}

export interface WorkflowForeachProgressView {
  done: number;
  total: number;
  failed?: number;
  running?: number;
  status?: WorkflowStepStatus;
}

/** Live/editor overlay data for a single step node. Kept separate from the definition node. */
export interface WorkflowNodeOverlay {
  status?: WorkflowStepStatus;
  progress?: WorkflowForeachProgressView;
  attempt?: number;
  durationMs?: number | null;
  errorMessage?: string;
  /** Used while amending a run: started/finished steps cannot be edited. */
  locked?: boolean;
  lockedReason?: string;
}

export interface WorkflowNodeData {
  node: WorkflowNode;
  rankdir?: WorkflowRankdir;
  overlay?: WorkflowNodeOverlay;
  issues?: readonly WorkflowNodeIssue[];
  /** True when the node owns a nested graph that can be opened via drill-in. */
  drillable?: boolean;
  childCount?: number;
  /** Read-only node (e.g. an inline subflow body node in the parent editor). */
  readOnly?: boolean;
  /** Inline subflow metadata when rendered on the single-canvas inline model. */
  inline?: WorkflowInlineMeta;
  /** Dimmed by focus mode (~0.25 opacity). */
  dimmed?: boolean;
  /** Marks the node the live run is currently focused on (run and editor graphs). */
  active?: boolean;
  [key: string]: unknown;
}

export type WorkflowCanvasNode = FlowNode<WorkflowNodeData, 'workflow-node'>;

export type WorkflowEdgeTone = 'default' | 'error' | 'branch';

export interface WorkflowEdgeData {
  label: string;
  handle: WorkflowHandle;
  tone: WorkflowEdgeTone;
  active?: boolean;
  status?: WorkflowStepStatus;
  locked?: boolean;
  /** Dimmed by inline focus mode. */
  dimmed?: boolean;
  [key: string]: unknown;
}

export type WorkflowCanvasEdge = FlowEdge<WorkflowEdgeData, 'workflow-edge'>;

export interface WorkflowPoint {
  x: number;
  y: number;
}

export interface WorkflowDrillStep {
  nodeId: WorkflowNodeId;
  /** Set for a `parallel` branch; omitted for `foreach`/`loop` bodies. */
  branchId?: WorkflowNodeId;
}

export interface WorkflowDrillCrumb {
  key: string;
  label: string;
  path: readonly WorkflowDrillStep[];
}

export interface WorkflowDrillTarget {
  step: WorkflowDrillStep;
  label: string;
  childCount: number;
}
