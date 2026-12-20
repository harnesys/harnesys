import {
  validateWorkflowSpec,
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowSpec,
  type WorkflowStep,
  type WorkflowStepStatus,
  type WorkflowValidationIssue,
} from '@harnesys/contracts';

export interface AmendmentLocks {
  lockedNodeIds: string[];
  lockedEdgeIds: string[];
  lockedReasons: Record<string, string>;
  lockedSteps: AmendmentStepState[];
}

export interface AmendmentStepState {
  nodeId: string;
  pathKey?: string;
  status: WorkflowStepStatus;
  startedAt?: string | null;
  settledAt?: string | null;
  currentAttempt?: number;
}

export interface AmendmentValidationResult {
  valid: boolean;
  issues: WorkflowValidationIssue[];
}

interface IndexedNode {
  id: string;
  key: string;
  path: Array<string | number>;
  snapshot: string;
}

interface IndexedEdge {
  id: string;
  key: string;
  path: Array<string | number>;
  signature: string;
  edge: WorkflowEdge;
}

interface SpecIndex {
  nodesByKey: Map<string, IndexedNode>;
  nodesById: Map<string, IndexedNode[]>;
  edgesByKey: Map<string, IndexedEdge>;
}

function pathKey(path: readonly (string | number)[]): string {
  return path.map((segment) => String(segment)).join('\u0000');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
}

function indexGraph(
  graph: WorkflowGraph,
  scope: Array<string | number>,
  nodesByKey: Map<string, IndexedNode>,
  nodesById: Map<string, IndexedNode[]>,
  edgesByKey: Map<string, IndexedEdge>,
): void {
  for (const node of graph.nodes) {
    const path: Array<string | number> = [...scope, 'nodes', node.id];
    const entry: IndexedNode = {
      id: node.id,
      key: pathKey(path),
      path,
      snapshot: canonicalJson(node),
    };
    nodesByKey.set(entry.key, entry);
    const list = nodesById.get(node.id) ?? [];
    list.push(entry);
    nodesById.set(node.id, list);
  }
  for (const edge of graph.edges) {
    const path: Array<string | number> = [...scope, 'edges', edge.id];
    edgesByKey.set(pathKey(path), {
      id: edge.id,
      key: pathKey(path),
      path,
      signature: canonicalJson({
        from: edge.from,
        fromHandle: edge.fromHandle,
        to: edge.to,
      }),
      edge,
    });
  }
  for (const node of graph.nodes) {
    if (node.type === 'foreach' || node.type === 'loop') {
      indexGraph(
        node.body,
        [...scope, 'nodes', node.id, 'body'],
        nodesByKey,
        nodesById,
        edgesByKey,
      );
    } else if (node.type === 'parallel') {
      for (const branch of node.branches) {
        indexGraph(
          branch.graph,
          [...scope, 'nodes', node.id, 'branches', branch.id, 'graph'],
          nodesByKey,
          nodesById,
          edgesByKey,
        );
      }
    }
  }
}

function indexSpec(spec: WorkflowSpec): SpecIndex {
  const nodesByKey = new Map<string, IndexedNode>();
  const nodesById = new Map<string, IndexedNode[]>();
  const edgesByKey = new Map<string, IndexedEdge>();
  indexGraph(spec.graph, ['graph'], nodesByKey, nodesById, edgesByKey);
  return { nodesByKey, nodesById, edgesByKey };
}

/** Mirrors CORE amendment lock semantics: started/settled/attempted steps lock their node id. */
export function isAmendmentStepLocked(step: AmendmentStepState): boolean {
  if (step.startedAt !== undefined && step.startedAt !== null) {
    return true;
  }
  if (step.settledAt !== undefined && step.settledAt !== null) {
    return true;
  }
  if ((step.currentAttempt ?? 0) > 0) {
    return true;
  }
  return step.status !== 'queued' && step.status !== 'skipped';
}

function allStepEdges(graph: WorkflowGraph, out: WorkflowEdge[] = []): WorkflowEdge[] {
  for (const edge of graph.edges) {
    out.push(edge);
  }
  for (const node of graph.nodes) {
    if (node.type === 'foreach' || node.type === 'loop') {
      allStepEdges(node.body, out);
    } else if (node.type === 'parallel') {
      for (const branch of node.branches) {
        allStepEdges(branch.graph, out);
      }
    }
  }
  return out;
}

export function computeAmendmentLocks(
  spec: WorkflowSpec,
  steps: readonly WorkflowStep[],
): AmendmentLocks {
  const lockedReasons: Record<string, string> = {};
  const lockedNodeIds: string[] = [];
  const lockedSteps: AmendmentStepState[] = [];
  for (const step of steps) {
    if (!isAmendmentStepLocked(step)) {
      continue;
    }
    const state: AmendmentStepState = {
      nodeId: step.nodeId,
      pathKey: step.pathKey,
      status: step.status,
      startedAt: step.startedAt,
      settledAt: step.settledAt,
      currentAttempt: step.currentAttempt,
    };
    lockedSteps.push(state);
    if (!(step.nodeId in lockedReasons)) {
      lockedReasons[step.nodeId] = `Step ${step.pathKey} is ${step.status} and locked`;
      lockedNodeIds.push(step.nodeId);
    }
  }
  const lockedSet = new Set(lockedNodeIds);
  const lockedEdgeIds = allStepEdges(spec.graph)
    .filter((edge) => lockedSet.has(edge.from) || lockedSet.has(edge.to))
    .map((edge) => edge.id);
  return { lockedNodeIds, lockedEdgeIds, lockedReasons, lockedSteps };
}

function edgeTouchesLocked(edge: WorkflowEdge, locked: ReadonlySet<string>): boolean {
  return locked.has(edge.from) || locked.has(edge.to);
}

function appendIssue(
  issues: WorkflowValidationIssue[],
  seen: Set<string>,
  issue: WorkflowValidationIssue,
): void {
  const key = `${issue.code}:${pathKey(issue.path)}:${issue.message}`;
  if (seen.has(key)) {
    return;
  }
  seen.add(key);
  issues.push(issue);
}

function collectLockedNodeIssues(
  base: SpecIndex,
  derived: SpecIndex,
  stepsByNode: ReadonlyMap<string, AmendmentStepState>,
  issues: WorkflowValidationIssue[],
  seen: Set<string>,
): void {
  for (const [nodeId, step] of stepsByNode) {
    const stepLabel = step.pathKey ?? nodeId;
    for (const baseNode of base.nodesById.get(nodeId) ?? []) {
      const next = derived.nodesByKey.get(baseNode.key);
      if (next === undefined) {
        appendIssue(issues, seen, {
          path: baseNode.path,
          code: 'locked_node_changed',
          message: `step "${stepLabel}" is ${step.status} and locked; node "${nodeId}" cannot be removed or moved`,
          severity: 'error',
          nodeId,
        });
      } else if (next.snapshot !== baseNode.snapshot) {
        appendIssue(issues, seen, {
          path: next.path,
          code: 'locked_node_changed',
          message: `step "${stepLabel}" is ${step.status} and locked; node "${nodeId}" logic cannot be changed`,
          severity: 'error',
          nodeId,
        });
      }
    }
    for (const derivedNode of derived.nodesById.get(nodeId) ?? []) {
      if (!base.nodesByKey.has(derivedNode.key)) {
        appendIssue(issues, seen, {
          path: derivedNode.path,
          code: 'locked_node_changed',
          message: `step "${stepLabel}" is ${step.status} and locked; node "${nodeId}" cannot be added or moved`,
          severity: 'error',
          nodeId,
        });
      }
    }
  }
}

function collectLockedEdgeIssues(
  base: SpecIndex,
  derived: SpecIndex,
  locked: ReadonlySet<string>,
  issues: WorkflowValidationIssue[],
  seen: Set<string>,
): void {
  for (const baseEdge of base.edgesByKey.values()) {
    if (!edgeTouchesLocked(baseEdge.edge, locked)) {
      continue;
    }
    const lockedId = locked.has(baseEdge.edge.from) ? baseEdge.edge.from : baseEdge.edge.to;
    const next = derived.edgesByKey.get(baseEdge.key);
    if (next === undefined) {
      appendIssue(issues, seen, {
        path: baseEdge.path,
        code: 'locked_edge_changed',
        message: `edge "${baseEdge.id}" touches locked node "${lockedId}" and cannot be removed`,
        severity: 'error',
        nodeId: lockedId,
      });
    } else if (next.signature !== baseEdge.signature) {
      appendIssue(issues, seen, {
        path: next.path,
        code: 'locked_edge_changed',
        message: `edge "${baseEdge.id}" touches locked node "${lockedId}" and cannot be changed`,
        severity: 'error',
        nodeId: lockedId,
      });
    }
  }
  for (const derivedEdge of derived.edgesByKey.values()) {
    if (!edgeTouchesLocked(derivedEdge.edge, locked)) {
      continue;
    }
    const previous = base.edgesByKey.get(derivedEdge.key);
    if (previous === undefined || previous.signature !== derivedEdge.signature) {
      const lockedId = locked.has(derivedEdge.edge.from)
        ? derivedEdge.edge.from
        : derivedEdge.edge.to;
      appendIssue(issues, seen, {
        path: derivedEdge.path,
        code: 'locked_edge_changed',
        message: `edge "${derivedEdge.id}" touches locked node "${lockedId}" and cannot be added`,
        severity: 'error',
        nodeId: lockedId,
      });
    }
  }
}

/** Validates schema shape and that locked started/settled node and edge logic is untouched. */
export function validateAmendmentDraft(
  baseSpec: WorkflowSpec,
  derivedSpec: WorkflowSpec,
  locks: AmendmentLocks,
): AmendmentValidationResult {
  const schemaValidation = validateWorkflowSpec(derivedSpec);
  if (!schemaValidation.valid) {
    return { valid: false, issues: schemaValidation.issues };
  }
  const issues: WorkflowValidationIssue[] = [];
  const seen = new Set<string>();
  const base = indexSpec(baseSpec);
  const derived = indexSpec(derivedSpec);
  const lockedNodeIds = new Set(locks.lockedNodeIds);
  const stepsByNode = new Map<string, AmendmentStepState>();
  const sourceSteps =
    locks.lockedSteps.length > 0
      ? locks.lockedSteps
      : locks.lockedNodeIds.map(
          (nodeId): AmendmentStepState => ({
            nodeId,
            status: 'running',
            pathKey: nodeId,
            startedAt: 'locked',
            currentAttempt: 1,
          }),
        );
  for (const step of sourceSteps) {
    if (!stepsByNode.has(step.nodeId)) {
      stepsByNode.set(step.nodeId, step);
    }
  }
  collectLockedNodeIssues(base, derived, stepsByNode, issues, seen);
  collectLockedEdgeIssues(base, derived, lockedNodeIds, issues, seen);
  return { valid: !issues.some((issue) => issue.severity === 'error'), issues };
}

export { effectiveAmendmentForRun, effectiveRunSpec } from './run-amendment-effective';
export { computeAmendmentPatch, countAmendmentPatchOps } from './run-amendment-patch';
