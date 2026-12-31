import {
  validateWorkflowSpec,
  type WorkflowGraph,
  type WorkflowSpec,
  type WorkflowValidationIssue,
} from '@harnesys/contracts';
import {
  graphAtDrillPath,
  type WorkflowCanvasIssueInput,
  type WorkflowDrillStep,
} from '@/features/workflows/common';

export interface WorkflowValidationSummary {
  issues: WorkflowValidationIssue[];
  canvasIssues: WorkflowCanvasIssueInput[];
  errors: number;
  warnings: number;
}

export interface WorkflowValidationIssueLocation {
  nodeId?: string;
  drillPath: WorkflowDrillStep[];
}

interface IssueLocationInput {
  path?: readonly (string | number)[];
  nodeId?: string;
  drillPath?: readonly WorkflowDrillStep[];
}

function graphPathLocation(
  spec: WorkflowSpec,
  path: readonly (string | number)[],
): WorkflowValidationIssueLocation | null {
  let cursor = 0;
  if (path[0] === 'spec' && path[1] === 'graph') {
    cursor = 2;
  } else if (path[0] === 'graph') {
    cursor = 1;
  } else {
    return null;
  }
  let graph = spec.graph;
  const drillPath: WorkflowDrillStep[] = [];
  let nodeId: string | undefined;
  while (cursor < path.length) {
    const segment = path[cursor];
    if (segment !== 'nodes') {
      break;
    }
    const nodeIndex = path[cursor + 1];
    if (typeof nodeIndex !== 'number') {
      break;
    }
    const node = graph.nodes[nodeIndex];
    if (node === undefined) {
      return null;
    }
    nodeId = node.id;
    cursor += 2;
    const next = path[cursor];
    if (next === 'body' && (node.type === 'foreach' || node.type === 'loop')) {
      drillPath.push({ nodeId: node.id });
      graph = node.body;
      nodeId = undefined;
      cursor += 1;
      continue;
    }
    if (
      next === 'branches' &&
      node.type === 'parallel' &&
      typeof path[cursor + 1] === 'number' &&
      path[cursor + 2] === 'graph'
    ) {
      const branch = node.branches[path[cursor + 1] as number];
      if (branch === undefined) {
        return null;
      }
      drillPath.push({ nodeId: node.id, branchId: branch.id });
      graph = branch.graph;
      nodeId = undefined;
      cursor += 3;
      continue;
    }
    break;
  }
  return {
    drillPath,
    ...(nodeId === undefined ? {} : { nodeId }),
  };
}

function findNodeDrillPath(
  graph: WorkflowGraph,
  nodeId: string,
  drillPath: WorkflowDrillStep[] = [],
): WorkflowDrillStep[] | null {
  if (graph.nodes.some((node) => node.id === nodeId)) {
    return drillPath;
  }
  for (const node of graph.nodes) {
    if (node.type === 'foreach' || node.type === 'loop') {
      const found = findNodeDrillPath(node.body, nodeId, [...drillPath, { nodeId: node.id }]);
      if (found !== null) {
        return found;
      }
    } else if (node.type === 'parallel') {
      for (const branch of node.branches) {
        const found = findNodeDrillPath(branch.graph, nodeId, [
          ...drillPath,
          { nodeId: node.id, branchId: branch.id },
        ]);
        if (found !== null) {
          return found;
        }
      }
    }
  }
  return null;
}

export function resolveWorkflowValidationIssueLocation(
  spec: WorkflowSpec,
  issue: IssueLocationInput,
): WorkflowValidationIssueLocation | null {
  if (issue.drillPath !== undefined && issue.nodeId !== undefined) {
    const graph = graphAtDrillPath(spec.graph, issue.drillPath);
    if (graph?.nodes.some((node) => node.id === issue.nodeId)) {
      return { nodeId: issue.nodeId, drillPath: [...issue.drillPath] };
    }
  }
  const path = issue.path ?? [];
  const byPath = path.length > 0 ? graphPathLocation(spec, path) : null;
  if (byPath !== null && (byPath.nodeId !== undefined || byPath.drillPath.length > 0)) {
    return byPath;
  }
  if (issue.nodeId !== undefined) {
    const drillPath = findNodeDrillPath(spec.graph, issue.nodeId);
    if (drillPath !== null) {
      return { nodeId: issue.nodeId, drillPath };
    }
  }
  return byPath;
}

function sameDrillStep(left: WorkflowDrillStep, right: WorkflowDrillStep): boolean {
  return (
    left.nodeId === right.nodeId && (left.branchId ?? undefined) === (right.branchId ?? undefined)
  );
}

function isDrillPathPrefix(
  prefix: readonly WorkflowDrillStep[],
  full: readonly WorkflowDrillStep[],
): boolean {
  if (prefix.length > full.length) {
    return false;
  }
  return prefix.every((step, index) => {
    const target = full[index];
    return target !== undefined && sameDrillStep(step, target);
  });
}

/** Maps issues in nested graphs to their nearest visible ancestor node for the current canvas. */
export function scopeWorkflowIssuesToGraph(
  spec: WorkflowSpec,
  issues: readonly WorkflowCanvasIssueInput[],
  drillPath: readonly WorkflowDrillStep[],
  graph: WorkflowGraph,
): WorkflowCanvasIssueInput[] {
  const visibleIds = new Set(graph.nodes.map((node) => node.id));
  const scoped: WorkflowCanvasIssueInput[] = [];
  for (const issue of issues) {
    const location = resolveWorkflowValidationIssueLocation(spec, issue);
    if (location === null) {
      if (issue.nodeId !== undefined && visibleIds.has(issue.nodeId)) {
        scoped.push(issue);
      }
      continue;
    }
    if (!isDrillPathPrefix(drillPath, location.drillPath)) {
      continue;
    }
    if (location.drillPath.length === drillPath.length) {
      if (location.nodeId !== undefined && visibleIds.has(location.nodeId)) {
        scoped.push(
          issue.nodeId === location.nodeId ? issue : { ...issue, nodeId: location.nodeId },
        );
      }
      continue;
    }
    const child = location.drillPath[drillPath.length];
    if (child !== undefined && visibleIds.has(child.nodeId)) {
      scoped.push(issue.nodeId === child.nodeId ? issue : { ...issue, nodeId: child.nodeId });
    }
  }
  return scoped;
}

function nodeIdFromPath(spec: WorkflowSpec, issue: WorkflowValidationIssue): string | undefined {
  if (issue.nodeId !== undefined) {
    return issue.nodeId;
  }
  return resolveWorkflowValidationIssueLocation(spec, issue)?.nodeId;
}

export function mapValidationIssuesToCanvas(
  spec: WorkflowSpec,
  issues: readonly WorkflowValidationIssue[],
): WorkflowCanvasIssueInput[] {
  return issues.map((issue) => {
    const nodeId = nodeIdFromPath(spec, issue);
    return {
      message: issue.message,
      severity: issue.severity,
      ...(nodeId === undefined ? {} : { nodeId }),
      ...(issue.path.length > 0 ? { path: issue.path } : {}),
    };
  });
}

export function localWorkflowValidation(spec: WorkflowSpec): WorkflowValidationIssue[] {
  return validateWorkflowSpec(spec).issues;
}

export function summarizeWorkflowValidation(
  spec: WorkflowSpec,
  issues: readonly WorkflowValidationIssue[],
): WorkflowValidationSummary {
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  return {
    issues: [...issues],
    canvasIssues: mapValidationIssuesToCanvas(spec, issues),
    errors,
    warnings: issues.length - errors,
  };
}
