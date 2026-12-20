import type { WorkflowEdge, WorkflowNode, WorkflowSpec } from '@harnesys/contracts';

export interface WorkflowSpecDiff {
  metaChanged: boolean;
  inputsChanged: boolean;
  outputsChanged: boolean;
  phasesChanged: boolean;
  budgetChanged: boolean;
  nodesAdded: string[];
  nodesRemoved: string[];
  nodesChanged: string[];
  edgesAdded: string[];
  edgesRemoved: string[];
  edgesChanged: string[];
  hasChanges: boolean;
  summary: string[];
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

function edgeSnapshot(edge: WorkflowEdge): string {
  return JSON.stringify([edge.from, edge.fromHandle, edge.to, edge.label ?? null]);
}

function diffNodes(
  from: readonly WorkflowNode[],
  to: readonly WorkflowNode[],
): { added: string[]; removed: string[]; changed: string[] } {
  const fromById = new Map(from.map((node) => [node.id, node] as const));
  const toById = new Map(to.map((node) => [node.id, node] as const));
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [id, node] of toById) {
    const previous = fromById.get(id);
    if (previous === undefined) {
      added.push(id);
    } else if (!sameJson(previous, node)) {
      changed.push(id);
    }
  }
  for (const id of fromById.keys()) {
    if (!toById.has(id)) {
      removed.push(id);
    }
  }
  return { added: added.sort(), removed: removed.sort(), changed: changed.sort() };
}

function diffEdges(
  from: readonly WorkflowEdge[],
  to: readonly WorkflowEdge[],
): { added: string[]; removed: string[]; changed: string[] } {
  const fromById = new Map(from.map((edge) => [edge.id, edge] as const));
  const toById = new Map(to.map((edge) => [edge.id, edge] as const));
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [id, edge] of toById) {
    const previous = fromById.get(id);
    if (previous === undefined) {
      added.push(id);
    } else if (edgeSnapshot(previous) !== edgeSnapshot(edge)) {
      changed.push(id);
    }
  }
  for (const id of fromById.keys()) {
    if (!toById.has(id)) {
      removed.push(id);
    }
  }
  return { added: added.sort(), removed: removed.sort(), changed: changed.sort() };
}

export function diffWorkflowSpecs(from: WorkflowSpec, to: WorkflowSpec): WorkflowSpecDiff {
  const nodes = diffNodes(from.graph.nodes, to.graph.nodes);
  const edges = diffEdges(from.graph.edges, to.graph.edges);
  const metaChanged = !sameJson(from.meta, to.meta);
  const inputsChanged = !sameJson(from.inputs, to.inputs);
  const outputsChanged = !sameJson(from.outputs, to.outputs);
  const phasesChanged = !sameJson(from.phases, to.phases);
  const budgetChanged = !sameJson(from.budget, to.budget);
  const summary: string[] = [];
  if (metaChanged) {
    summary.push('Metadata changed');
  }
  if (inputsChanged) {
    summary.push('Input schema changed');
  }
  if (outputsChanged) {
    summary.push('Output schema changed');
  }
  if (phasesChanged) {
    summary.push('Phases changed');
  }
  if (budgetChanged) {
    summary.push('Budget changed');
  }
  if (nodes.added.length > 0) {
    summary.push(`${nodes.added.length} node(s) added`);
  }
  if (nodes.removed.length > 0) {
    summary.push(`${nodes.removed.length} node(s) removed`);
  }
  if (nodes.changed.length > 0) {
    summary.push(`${nodes.changed.length} node(s) changed`);
  }
  if (edges.added.length > 0) {
    summary.push(`${edges.added.length} edge(s) added`);
  }
  if (edges.removed.length > 0) {
    summary.push(`${edges.removed.length} edge(s) removed`);
  }
  if (edges.changed.length > 0) {
    summary.push(`${edges.changed.length} edge(s) changed`);
  }
  const hasChanges =
    metaChanged ||
    inputsChanged ||
    outputsChanged ||
    phasesChanged ||
    budgetChanged ||
    nodes.added.length > 0 ||
    nodes.removed.length > 0 ||
    nodes.changed.length > 0 ||
    edges.added.length > 0 ||
    edges.removed.length > 0 ||
    edges.changed.length > 0;
  return {
    metaChanged,
    inputsChanged,
    outputsChanged,
    phasesChanged,
    budgetChanged,
    nodesAdded: nodes.added,
    nodesRemoved: nodes.removed,
    nodesChanged: nodes.changed,
    edgesAdded: edges.added,
    edgesRemoved: edges.removed,
    edgesChanged: edges.changed,
    hasChanges,
    summary,
  };
}
