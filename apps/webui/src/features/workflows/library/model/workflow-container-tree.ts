import type { WorkflowNode, WorkflowNodeType, WorkflowSpec } from '@harnesys/contracts';
import type { WorkflowDrillStep } from '@/features/workflows/common';
import {
  drillTargetsForNode,
  isWorkflowBodyContainer,
  workflowNodeLabel,
} from '@/features/workflows/common';

export interface WorkflowContainerTreeRow {
  key: string;
  nodeId: string;
  label: string;
  nodeType: WorkflowNodeType;
  drillPath: WorkflowDrillStep[];
  children: WorkflowContainerTreeRow[];
}

function containerRowsOfGraph(
  graph: { nodes: readonly WorkflowNode[] },
  basePath: readonly WorkflowDrillStep[],
  keyPrefix: string,
): WorkflowContainerTreeRow[] {
  const rows: WorkflowContainerTreeRow[] = [];
  for (const node of graph.nodes) {
    if (!isWorkflowBodyContainer(node)) {
      continue;
    }
    const first = drillTargetsForNode(node)[0];
    if (first === undefined) {
      continue;
    }
    const key = `${keyPrefix}/drill:${node.id}${first.step.branchId === undefined ? '' : `@${first.step.branchId}`}`;
    const drillPath = [...basePath, first.step];
    let children: WorkflowContainerTreeRow[] = [];
    if (node.type === 'parallel') {
      children = node.branches.flatMap((branch) =>
        containerRowsOfGraph(
          branch.graph,
          [...basePath, { nodeId: node.id, branchId: branch.id }],
          `${key}/branch:${branch.id}`,
        ),
      );
    } else {
      children = containerRowsOfGraph(node.body, drillPath, key);
    }
    rows.push({
      key,
      nodeId: node.id,
      label: workflowNodeLabel(node),
      nodeType: node.type,
      drillPath,
      children,
    });
  }
  return rows;
}

export function buildWorkflowContainerRows(
  spec: WorkflowSpec | null | undefined,
  keyPrefix: string,
): WorkflowContainerTreeRow[] {
  if (spec === null || spec === undefined) {
    return [];
  }
  return containerRowsOfGraph(spec.graph, [], keyPrefix);
}
