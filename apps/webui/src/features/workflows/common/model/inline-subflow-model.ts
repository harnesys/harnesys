import { workflowNodeLabel } from './graph-drill';
import type { WorkflowPoint } from './graph-types';
import {
  prepareWorkflowInlinePlan,
  type WorkflowInlineGraphPlan,
  type WorkflowInlinePlanNode,
} from './inline-subflow-layout';
import { workflowInlineNodeId } from './inline-subflow-sources';
import type {
  WorkflowInlineEdge,
  WorkflowInlineEdgeSelection,
  WorkflowInlineFocus,
  WorkflowInlineGroup,
  WorkflowInlineInput,
  WorkflowInlineModel,
  WorkflowInlineNode,
  WorkflowInlineSelection,
} from './inline-subflow-types';

interface EmitSink {
  nodes: WorkflowInlineNode[];
  groups: WorkflowInlineGroup[];
  edges: WorkflowInlineEdge[];
}

interface EmitTask {
  plan: WorkflowInlineGraphPlan;
  offset: WorkflowPoint;
}

function addPoints(left: WorkflowPoint, right: WorkflowPoint): WorkflowPoint {
  return { x: left.x + right.x, y: left.y + right.y };
}

function emitExpandedGroup(
  entry: WorkflowInlinePlanNode,
  plan: WorkflowInlineGraphPlan,
  inlineId: string,
  absolute: WorkflowPoint,
  sink: EmitSink,
  tasks: EmitTask[],
): void {
  const node = entry.node;
  const childPlans = entry.childPlans;
  const frame = entry.frame;
  if (childPlans === undefined || frame === undefined) {
    return;
  }
  const directChildIds = childPlans.flatMap((child) =>
    child.plan.nodes.map((grandchild) => workflowInlineNodeId(child.plan.path, grandchild.node.id)),
  );
  const isSubflow = node.type === 'subflow';
  sink.groups.push({
    id: inlineId,
    node,
    kind: isSubflow ? 'subflow' : 'container',
    path: plan.path,
    depth: plan.depth,
    position: absolute,
    frame,
    ...(isSubflow
      ? {
          workflowId: node.workflowId,
          ...(entry.subflow?.workflowName === undefined
            ? {}
            : { workflowName: entry.subflow.workflowName }),
        }
      : {}),
    ...(entry.container?.branchCount === undefined
      ? {}
      : { branchCount: entry.container.branchCount }),
    childNodeCount:
      entry.subflow?.childNodeCount ??
      entry.container?.childNodeCount ??
      childPlans.reduce((total, child) => total + child.plan.graph.nodes.length, 0),
    directChildIds,
    containingGroupId: plan.containingGroupId,
  });
  for (const child of childPlans) {
    tasks.push({ plan: child.plan, offset: addPoints(absolute, child.offset) });
  }
}

function emitDirectNodes(
  plan: WorkflowInlineGraphPlan,
  offset: WorkflowPoint,
  sink: EmitSink,
  tasks: EmitTask[],
): Set<string> {
  const ids = new Set<string>();
  for (const entry of plan.nodes) {
    const inlineId = workflowInlineNodeId(plan.path, entry.node.id);
    ids.add(inlineId);
    const local = plan.positions[entry.node.id] ?? { x: 0, y: 0 };
    const absolute = addPoints(offset, local);
    sink.nodes.push({
      id: inlineId,
      node: entry.node,
      path: plan.path,
      depth: plan.depth,
      position: absolute,
      size: { ...entry.size },
      readOnly: plan.depth > 0,
      containingGroupId: plan.containingGroupId,
      ancestorGroupIds: plan.ancestorGroupIds,
      ...(entry.subflow === undefined ? {} : { subflow: entry.subflow }),
      ...(entry.container === undefined ? {} : { container: entry.container }),
    });
    if (entry.subflow?.state === 'expanded' || entry.container?.state === 'expanded') {
      emitExpandedGroup(entry, plan, inlineId, absolute, sink, tasks);
    }
  }
  return ids;
}

function emitGraphEdges(
  plan: WorkflowInlineGraphPlan,
  directIds: Set<string>,
  sink: EmitSink,
): void {
  const prefix = plan.path;
  for (const edge of plan.graph.edges) {
    if (!directIds.has(workflowInlineNodeId(prefix, edge.from))) {
      continue;
    }
    if (!directIds.has(workflowInlineNodeId(prefix, edge.to))) {
      continue;
    }
    sink.edges.push({
      id: workflowInlineNodeId(prefix, edge.id),
      edge,
      source: workflowInlineNodeId(prefix, edge.from),
      target: workflowInlineNodeId(prefix, edge.to),
      path: plan.path,
      depth: plan.depth,
      containingGroupId: plan.containingGroupId,
    });
  }
}

function emitPlan(plan: WorkflowInlineGraphPlan, offset: WorkflowPoint, sink: EmitSink): void {
  const tasks: EmitTask[] = [];
  const directIds = emitDirectNodes(plan, offset, sink, tasks);
  emitGraphEdges(plan, directIds, sink);
  for (const task of tasks) {
    emitPlan(task.plan, task.offset, sink);
  }
}

export function buildWorkflowInlineModel(input: WorkflowInlineInput): WorkflowInlineModel {
  const plan = prepareWorkflowInlinePlan(input);
  const sink: EmitSink = { nodes: [], groups: [], edges: [] };
  emitPlan(plan, { x: 0, y: 0 }, sink);
  return {
    nodes: sink.nodes,
    groups: sink.groups,
    edges: sink.edges,
    rankdir: input.rankdir ?? 'LR',
  };
}

function noFocus(model: Pick<WorkflowInlineModel, 'nodes' | 'edges'>): WorkflowInlineFocus {
  return {
    focusedNodeIds: model.nodes.map((node) => node.id),
    dimmedNodeIds: [],
    focusedEdgeIds: model.edges.map((edge) => edge.id),
    dimmedEdgeIds: [],
    focusGroupId: null,
    focusedPath: [],
  };
}

/** Focus/dim computation for a selected inline node; headers/groups restore the overview. */
export function computeWorkflowInlineFocus(
  model: Pick<WorkflowInlineModel, 'nodes' | 'edges'>,
  selectedNodeId: string | null | undefined,
): WorkflowInlineFocus {
  if (selectedNodeId === null || selectedNodeId === undefined) {
    return noFocus(model);
  }
  const selected = model.nodes.find((entry) => entry.id === selectedNodeId);
  if (selected === undefined || selected.depth === 0) {
    return noFocus(model);
  }
  if (selected.subflow?.state === 'expanded' || selected.container?.state === 'expanded') {
    return noFocus(model);
  }
  const innermost = selected.ancestorGroupIds[selected.ancestorGroupIds.length - 1];
  if (innermost === undefined) {
    return noFocus(model);
  }
  const ancestorSet = new Set(selected.ancestorGroupIds);
  const prefix = `${innermost}/`;
  const focusedNodeSet = new Set(
    model.nodes
      .filter(
        (entry) =>
          ancestorSet.has(entry.id) || entry.id === innermost || entry.id.startsWith(prefix),
      )
      .map((entry) => entry.id),
  );
  const focusedEdgeSet = new Set(
    model.edges
      .filter((edge) => edge.source.startsWith(prefix) && edge.target.startsWith(prefix))
      .map((edge) => edge.id),
  );
  return {
    focusedNodeIds: model.nodes.filter((entry) => focusedNodeSet.has(entry.id)).map((e) => e.id),
    dimmedNodeIds: model.nodes.filter((entry) => !focusedNodeSet.has(entry.id)).map((e) => e.id),
    focusedEdgeIds: model.edges.filter((edge) => focusedEdgeSet.has(edge.id)).map((e) => e.id),
    dimmedEdgeIds: model.edges.filter((edge) => !focusedEdgeSet.has(edge.id)).map((e) => e.id),
    focusGroupId: innermost,
    focusedPath: [...selected.ancestorGroupIds],
  };
}

function directSubflowTarget(
  node: WorkflowInlineNode,
): Pick<WorkflowInlineSelection, 'openWorkflowId' | 'openVersionId' | 'subflowId'> | null {
  if (node.node.type !== 'subflow') {
    return null;
  }
  return {
    openWorkflowId: node.node.workflowId,
    ...(node.subflow?.versionId === undefined && node.node.versionId === undefined
      ? {}
      : { openVersionId: node.subflow?.versionId ?? node.node.versionId }),
    subflowId: node.id,
  };
}

function containingSubflowTarget(
  model: Pick<WorkflowInlineModel, 'groups' | 'nodes'>,
  node: WorkflowInlineNode,
): Pick<
  WorkflowInlineSelection,
  'openWorkflowId' | 'openVersionId' | 'subflowId' | 'subflowName'
> | null {
  const groupId = node.ancestorGroupIds[node.ancestorGroupIds.length - 1];
  if (groupId === undefined) {
    return null;
  }
  const group = model.groups.find((entry) => entry.id === groupId);
  if (group === undefined) {
    return null;
  }
  const groupNode = model.nodes.find((entry) => entry.id === groupId);
  if (group.workflowId === undefined) {
    return null;
  }
  return {
    openWorkflowId: group.workflowId,
    ...(groupNode?.subflow?.versionId === undefined
      ? {}
      : { openVersionId: groupNode.subflow.versionId }),
    subflowId: group.id,
    ...(group.workflowName === undefined ? {} : { subflowName: group.workflowName }),
  };
}

export function resolveWorkflowInlineEdgeSelection(
  model: Pick<WorkflowInlineModel, 'edges' | 'groups' | 'nodes'>,
  selectedEdgeId: string | null | undefined,
): WorkflowInlineEdgeSelection | null {
  if (selectedEdgeId === null || selectedEdgeId === undefined) {
    return null;
  }
  const edge = model.edges.find((entry) => entry.id === selectedEdgeId);
  if (edge === undefined) {
    return null;
  }
  const group = model.groups.find((entry) => entry.id === edge.containingGroupId);
  if (group === undefined) {
    return {
      edge,
      readOnly: false,
      openWorkflowId: null,
      subflowId: null,
    };
  }
  const groupNode = model.nodes.find((entry) => entry.id === group.id);
  const groupName = group.workflowName ?? workflowNodeLabel(group.node);
  return {
    edge,
    readOnly: true,
    openWorkflowId: group.kind === 'subflow' ? (group.workflowId ?? null) : null,
    ...(groupNode?.subflow?.versionId === undefined
      ? {}
      : { openVersionId: groupNode.subflow.versionId }),
    subflowId: group.id,
    subflowName: groupName,
  };
}

export function resolveWorkflowInlineSelection(
  model: Pick<WorkflowInlineModel, 'groups' | 'nodes'>,
  selectedNodeId: string | null | undefined,
): WorkflowInlineSelection | null {
  if (selectedNodeId === null || selectedNodeId === undefined) {
    return null;
  }
  const node = model.nodes.find((entry) => entry.id === selectedNodeId);
  if (node === undefined) {
    return null;
  }
  const isGroup = node.subflow?.state === 'expanded' || node.container?.state === 'expanded';
  const direct = directSubflowTarget(node);
  const contained = direct === null ? containingSubflowTarget(model, node) : null;
  const target = direct ?? contained;
  const group = model.groups.find((entry) => entry.id === node.containingGroupId);
  const groupName = group === undefined ? undefined : workflowNodeLabel(group.node);
  const subflowName =
    direct !== null
      ? node.subflow?.workflowName
      : (contained?.subflowName ?? group?.workflowName ?? groupName);
  return {
    node,
    isGroup,
    readOnly: node.readOnly,
    openWorkflowId: target?.openWorkflowId ?? null,
    ...(target?.openVersionId === undefined ? {} : { openVersionId: target.openVersionId }),
    subflowId:
      target?.subflowId ?? (node.containingGroupId === null ? null : node.containingGroupId),
    ...(subflowName === undefined ? {} : { subflowName }),
  };
}
