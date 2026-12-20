import type {
  WorkflowNode,
  WorkflowNodeType,
  WorkflowParallelNode,
  WorkflowSpec,
} from '@harnesys/contracts';

export interface SpecNodeEntry {
  key: string;
  node: WorkflowNode;
  nodeType: WorkflowNodeType;
  label: string;
  scopeLabel: string;
  depth: number;
}

export interface SpecNodeLocation {
  key: string;
  node: WorkflowNode | null;
  found: boolean;
}

function nodeLabel(node: WorkflowNode): string {
  return node.label ?? node.id;
}

function cloneNode(node: WorkflowNode): WorkflowNode {
  return JSON.parse(JSON.stringify(node)) as WorkflowNode;
}

function visitGraph(
  prefix: string,
  scopeLabel: string,
  nodes: readonly WorkflowNode[],
  depth: number,
  out: SpecNodeEntry[],
): void {
  for (const node of nodes) {
    const key = prefix.length === 0 ? `root/${node.id}` : `${prefix}/${node.id}`;
    out.push({ key, node, nodeType: node.type, label: nodeLabel(node), scopeLabel, depth });
    visitChildren(key, node, out, depth + 1);
  }
}

function visitChildren(key: string, node: WorkflowNode, out: SpecNodeEntry[], depth: number): void {
  if (node.type === 'foreach' || node.type === 'loop') {
    visitGraph(`${key}/body`, `${nodeLabel(node)} / body`, node.body.nodes, depth, out);
    return;
  }
  if (node.type === 'parallel') {
    for (const branch of node.branches) {
      visitGraph(
        `${key}/branch/${branch.id}`,
        `${nodeLabel(node)} / ${branch.label ?? branch.id}`,
        branch.graph.nodes,
        depth,
        out,
      );
    }
  }
}

/** Lists every node in the spec with a stable structural key for editing. */
export function listSpecNodes(spec: WorkflowSpec): SpecNodeEntry[] {
  const entries: SpecNodeEntry[] = [];
  visitGraph('', 'root', spec.graph.nodes, 0, entries);
  return entries;
}

function parseSpecKey(key: string): string[] {
  const parts = key.split('/').filter((part) => part.length > 0);
  if (parts[0] === 'root') {
    parts.shift();
  }
  return parts;
}

function replaceInNodes(
  nodes: readonly WorkflowNode[],
  segments: readonly string[],
  next: WorkflowNode,
): WorkflowNode[] | null {
  const [head, ...rest] = segments;
  if (head === undefined) {
    return null;
  }
  const index = nodes.findIndex((node) => node.id === head);
  if (index < 0) {
    return null;
  }
  if (rest.length === 0) {
    const updated = [...nodes];
    updated[index] = cloneNode(next);
    return updated;
  }
  const target = nodes[index];
  if (target === undefined) {
    return null;
  }
  const replaced = replaceInChild(target, rest, next);
  if (replaced === null) {
    return null;
  }
  const updated = [...nodes];
  updated[index] = replaced;
  return updated;
}

function replaceInBody(
  node: WorkflowNode,
  rest: readonly string[],
  next: WorkflowNode,
): WorkflowNode | null {
  if (node.type !== 'foreach' && node.type !== 'loop') {
    return null;
  }
  const replacedNodes = replaceInNodes(node.body.nodes, rest, next);
  if (replacedNodes === null) {
    return null;
  }
  return { ...node, body: { ...node.body, nodes: replacedNodes } };
}

function replaceInParallel(
  node: WorkflowParallelNode,
  rest: readonly string[],
  next: WorkflowNode,
): WorkflowNode | null {
  const [branchId, ...tail] = rest;
  if (branchId === undefined) {
    return null;
  }
  const branchIndex = node.branches.findIndex((branch) => branch.id === branchId);
  if (branchIndex < 0) {
    return null;
  }
  const branch = node.branches[branchIndex];
  if (branch === undefined) {
    return null;
  }
  const replacedNodes = replaceInNodes(branch.graph.nodes, tail, next);
  if (replacedNodes === null) {
    return null;
  }
  const branches = [...node.branches];
  branches[branchIndex] = { ...branch, graph: { ...branch.graph, nodes: replacedNodes } };
  return { ...node, branches };
}

function replaceInChild(
  node: WorkflowNode,
  rest: readonly string[],
  next: WorkflowNode,
): WorkflowNode | null {
  const [kind, ...tail] = rest;
  if (kind === 'body') {
    return replaceInBody(node, tail, next);
  }
  if (kind === 'branch' && node.type === 'parallel') {
    return replaceInParallel(node, tail, next);
  }
  return null;
}

/** Replaces a node by its structural key, returning a new spec with shared untouched branches. */
export function replaceSpecNode(
  spec: WorkflowSpec,
  key: string,
  next: WorkflowNode,
): WorkflowSpec | null {
  const segments = parseSpecKey(key);
  if (segments.length === 0) {
    return null;
  }
  const nodes = replaceInNodes(spec.graph.nodes, segments, next);
  if (nodes === null) {
    return null;
  }
  return { ...spec, graph: { ...spec.graph, nodes } };
}

export function findSpecNodeByKey(spec: WorkflowSpec, key: string): SpecNodeLocation {
  const normalized = parseSpecKey(key).join('/');
  const entry = listSpecNodes(spec).find(
    (candidate) => parseSpecKey(candidate.key).join('/') === normalized,
  );
  if (entry === undefined) {
    return { key, node: null, found: false };
  }
  return { key, node: entry.node, found: true };
}

export function nodeIdentityError(previous: WorkflowNode, next: WorkflowNode): string | null {
  if (previous.id !== next.id) {
    return 'Node id cannot be changed in an amendment; add a new node instead.';
  }
  if (previous.type !== next.type) {
    return 'Node type cannot be changed in an amendment; add a new node instead.';
  }
  return null;
}

export function specNodeKey(node: Pick<WorkflowNode, 'id'>): string {
  return `root/${node.id}`;
}
