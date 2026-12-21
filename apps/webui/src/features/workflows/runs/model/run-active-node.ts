import type {
  WorkflowGraph,
  WorkflowNode,
  WorkflowStep,
  WorkflowStepStatus,
} from '@harnesys/contracts';
import type { WorkflowNodeOverlay } from '../../common/model/graph-types';
import type { RunNodeMatch } from './run-overlays';
import { parseRunPathKey } from './run-paths';

/**
 * The node the live run is focused on right now.
 * `running` wins over `waiting`, which wins over the latest completed/started
 * step in the current drill scope. `start` is the fallback before any live
 * step matches the visible graph.
 */
export type RunActiveNodeKind = 'running' | 'waiting' | 'last' | 'start';

export interface RunActiveNode {
  nodeId: string;
  status: WorkflowStepStatus | undefined;
  kind: RunActiveNodeKind;
}

export interface PickRunActiveNodeInput {
  graph: WorkflowGraph;
  overlays: Readonly<Record<string, WorkflowNodeOverlay>>;
  matches?: Readonly<Record<string, RunNodeMatch>>;
}

const RUNNING: ReadonlySet<WorkflowStepStatus> = new Set(['running']);
const WAITING: ReadonlySet<WorkflowStepStatus> = new Set(['waiting', 'waiting_capacity']);

function stepTimestamp(step: WorkflowStep): number {
  const raw = step.settledAt ?? step.startedAt;
  if (raw === null || raw === undefined) {
    return Number.NEGATIVE_INFINITY;
  }
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

function latestTimestamp(match: RunNodeMatch | undefined): number {
  if (match === undefined) {
    return Number.NEGATIVE_INFINITY;
  }
  let latest = Number.NEGATIVE_INFINITY;
  for (const step of match.steps) {
    latest = Math.max(latest, stepTimestamp(step));
  }
  return latest;
}

function statusTiePriority(status: WorkflowStepStatus | undefined): number {
  if (status === 'failed' || status === 'indeterminate') {
    return 4;
  }
  if (status === 'running') {
    return 3;
  }
  if (status === 'waiting' || status === 'waiting_capacity') {
    return 2;
  }
  if (status === 'ok') {
    return 1;
  }
  return 0;
}

function pickByStatus(
  nodes: readonly WorkflowNode[],
  overlays: Readonly<Record<string, WorkflowNodeOverlay>>,
  matches: Readonly<Record<string, RunNodeMatch>> | undefined,
  statuses: ReadonlySet<WorkflowStepStatus>,
): WorkflowNode | null {
  let picked: { node: WorkflowNode; time: number } | null = null;
  for (const node of nodes) {
    const status = overlays[node.id]?.status;
    if (status === undefined || !statuses.has(status)) {
      continue;
    }
    const time = latestTimestamp(matches?.[node.id]);
    if (picked === null || time > picked.time) {
      picked = { node, time };
    }
  }
  return picked?.node ?? null;
}

export function pickRunActiveNode(input: PickRunActiveNodeInput): RunActiveNode | null {
  const { graph, overlays, matches } = input;
  if (graph.nodes.length === 0) {
    return null;
  }
  const running = pickByStatus(graph.nodes, overlays, matches, RUNNING);
  if (running !== null) {
    return { nodeId: running.id, status: 'running', kind: 'running' };
  }
  const waiting = pickByStatus(graph.nodes, overlays, matches, WAITING);
  if (waiting !== null) {
    return {
      nodeId: waiting.id,
      status: overlays[waiting.id]?.status,
      kind: 'waiting',
    };
  }
  let last: { node: WorkflowNode; time: number; status: WorkflowStepStatus | undefined } | null =
    null;
  for (const node of graph.nodes) {
    const overlay = overlays[node.id];
    const match = matches?.[node.id];
    const status = overlay?.status ?? match?.steps.at(-1)?.status;
    if (status === undefined) {
      continue;
    }
    const time = latestTimestamp(match);
    if (
      last === null ||
      time > last.time ||
      (time === last.time && statusTiePriority(status) > statusTiePriority(last.status))
    ) {
      last = { node, time, status };
    }
  }
  if (last !== null) {
    return { nodeId: last.node.id, status: last.status, kind: 'last' };
  }
  const start = graph.nodes.find((node) => node.type === 'start') ?? graph.nodes[0];
  if (start === undefined) {
    return null;
  }
  return { nodeId: start.id, status: undefined, kind: 'start' };
}

/**
 * Finds the innermost live running/waiting step that maps into the visible
 * graph. Reverse path lookup lets a drilled-in branch resolve its child node
 * while the root graph resolves the enclosing container.
 */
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

/** Resolves the highlighted/focused node for a live or finished run graph scope. */
export function resolveRunActiveNode(input: {
  graph: WorkflowGraph;
  overlays: Readonly<Record<string, WorkflowNodeOverlay>>;
  matches?: Readonly<Record<string, RunNodeMatch>>;
  steps: readonly WorkflowStep[];
}): RunActiveNode | null {
  const picked = pickRunActiveNode({
    graph: input.graph,
    overlays: input.overlays,
    ...(input.matches === undefined ? {} : { matches: input.matches }),
  });
  if (picked !== null && (picked.kind === 'running' || picked.kind === 'waiting')) {
    return picked;
  }
  return activeNodeFromLiveSteps(input.graph, input.steps) ?? picked;
}

/** Short label prefix for the active-node indicator/toolbar button. */
export function runActiveNodePrefix(active: RunActiveNode): string {
  if (active.kind === 'running' || active.status === 'running') {
    return 'Active';
  }
  if (
    active.kind === 'waiting' ||
    active.status === 'waiting' ||
    active.status === 'waiting_capacity'
  ) {
    return 'Waiting';
  }
  if (active.status === 'failed' || active.status === 'indeterminate') {
    return 'Failed';
  }
  if (active.status === 'queued') {
    return 'Queued';
  }
  if (active.kind === 'start' || active.status === undefined) {
    return 'Start';
  }
  return 'Last';
}
