import type { WorkflowGraph, WorkflowSpec, WorkflowStep } from '@harnesys/contracts';
import {
  findWorkflowNode,
  graphAtDrillPath,
  type WorkflowDrillStep,
  type WorkflowNodeOverlay,
  workflowNodeLabel,
} from '@/features/workflows/common';
import type { RunActiveNode } from '../model/run-active-node';
import { foreachItemsForPaths, type RunForeachItem } from '../model/run-items';
import { foreachProgressForPaths, type RunGraphOverlayResult } from '../model/run-overlays';
import { parseRunPathKey, type RunGraphScope } from '../model/run-paths';

export interface ContainerView {
  items: RunForeachItem[];
  selectedItem: RunForeachItem | null;
  progress: { done: number; total: number; failed: number; running: number } | null;
  title: string;
}

export function resolveContainerView(
  spec: WorkflowSpec,
  scope: RunGraphScope,
  drillPath: readonly WorkflowDrillStep[],
  steps: readonly WorkflowStep[],
  now: number,
): ContainerView {
  const container = scope.container;
  if (container === null) {
    return { items: [], selectedItem: null, progress: null, title: 'Items' };
  }
  const paths = [container.path];
  const items = foreachItemsForPaths(paths, steps, now);
  const selectedIndex = container.selectedIndex;
  const selectedItem =
    selectedIndex === null ? null : (items.find((item) => item.index === selectedIndex) ?? null);
  const summary = foreachProgressForPaths(paths, steps);
  const progress =
    summary === null
      ? null
      : {
          done: summary.done,
          total: summary.total,
          failed: summary.counts.failed,
          running: summary.counts.running,
        };
  const parent = graphAtDrillPath(spec.graph, drillPath.slice(0, -1));
  const node = parent === null ? null : findWorkflowNode(parent, container.nodeId);
  return {
    items,
    selectedItem,
    progress,
    title: node === null ? container.nodeId : workflowNodeLabel(node),
  };
}

export function selectedNodeOverlay(
  overlays: RunGraphOverlayResult,
  selectedNodeId: string | null,
): WorkflowNodeOverlay | undefined {
  return selectedNodeId === null ? undefined : overlays.overlays[selectedNodeId];
}

export function activeNodeFromLiveSteps(
  graph: WorkflowGraph,
  steps: readonly WorkflowStep[],
): RunActiveNode | null {
  for (const status of ['running', 'waiting', 'waiting_capacity'] as const) {
    const matching = steps.filter((step) => step.status === status);
    if (matching.length === 0) {
      continue;
    }
    const ordered = [...matching].sort((left, right) =>
      (right.startedAt ?? '').localeCompare(left.startedAt ?? ''),
    );
    for (const step of ordered) {
      const segments = parseRunPathKey(step.pathKey);
      for (let index = segments.length - 1; index >= 0; index -= 1) {
        const nodeId = segments[index]?.nodeId;
        if (nodeId !== undefined && graph.nodes.some((node) => node.id === nodeId)) {
          return {
            nodeId,
            status: step.status,
            kind: status === 'running' ? 'running' : 'waiting',
          };
        }
      }
    }
  }
  return null;
}

export function isDrillableSelected(graph: WorkflowGraph, selectedNodeId: string | null): boolean {
  const node = graph.nodes.find((entry) => entry.id === selectedNodeId);
  if (node === undefined) {
    return false;
  }
  return node.type === 'parallel' || node.type === 'foreach' || node.type === 'loop';
}
