import type {
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowStep,
  WorkflowStepStatus,
} from '@harnesys/contracts';
import type { WorkflowCanvasEdgeOverlay } from '../../common/model/graph-canvas';
import type { WorkflowNodeOverlay } from '../../common/model/graph-types';
import {
  workflowForeachOverlay,
  workflowNodeOverlayFromStep,
  workflowStepDurationMs,
} from '../../common/model/step-overlay';
import {
  summarizeForeachStatuses,
  type WorkflowForeachSummary,
} from '../../common/model/step-status';
import {
  collectContainerPaths,
  collectRunNodeInstances,
  type RunGraphScope,
  type RunNodeInstance,
  runNodeSegment,
} from './run-paths';

export interface RunNodeMatch {
  instances: RunNodeInstance[];
  steps: WorkflowStep[];
}

export interface RunGraphOverlayResult {
  overlays: Record<string, WorkflowNodeOverlay>;
  edgeOverlays: Record<string, WorkflowCanvasEdgeOverlay>;
  matches: Record<string, RunNodeMatch>;
}

export interface BuildRunOverlaysInput {
  graph: WorkflowGraph;
  scope: RunGraphScope;
  steps: readonly WorkflowStep[];
  now?: number;
  lockedNodeIds?: readonly string[];
  lockedEdgeIds?: readonly string[];
}

function maxAttempt(steps: readonly WorkflowStep[]): number | undefined {
  let max = 0;
  for (const step of steps) {
    max = Math.max(max, step.currentAttempt);
  }
  return max > 0 ? max : undefined;
}

function firstError(steps: readonly WorkflowStep[]): string | undefined {
  for (const step of steps) {
    const message =
      step.error?.message ?? step.attempts?.find((attempt) => attempt.error)?.error?.message;
    if (message !== undefined && message.length > 0) {
      return message;
    }
  }
  return undefined;
}

function totalDuration(steps: readonly WorkflowStep[], now: number): number | null {
  let total = 0;
  let found = false;
  for (const step of steps) {
    const duration = workflowStepDurationMs(step.startedAt, step.settledAt, now);
    if (duration !== null) {
      total += duration;
      found = true;
    }
  }
  return found ? total : null;
}

function aggregateOverlay(steps: readonly WorkflowStep[], now: number): WorkflowNodeOverlay {
  const summary = summarizeForeachStatuses(steps.map((step) => step.status));
  const overlay: WorkflowNodeOverlay = {
    status: summary.status,
    durationMs: totalDuration(steps, now),
  };
  const attempt = maxAttempt(steps);
  if (attempt !== undefined) {
    overlay.attempt = attempt;
  }
  const error = firstError(steps);
  if (error !== undefined) {
    overlay.errorMessage = error;
  }
  return overlay;
}

function exactOverlay(
  step: WorkflowStep,
  now: number,
  lockedReason: string | undefined,
): WorkflowNodeOverlay {
  const overlay = workflowNodeOverlayFromStep(step, { now });
  if (lockedReason !== undefined) {
    overlay.locked = true;
    overlay.lockedReason = lockedReason;
  }
  return overlay;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function foreachProgressForPaths(
  containerPaths: readonly string[],
  steps: readonly WorkflowStep[],
  parentStatus?: WorkflowStepStatus,
): WorkflowForeachSummary | null {
  const itemStatuses = new Map<number, WorkflowStep[]>();
  for (const containerPath of containerPaths) {
    const pattern = new RegExp(`^${escapeRegExp(containerPath)}\\[(\\d+)\\](?:/|$)`);
    for (const step of steps) {
      const match = pattern.exec(step.pathKey);
      if (match === null) {
        continue;
      }
      const index = Number.parseInt(match[1] ?? '', 10);
      if (!Number.isInteger(index) || index < 0) {
        continue;
      }
      const list = itemStatuses.get(index) ?? [];
      list.push(step);
      itemStatuses.set(index, list);
      // Group descendants per logical foreach/loop item index.
    }
  }
  if (itemStatuses.size === 0) {
    return null;
  }
  let maxIndex = 0;
  for (const index of itemStatuses.keys()) {
    maxIndex = Math.max(maxIndex, index);
  }
  const total = maxIndex + 1;
  const statuses: (WorkflowStepStatus | undefined)[] = new Array(total).fill(undefined);
  for (const [index, containerSteps] of itemStatuses) {
    const directPath = containerPaths[0] === undefined ? null : `${containerPaths[0]}[${index}]`;
    const direct =
      directPath === null ? undefined : steps.find((step) => step.pathKey === directPath);
    statuses[index] =
      direct?.status ?? summarizeForeachStatuses(containerSteps.map((step) => step.status)).status;
  }
  return summarizeForeachStatuses(statuses, total, parentStatus);
}

function attachContainerProgress(
  node: WorkflowNode,
  overlay: WorkflowNodeOverlay,
  containerPaths: readonly string[],
  steps: readonly WorkflowStep[],
  parentStatus: WorkflowStepStatus | undefined,
): void {
  if (node.type !== 'foreach' && node.type !== 'loop') {
    return;
  }
  const summary = foreachProgressForPaths(containerPaths, steps, parentStatus);
  if (summary === null || summary.total === 0) {
    return;
  }
  overlay.progress = {
    done: summary.done,
    total: summary.total,
    failed: summary.counts.failed,
    running: summary.counts.running,
    status: summary.status,
  };
  if (overlay.status === undefined) {
    overlay.status = summary.status;
  }
}

interface NodeOverlayContext {
  node: WorkflowNode;
  instances: readonly RunNodeInstance[];
  existingSteps: readonly WorkflowStep[];
  scope: RunGraphScope;
  steps: readonly WorkflowStep[];
  now: number;
  lockedReasons: Readonly<Record<string, string>>;
}

function nodeOverlay(context: NodeOverlayContext): WorkflowNodeOverlay | undefined {
  const { node, instances, existingSteps, scope, steps, now, lockedReasons } = context;
  if (existingSteps.length === 0) {
    return undefined;
  }
  const lockedReason = lockedReasons[node.id];
  let overlay: WorkflowNodeOverlay;
  if (existingSteps.length === 1 && existingSteps[0] !== undefined) {
    overlay = exactOverlay(existingSteps[0], now, lockedReason);
  } else {
    overlay = aggregateOverlay(existingSteps, now);
    if (lockedReason !== undefined) {
      overlay.locked = true;
      overlay.lockedReason = lockedReason;
    }
  }
  if (node.type === 'foreach' || node.type === 'loop') {
    const paths = collectContainerPaths(steps, scope, node);
    const fallbackPaths = instances.map((instance) => instance.pathKey);
    attachContainerProgress(
      node,
      overlay,
      paths.length > 0 ? paths : fallbackPaths,
      steps,
      overlay.status,
    );
  }
  return overlay;
}

function edgeOverlay(
  edge: WorkflowEdge,
  sourceStatus: WorkflowStepStatus | undefined,
  lockedEdgeIds: ReadonlySet<string>,
  lockedNodeIds: ReadonlySet<string>,
): WorkflowCanvasEdgeOverlay {
  const overlay: WorkflowCanvasEdgeOverlay = {};
  const sourceRunning = sourceStatus === 'running';
  const errorActive =
    edge.fromHandle === 'error' && (sourceStatus === 'failed' || sourceStatus === 'indeterminate');
  if (sourceRunning || errorActive) {
    overlay.active = true;
  }
  if (sourceStatus === 'ok' && edge.fromHandle !== 'error') {
    overlay.status = 'ok';
  } else if (errorActive) {
    overlay.status = 'failed';
  } else if (sourceRunning) {
    overlay.status = 'running';
  }
  if (lockedEdgeIds.has(edge.id) || lockedNodeIds.has(edge.from) || lockedNodeIds.has(edge.to)) {
    overlay.locked = true;
  }
  return overlay;
}

export function buildRunGraphOverlays(input: BuildRunOverlaysInput): RunGraphOverlayResult {
  const now = input.now ?? Date.now();
  const overlays: Record<string, WorkflowNodeOverlay> = {};
  const matches: Record<string, RunNodeMatch> = {};
  const lockedReasons: Record<string, string> = {};
  const lockedNodeIds = new Set(input.lockedNodeIds ?? []);
  const lockedEdgeIds = new Set(input.lockedEdgeIds ?? []);
  for (const nodeId of lockedNodeIds) {
    lockedReasons[nodeId] = 'Started or completed step; locked for amendments.';
  }
  for (const node of input.graph.nodes) {
    const instances = collectRunNodeInstances(input.steps, input.scope, node);
    const existing = instances
      .map((instance) => instance.step)
      .filter((step): step is WorkflowStep => step !== null);
    matches[node.id] = { instances, steps: existing };
    const overlay = nodeOverlay({
      node,
      instances,
      existingSteps: existing,
      scope: input.scope,
      steps: input.steps,
      now,
      lockedReasons,
    });
    if (overlay !== undefined) {
      overlays[node.id] = overlay;
    }
  }
  const edgeOverlays: Record<string, WorkflowCanvasEdgeOverlay> = {};
  for (const edge of input.graph.edges) {
    const sourceStatus = overlays[edge.from]?.status;
    edgeOverlays[edge.id] = edgeOverlay(edge, sourceStatus, lockedEdgeIds, lockedNodeIds);
  }
  return { overlays, edgeOverlays, matches };
}

/** For containers, maps own status + progress into a compact overlay for header/list use. */
export function containerOverlaySummary(
  node: WorkflowNode,
  match: RunNodeMatch | undefined,
  now: number,
): WorkflowNodeOverlay | undefined {
  if (match === undefined || match.steps.length === 0) {
    return undefined;
  }
  if (node.type !== 'foreach' && node.type !== 'loop') {
    return match.steps.length === 1 && match.steps[0] !== undefined
      ? workflowNodeOverlayFromStep(match.steps[0], { now })
      : aggregateOverlay(match.steps, now);
  }
  const own = match.steps[0];
  const status = own?.status;
  return workflowForeachOverlay(
    match.steps.map((step) => step.status),
    match.steps.length,
    status,
  );
}

export function nodeStepLabel(node: WorkflowNode): string {
  return `${runNodeSegment(node)} (${node.id})`;
}
