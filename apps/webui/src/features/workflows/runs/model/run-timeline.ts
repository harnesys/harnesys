import type {
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowSpec,
  WorkflowStep,
  WorkflowStepStatus,
} from '@harnesys/contracts';
import { isWorkflowBodyContainer, type WorkflowDrillStep } from '../../common';
import { drillPathKey, workflowNodeLabel } from '../../common/model/graph-drill';
import {
  buildDecisionTimelineSummary,
  type DecisionTimelineSummary,
  parseDecisionOutput,
} from './run-decision';
import { parseRunPathKey } from './run-paths';

export interface RunTimelineEntry {
  stepId: string;
  pathKey: string;
  nodeId: string;
  nodeType: WorkflowNodeType;
  label: string;
  status: WorkflowStepStatus;
  attempt: number;
  startedAt: string | null;
  settledAt: string | null;
  durationMs: number | null;
  errorMessage: string | null;
  childWorkflowRunId: string | null;
  depth: number;
  isContainer: boolean;
  decisionSummary: DecisionTimelineSummary | null;
}

export interface RunTimelineTarget {
  drillPath: WorkflowDrillStep[];
  itemIndexes: Record<string, number>;
  nodeId: string;
}

function collectGraphNodes(graph: WorkflowGraph, nodes: Map<string, WorkflowNode>): void {
  for (const node of graph.nodes) {
    nodes.set(node.id, node);
    if (node.type === 'parallel') {
      for (const branch of node.branches) {
        collectGraphNodes(branch.graph, nodes);
      }
    } else if (node.type === 'foreach' || node.type === 'loop') {
      collectGraphNodes(node.body, nodes);
    }
  }
}

function decisionSummaryOf(
  node: WorkflowNode | undefined,
  output: unknown,
): DecisionTimelineSummary | null {
  if (node?.type !== 'decision') {
    return null;
  }
  const parsed = parseDecisionOutput(output);
  if (parsed.state !== 'ok') {
    return null;
  }
  return buildDecisionTimelineSummary(node, parsed.output);
}

function durationOf(step: WorkflowStep, now: number): number | null {
  if (step.startedAt === null || step.startedAt === undefined) {
    return null;
  }
  const start = Date.parse(step.startedAt);
  if (Number.isNaN(start)) {
    return null;
  }
  const end =
    step.settledAt === null || step.settledAt === undefined ? now : Date.parse(step.settledAt);
  if (Number.isNaN(end)) {
    return null;
  }
  return Math.max(0, end - start);
}

function childRunIdOf(step: WorkflowStep): string | null {
  const attempts = step.attempts ?? [];
  for (let index = attempts.length - 1; index >= 0; index -= 1) {
    const childRunId = attempts[index]?.childWorkflowRunId;
    if (childRunId !== null && childRunId !== undefined && childRunId.length > 0) {
      return childRunId;
    }
  }
  return null;
}

/** Builds a chronological, flat execution log of every step in the run. */
export function buildRunTimeline(
  spec: WorkflowSpec,
  steps: readonly WorkflowStep[],
  now: number,
): RunTimelineEntry[] {
  const nodes = new Map<string, WorkflowNode>();
  collectGraphNodes(spec.graph, nodes);
  const entries: RunTimelineEntry[] = steps.map((step) => {
    const pathSegments = parseRunPathKey(step.pathKey);
    const lastSegment = pathSegments[pathSegments.length - 1];
    const node = nodes.get(step.nodeId);
    return {
      stepId: step.id,
      pathKey: step.pathKey,
      nodeId: step.nodeId,
      nodeType: step.nodeType,
      label: node === undefined ? step.nodeId : workflowNodeLabel(node),
      status: step.status,
      attempt: step.currentAttempt,
      startedAt: step.startedAt ?? null,
      settledAt: step.settledAt ?? null,
      durationMs: durationOf(step, now),
      errorMessage: step.error?.message ?? null,
      childWorkflowRunId: childRunIdOf(step),
      depth: pathSegments.length,
      isContainer:
        isContainerType(lastSegment?.nodeType ?? step.nodeType) &&
        lastSegment?.nodeId === step.nodeId,
      decisionSummary: decisionSummaryOf(node, step.output),
    };
  });
  return entries.sort((left, right) => {
    const leftTime =
      left.startedAt === null ? Number.POSITIVE_INFINITY : Date.parse(left.startedAt);
    const rightTime =
      right.startedAt === null ? Number.POSITIVE_INFINITY : Date.parse(right.startedAt);
    const leftKey = Number.isNaN(leftTime) ? Number.POSITIVE_INFINITY : leftTime;
    const rightKey = Number.isNaN(rightTime) ? Number.POSITIVE_INFINITY : rightTime;
    if (leftKey !== rightKey) {
      return leftKey - rightKey;
    }
    return left.pathKey.localeCompare(right.pathKey) || left.stepId.localeCompare(right.stepId);
  });
}

function isContainerType(type: WorkflowNodeType): boolean {
  return type === 'foreach' || type === 'loop' || type === 'parallel';
}

function nodeInGraph(graph: WorkflowGraph, nodeId: string): WorkflowNode | undefined {
  return graph.nodes.find((node) => node.id === nodeId);
}

/** Resolves the graph drill path, foreach item index and node for a timeline row. */
export function resolveRunTimelineTarget(
  rootGraph: WorkflowGraph,
  pathKey: string,
): RunTimelineTarget | null {
  const segments = parseRunPathKey(pathKey);
  let graph = rootGraph;
  const drillPath: WorkflowDrillStep[] = [];
  const itemIndexes: Record<string, number> = {};
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment === undefined) {
      continue;
    }
    if (segment.kind === 'branch' || segment.kind === 'unknown' || segment.nodeId === undefined) {
      continue;
    }
    const node = nodeInGraph(graph, segment.nodeId);
    if (node === undefined) {
      return null;
    }
    const hasMore = index < segments.length - 1;
    if (!hasMore) {
      return { drillPath, itemIndexes, nodeId: node.id };
    }
    if (!isWorkflowBodyContainer(node)) {
      return null;
    }
    if (node.type === 'parallel') {
      const next = segments[index + 1];
      const branchId = next?.kind === 'branch' ? next.branchId : node.branches[0]?.id;
      if (branchId === undefined) {
        return null;
      }
      const branch = node.branches.find((entry) => entry.id === branchId);
      if (branch === undefined) {
        return null;
      }
      drillPath.push({ nodeId: node.id, branchId });
      graph = branch.graph;
      if (next?.kind === 'branch') {
        index += 1;
      }
      continue;
    }
    drillPath.push({ nodeId: node.id });
    if (segment.index !== undefined) {
      itemIndexes[drillPathKey(drillPath)] = segment.index;
    }
    graph = node.body;
  }
  return null;
}
