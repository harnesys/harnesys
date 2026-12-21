import type { WorkflowGraph, WorkflowSpec, WorkflowStep } from '@harnesys/contracts';
import {
  findWorkflowNode,
  graphAtDrillPath,
  type WorkflowDrillStep,
  type WorkflowNodeOverlay,
  workflowNodeLabel,
} from '@/features/workflows/common';
import { foreachItemsForPaths, type RunForeachItem } from '../model/run-items';
import { foreachProgressForPaths, type RunGraphOverlayResult } from '../model/run-overlays';
import type { RunGraphScope } from '../model/run-paths';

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

export function isDrillableSelected(graph: WorkflowGraph, selectedNodeId: string | null): boolean {
  const node = graph.nodes.find((entry) => entry.id === selectedNodeId);
  if (node === undefined) {
    return false;
  }
  return node.type === 'parallel' || node.type === 'foreach' || node.type === 'loop';
}
