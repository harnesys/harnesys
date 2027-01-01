import type { WorkflowNode, WorkflowStepStatus } from '@harnesys/contracts';
import { isWorkflowBodyContainer, workflowContainerChildCount } from './graph-drill';
import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowEdgeData,
  WorkflowEdgeTone,
  WorkflowNodeData,
  WorkflowNodeIssue,
} from './graph-types';
import { buildWorkflowInlineModel, computeWorkflowInlineFocus } from './inline-subflow-model';
import type {
  WorkflowInlineCanvasInput,
  WorkflowInlineEdge,
  WorkflowInlineFocus,
  WorkflowInlineGroup,
  WorkflowInlineMeta,
  WorkflowInlineModel,
  WorkflowInlineNode,
} from './inline-subflow-types';
import { WORKFLOW_INLINE_DIM_OPACITY } from './inline-subflow-types';
import { workflowEdgeLabel, workflowHandleTone } from './node-handles';

export interface WorkflowInlineCanvasResult {
  model: WorkflowInlineModel;
  focus: WorkflowInlineFocus;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
}

function inlineIssues(
  input: WorkflowInlineCanvasInput,
  nodeId: string,
): WorkflowNodeIssue[] | undefined {
  const list: WorkflowNodeIssue[] = [];
  for (const issue of input.issues ?? []) {
    if (issue.nodeId === nodeId) {
      list.push({ message: issue.message, severity: issue.severity ?? 'error' });
    }
  }
  return list.length === 0 ? undefined : list;
}

function inlineMeta(
  entry: WorkflowInlineNode,
  group: WorkflowInlineGroup | undefined,
): WorkflowInlineMeta {
  return {
    path: entry.id,
    depth: entry.depth,
    readOnly: entry.readOnly,
    containingGroupId: entry.containingGroupId,
    ancestorGroupIds: entry.ancestorGroupIds,
    ...(entry.subflow === undefined ? {} : { subflow: entry.subflow }),
    ...(entry.container === undefined ? {} : { container: entry.container }),
    ...(group === undefined ? {} : { frame: group.frame }),
  };
}

function inlineNodeData(
  entry: WorkflowInlineNode,
  group: WorkflowInlineGroup | undefined,
  model: WorkflowInlineModel,
  input: WorkflowInlineCanvasInput,
  dimmed: boolean,
): WorkflowNodeData {
  const overlay = input.overlays?.[entry.id];
  const issues = inlineIssues(input, entry.id);
  const drillable = entry.depth === 0 && isWorkflowBodyContainer(entry.node);
  const data: WorkflowNodeData = {
    node: entry.node,
    rankdir: model.rankdir,
    readOnly: entry.readOnly,
    inline: inlineMeta(entry, group),
    drillable,
  };
  if (overlay !== undefined) {
    data.overlay = overlay;
  }
  if (issues !== undefined) {
    data.issues = issues;
  }
  if (drillable && isWorkflowContainerNode(entry.node)) {
    data.childCount = workflowContainerChildCount(entry.node);
  }
  if (dimmed) {
    data.dimmed = true;
  }
  return data;
}

function isWorkflowContainerNode(node: WorkflowNode): boolean {
  return isWorkflowBodyContainer(node);
}

function buildInlineCanvasNode(
  entry: WorkflowInlineNode,
  group: WorkflowInlineGroup | undefined,
  model: WorkflowInlineModel,
  input: WorkflowInlineCanvasInput,
  focus: WorkflowInlineFocus,
): WorkflowCanvasNode {
  const dimmed = focus.dimmedNodeIds.includes(entry.id);
  const expandedGroup = group !== undefined;
  const style: Record<string, string | number> = {};
  if (dimmed) {
    style.opacity = WORKFLOW_INLINE_DIM_OPACITY;
  }
  if (group !== undefined) {
    style.width = group.frame.width;
    style.height = group.frame.height;
    style.zIndex = 0;
  } else {
    style.zIndex = 1;
  }
  return {
    id: entry.id,
    type: 'workflow-node',
    position: entry.position,
    data: inlineNodeData(entry, group, model, input, dimmed),
    draggable: entry.depth === 0 && !entry.readOnly,
    connectable: entry.depth === 0 && !entry.readOnly,
    deletable: entry.depth === 0 && !entry.readOnly,
    selectable: true,
    style,
    ...(expandedGroup ? { width: group.frame.width, height: group.frame.height } : {}),
  };
}

function derivedEdgeStatus(
  tone: WorkflowEdgeTone,
  status: WorkflowStepStatus | undefined,
): WorkflowStepStatus | undefined {
  if (status === 'running') {
    return 'running';
  }
  if (status === 'ok' && tone !== 'error') {
    return 'ok';
  }
  if (status === 'failed' && tone === 'error') {
    return 'failed';
  }
  return undefined;
}

function buildInlineCanvasEdge(
  entry: WorkflowInlineEdge,
  model: WorkflowInlineModel,
  input: WorkflowInlineCanvasInput,
  focus: WorkflowInlineFocus,
): WorkflowCanvasEdge | null {
  const source = model.nodes.find((node) => node.id === entry.source);
  const target = model.nodes.find((node) => node.id === entry.target);
  if (source === undefined || target === undefined) {
    return null;
  }
  const tone = workflowHandleTone(source.node, entry.edge.fromHandle);
  const overlay = input.edgeOverlays?.[entry.id];
  const sourceOverlay = input.overlays?.[entry.source];
  const active = overlay?.active ?? sourceOverlay?.status === 'running';
  const status = overlay?.status ?? derivedEdgeStatus(tone, sourceOverlay?.status);
  const locked = overlay?.locked ?? sourceOverlay?.locked;
  const dimmed = focus.dimmedEdgeIds.includes(entry.id);
  const data: WorkflowEdgeData = {
    label: workflowEdgeLabel(entry.edge, source.node),
    handle: entry.edge.fromHandle,
    tone,
    active,
    ...(status === undefined ? {} : { status }),
    ...(locked === undefined ? {} : { locked }),
    ...(dimmed ? { dimmed: true } : {}),
  };
  return {
    id: entry.id,
    source: entry.source,
    target: entry.target,
    sourceHandle: entry.edge.fromHandle,
    type: 'workflow-edge',
    data,
  };
}

export function buildWorkflowInlineCanvas(
  input: WorkflowInlineCanvasInput,
): WorkflowInlineCanvasResult {
  const model = buildWorkflowInlineModel(input);
  const focus = computeWorkflowInlineFocus(model, input.selectedNodeId);
  const groupsById = new Map(model.groups.map((group) => [group.id, group] as const));
  const nodes = model.nodes.map((entry) =>
    buildInlineCanvasNode(entry, groupsById.get(entry.id), model, input, focus),
  );
  const edges: WorkflowCanvasEdge[] = [];
  for (const entry of model.edges) {
    const edge = buildInlineCanvasEdge(entry, model, input, focus);
    if (edge !== null) {
      edges.push(edge);
    }
  }
  return { model, focus, nodes, edges };
}
