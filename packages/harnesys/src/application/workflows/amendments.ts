import type {
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowPathKey,
  WorkflowSpec,
  WorkflowStepStatus,
  WorkflowValidationIssue,
} from '@harnesys/contracts';
import { hashWorkflowValue, nodeDefinitionHash } from './hashing.ts';
import type { WorkflowValidationOptions } from './types.ts';
import { validateWorkflowSpec } from './validate-spec.ts';
import { addValidationIssue, type IssuePath } from './validation-utils.ts';

export interface WorkflowSpecDiff {
  addedNodeIds: string[];
  removedNodeIds: string[];
  changedNodeIds: string[];
  addedEdgeIds: string[];
  removedEdgeIds: string[];
  changedEdgeIds: string[];
  metaChanged: boolean;
  inputsChanged: boolean;
  outputsChanged: boolean;
  phasesChanged: boolean;
  budgetChanged: boolean;
}

export function hasWorkflowSpecChanges(diff: WorkflowSpecDiff): boolean {
  return (
    diff.addedNodeIds.length > 0 ||
    diff.removedNodeIds.length > 0 ||
    diff.changedNodeIds.length > 0 ||
    diff.addedEdgeIds.length > 0 ||
    diff.removedEdgeIds.length > 0 ||
    diff.changedEdgeIds.length > 0 ||
    diff.metaChanged ||
    diff.inputsChanged ||
    diff.outputsChanged ||
    diff.phasesChanged ||
    diff.budgetChanged
  );
}

interface IndexedNode {
  id: string;
  key: string;
  path: IssuePath;
  snapshot: string;
  node: WorkflowNode;
}

interface IndexedEdge {
  id: string;
  key: string;
  path: IssuePath;
  signature: string;
  edge: WorkflowEdge;
}

interface SpecIndex {
  nodesByKey: Map<string, IndexedNode>;
  nodesById: Map<string, IndexedNode[]>;
  edgesByKey: Map<string, IndexedEdge>;
}

function pathKeyOfPath(path: IssuePath): string {
  return path.map((segment) => String(segment)).join('\u0000');
}

function indexSpec(spec: WorkflowSpec): SpecIndex {
  const nodesByKey = new Map<string, IndexedNode>();
  const nodesById = new Map<string, IndexedNode[]>();
  const edgesByKey = new Map<string, IndexedEdge>();
  const visit = (graph: WorkflowGraph, scope: IssuePath): void => {
    for (const node of graph.nodes) {
      const path: IssuePath = [...scope, 'nodes', node.id];
      const key = pathKeyOfPath(path);
      const entry: IndexedNode = {
        id: node.id,
        key,
        path,
        snapshot: nodeDefinitionHash(node),
        node,
      };
      nodesByKey.set(key, entry);
      const list = nodesById.get(node.id) ?? [];
      list.push(entry);
      nodesById.set(node.id, list);
    }
    for (const edge of graph.edges) {
      const path: IssuePath = [...scope, 'edges', edge.id];
      const key = pathKeyOfPath(path);
      edgesByKey.set(key, {
        id: edge.id,
        key,
        path,
        signature: hashWorkflowValue({
          from: edge.from,
          fromHandle: edge.fromHandle,
          to: edge.to,
        }),
        edge,
      });
    }
    for (const node of graph.nodes) {
      if (node.type === 'foreach' || node.type === 'loop') {
        visit(node.body, [...scope, 'nodes', node.id, 'body']);
      } else if (node.type === 'parallel') {
        for (const branch of node.branches) {
          visit(branch.graph, [...scope, 'nodes', node.id, 'branches', branch.id, 'graph']);
        }
      }
    }
  };
  visit(spec.graph, ['graph']);
  return { nodesByKey, nodesById, edgesByKey };
}

function collectDiffIds(
  base: Map<string, { id: string }>,
  derived: Map<string, { id: string }>,
): { added: string[]; removed: string[] } {
  const added: string[] = [];
  const removed: string[] = [];
  const seenAdded = new Set<string>();
  const seenRemoved = new Set<string>();
  for (const [key, entry] of base) {
    if (!derived.has(key) && !seenRemoved.has(entry.id)) {
      seenRemoved.add(entry.id);
      removed.push(entry.id);
    }
  }
  for (const [key, entry] of derived) {
    if (!base.has(key) && !seenAdded.has(entry.id)) {
      seenAdded.add(entry.id);
      added.push(entry.id);
    }
  }
  return { added, removed };
}

export function diffWorkflowSpecs(
  baseSpec: WorkflowSpec,
  derivedSpec: WorkflowSpec,
): WorkflowSpecDiff {
  const base = indexSpec(baseSpec);
  const derived = indexSpec(derivedSpec);
  const nodePresence = collectDiffIds(base.nodesByKey, derived.nodesByKey);
  const edgePresence = collectDiffIds(base.edgesByKey, derived.edgesByKey);
  const changedNodes = new Set<string>();
  for (const [key, baseNode] of base.nodesByKey) {
    const next = derived.nodesByKey.get(key);
    if (next !== undefined && next.snapshot !== baseNode.snapshot) {
      changedNodes.add(baseNode.id);
    }
  }
  const changedEdges = new Set<string>();
  for (const [key, baseEdge] of base.edgesByKey) {
    const next = derived.edgesByKey.get(key);
    if (next !== undefined && next.signature !== baseEdge.signature) {
      changedEdges.add(baseEdge.id);
    }
  }
  const removedNodeSet = new Set(nodePresence.removed);
  const addedNodeSet = new Set(nodePresence.added);
  const removedEdgeSet = new Set(edgePresence.removed);
  const addedEdgeSet = new Set(edgePresence.added);
  return {
    addedNodeIds: nodePresence.added,
    removedNodeIds: nodePresence.removed,
    changedNodeIds: [...changedNodes].filter((id) => !removedNodeSet.has(id) && !addedNodeSet.has(id)),
    addedEdgeIds: edgePresence.added,
    removedEdgeIds: edgePresence.removed,
    changedEdgeIds: [...changedEdges].filter((id) => !removedEdgeSet.has(id) && !addedEdgeSet.has(id)),
    metaChanged:
      hashWorkflowValue(baseSpec.meta) !== hashWorkflowValue(derivedSpec.meta),
    inputsChanged:
      hashWorkflowValue(baseSpec.inputs) !== hashWorkflowValue(derivedSpec.inputs),
    outputsChanged:
      hashWorkflowValue(baseSpec.outputs) !== hashWorkflowValue(derivedSpec.outputs),
    phasesChanged:
      hashWorkflowValue(baseSpec.phases) !== hashWorkflowValue(derivedSpec.phases),
    budgetChanged:
      hashWorkflowValue(baseSpec.budget ?? null) !==
      hashWorkflowValue(derivedSpec.budget ?? null),
  };
}

export interface WorkflowAmendmentStepState {
  pathKey?: WorkflowPathKey;
  nodeId: string;
  status: WorkflowStepStatus;
  startedAt?: string | null;
  settledAt?: string | null;
  currentAttempt?: number;
}

export function isStepLocked(step: WorkflowAmendmentStepState): boolean {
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

export interface WorkflowAmendmentValidationInput {
  baseSpec: WorkflowSpec;
  derivedSpec: unknown;
  steps: readonly WorkflowAmendmentStepState[];
  validationOptions?: WorkflowValidationOptions;
}

export interface WorkflowAmendmentValidationResult {
  valid: boolean;
  issues: WorkflowValidationIssue[];
  derivedSpec?: WorkflowSpec;
  diff?: WorkflowSpecDiff;
}

function edgeTouchesLocked(edge: WorkflowEdge, locked: ReadonlySet<string>): boolean {
  return locked.has(edge.from) || locked.has(edge.to);
}

export function validateWorkflowAmendment(
  input: WorkflowAmendmentValidationInput,
): WorkflowAmendmentValidationResult {
  const validation = validateWorkflowSpec(input.derivedSpec, input.validationOptions);
  if (!validation.valid || validation.spec === undefined) {
    return { valid: false, issues: validation.issues };
  }
  const derivedSpec = validation.spec;
  const issues: WorkflowValidationIssue[] = [...validation.issues];
  const diff = diffWorkflowSpecs(input.baseSpec, derivedSpec);
  const base = indexSpec(input.baseSpec);
  const derived = indexSpec(derivedSpec);
  const lockedNodeIds = new Set<string>();
  const stepByNode = new Map<string, WorkflowAmendmentStepState>();
  for (const step of input.steps) {
    if (!isStepLocked(step)) {
      continue;
    }
    lockedNodeIds.add(step.nodeId);
    if (!stepByNode.has(step.nodeId)) {
      stepByNode.set(step.nodeId, step);
    }
  }
  const seenIssues = new Set<string>();
  const addLockedIssue = (
    path: IssuePath,
    nodeId: string,
    message: string,
    edgeId?: string,
  ): void => {
    const key = `${pathKeyOfPath(path)}:${message}`;
    if (seenIssues.has(key)) {
      return;
    }
    seenIssues.add(key);
    addValidationIssue(issues, {
      path,
      code: edgeId === undefined ? 'locked_node_changed' : 'locked_edge_changed',
      message,
      nodeId,
    });
  };
  for (const [nodeId] of stepByNode) {
    const baseNodes = base.nodesById.get(nodeId) ?? [];
    const step = stepByNode.get(nodeId) as WorkflowAmendmentStepState;
    const stepLabel = step.pathKey ?? nodeId;
    for (const baseNode of baseNodes) {
      const next = derived.nodesByKey.get(baseNode.key);
      if (next === undefined) {
        addLockedIssue(
          baseNode.path,
          nodeId,
          `step "${stepLabel}" is ${step.status} and locked; node "${nodeId}" cannot be removed or moved`,
        );
      } else if (next.snapshot !== baseNode.snapshot) {
        addLockedIssue(
          next.path,
          nodeId,
          `step "${stepLabel}" is ${step.status} and locked; node "${nodeId}" logic cannot be changed`,
        );
      }
    }
    for (const [key, derivedNode] of derived.nodesByKey) {
      if (derivedNode.id === nodeId && !base.nodesByKey.has(key)) {
        addLockedIssue(
          derivedNode.path,
          nodeId,
          `step "${stepLabel}" is ${step.status} and locked; node "${nodeId}" cannot be added or moved`,
        );
      }
    }
  }
  for (const [key, baseEdge] of base.edgesByKey) {
    if (!edgeTouchesLocked(baseEdge.edge, lockedNodeIds)) {
      continue;
    }
    const next = derived.edgesByKey.get(key);
    if (next === undefined) {
      const lockedId = lockedNodeIds.has(baseEdge.edge.from)
        ? baseEdge.edge.from
        : baseEdge.edge.to;
      addLockedIssue(
        baseEdge.path,
        lockedId,
        `edge "${baseEdge.id}" touches locked node "${lockedId}" and cannot be removed`,
        baseEdge.id,
      );
    } else if (next.signature !== baseEdge.signature) {
      const lockedId = lockedNodeIds.has(baseEdge.edge.from)
        ? baseEdge.edge.from
        : baseEdge.edge.to;
      addLockedIssue(
        next.path,
        lockedId,
        `edge "${baseEdge.id}" touches locked node "${lockedId}" and cannot be changed`,
        baseEdge.id,
      );
    }
  }
  for (const [key, derivedEdge] of derived.edgesByKey) {
    if (!edgeTouchesLocked(derivedEdge.edge, lockedNodeIds)) {
      continue;
    }
    const previous = base.edgesByKey.get(key);
    if (previous === undefined || previous.signature !== derivedEdge.signature) {
      const lockedId = lockedNodeIds.has(derivedEdge.edge.from)
        ? derivedEdge.edge.from
        : derivedEdge.edge.to;
      addLockedIssue(
        derivedEdge.path,
        lockedId,
        `edge "${derivedEdge.id}" touches locked node "${lockedId}" and cannot be added`,
        derivedEdge.id,
      );
    }
  }
  const valid = !issues.some((issue) => issue.severity === 'error');
  return { valid, issues, derivedSpec, diff };
}
