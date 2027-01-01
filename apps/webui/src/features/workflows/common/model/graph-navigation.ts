import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import { drillTargetsForNode, isWorkflowBodyContainer } from './graph-drill';
import type { WorkflowDrillStep } from './graph-types';
import { resolveWorkflowSubflowSource } from './inline-subflow-sources';
import type { WorkflowSubflowCatalog } from './inline-subflow-types';

export interface WorkflowNodeNavigation {
  kind: 'subflow' | 'container' | 'select';
  workflowId: string;
  versionId?: string;
  drillPath: WorkflowDrillStep[];
}

export function resolveWorkflowNodeNavigation(input: {
  graph: WorkflowGraph;
  workflowId: string;
  baseDrillPath?: readonly WorkflowDrillStep[];
  catalog?: WorkflowSubflowCatalog;
  nodeId: string;
  inlinePath: readonly string[];
}): WorkflowNodeNavigation | null {
  let graph = input.graph;
  let workflowId = input.workflowId;
  const drillPath = [...(input.baseDrillPath ?? [])];
  let index = 0;
  while (index < input.inlinePath.length) {
    const segment = input.inlinePath[index];
    if (segment === undefined) {
      return null;
    }
    const node = graph.nodes.find((entry) => entry.id === segment);
    if (node === undefined) {
      return null;
    }
    if (node.type === 'subflow') {
      const source = resolveWorkflowSubflowSource(input.catalog, node.workflowId, node.versionId);
      if (source?.spec === null || source?.spec === undefined) {
        return null;
      }
      workflowId = node.workflowId;
      drillPath.length = 0;
      graph = source.spec.graph;
      index += 1;
      continue;
    }
    if (node.type === 'loop' || node.type === 'foreach') {
      drillPath.push({ nodeId: node.id });
      graph = node.body;
      index += 1;
      continue;
    }
    if (node.type === 'parallel') {
      const branchId = input.inlinePath[index + 1];
      const branch = node.branches.find((entry) => entry.id === branchId);
      if (branch === undefined) {
        return null;
      }
      drillPath.push({ nodeId: node.id, branchId: branch.id });
      graph = branch.graph;
      index += 2;
      continue;
    }
    return null;
  }
  const target: WorkflowNode | undefined = graph.nodes.find((entry) => entry.id === input.nodeId);
  if (target === undefined) {
    return null;
  }
  if (target.type === 'subflow') {
    const source = resolveWorkflowSubflowSource(input.catalog, target.workflowId, target.versionId);
    return {
      kind: 'subflow',
      workflowId: target.workflowId,
      ...(source?.versionId === undefined && target.versionId === undefined
        ? {}
        : { versionId: source?.versionId ?? target.versionId }),
      drillPath: [],
    };
  }
  if (isWorkflowBodyContainer(target)) {
    const first = drillTargetsForNode(target)[0];
    if (first === undefined) {
      return { kind: 'select', workflowId, drillPath };
    }
    return {
      kind: 'container',
      workflowId,
      drillPath: [...drillPath, first.step],
    };
  }
  return { kind: 'select', workflowId, drillPath };
}
