import type {
  SubflowNode,
  WorkflowDefinition,
  WorkflowGraph,
  WorkflowNode,
  WorkflowSpec,
} from '@harnesys/contracts';

export type WorkflowTreeAvailability = 'active' | 'draft' | 'unpublished' | 'missing';

export interface WorkflowSubflowRef {
  nodeId: string;
  workflowId: string;
  versionId?: string;
}

export interface WorkflowTreeNode {
  /** Unique occurrence key (same definition can appear under several parents). */
  key: string;
  definitionId: string;
  definition: WorkflowDefinition | null;
  label: string;
  availability: WorkflowTreeAvailability;
  /** Number of subflow nodes referenced by this definition's own spec. */
  subflowCount: number;
  cycle: boolean;
  truncated: boolean;
  children: WorkflowTreeNode[];
  /** Set by `filterWorkflowTree`: true when the node itself matched the search. */
  matched?: boolean;
}

export interface WorkflowTreeOptions {
  maxDepth?: number;
}

export const WORKFLOW_TREE_MAX_DEPTH = 8;

function collectGraphSubflowRefs(graph: WorkflowGraph, into: WorkflowSubflowRef[]): void {
  for (const node of graph.nodes) {
    if (node.type === 'subflow') {
      into.push({
        nodeId: node.id,
        workflowId: node.workflowId,
        ...(node.versionId === undefined ? {} : { versionId: node.versionId }),
      });
      continue;
    }
    if (node.type === 'foreach' || node.type === 'loop') {
      collectGraphSubflowRefs(node.body, into);
      continue;
    }
    if (node.type === 'parallel') {
      for (const branch of node.branches) {
        collectGraphSubflowRefs(branch.graph, into);
      }
    }
  }
}

export function collectWorkflowSubflowRefs(
  spec: WorkflowSpec | null | undefined,
): WorkflowSubflowRef[] {
  if (spec === null || spec === undefined) {
    return [];
  }
  const refs: WorkflowSubflowRef[] = [];
  collectGraphSubflowRefs(spec.graph, refs);
  return refs;
}

export function resolveWorkflowTreeSpec(
  definition: WorkflowDefinition | null | undefined,
): WorkflowSpec | null {
  if (definition === null || definition === undefined) {
    return null;
  }
  return definition.activeVersion?.spec ?? definition.draft?.spec ?? null;
}

export function workflowTreeAvailability(
  definition: WorkflowDefinition | null,
): WorkflowTreeAvailability {
  if (definition === null) {
    return 'missing';
  }
  if (definition.activeVersion?.spec !== undefined || definition.activeVersionId !== null) {
    return 'active';
  }
  if (definition.draft?.spec !== undefined || definition.draft != null) {
    return 'draft';
  }
  return 'unpublished';
}

export function missingWorkflowNodeLabel(workflowId: string): string {
  return `Missing workflow ${workflowId.slice(0, 8)}…`;
}

function compareTreeNodes(left: WorkflowTreeNode, right: WorkflowTreeNode): number {
  const byLabel = left.label.localeCompare(right.label);
  if (byLabel !== 0) {
    return byLabel;
  }
  return left.definitionId.localeCompare(right.definitionId);
}

function sortDefinitions(definitions: readonly WorkflowDefinition[]): WorkflowDefinition[] {
  return [...definitions].sort((left, right) => {
    const byName = left.name.localeCompare(right.name);
    return byName !== 0 ? byName : left.id.localeCompare(right.id);
  });
}

function uniqueRefsByWorkflow(refs: readonly WorkflowSubflowRef[]): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const ref of refs) {
    if (!seen.has(ref.workflowId)) {
      seen.add(ref.workflowId);
      ids.push(ref.workflowId);
    }
  }
  return ids;
}

interface TreeBuildContext {
  byId: ReadonlyMap<string, WorkflowDefinition>;
  maxDepth: number;
  appeared: Set<string>;
}

function baseTreeNode(
  definition: WorkflowDefinition | null,
  workflowId: string,
  key: string,
  subflowCount: number,
): WorkflowTreeNode {
  return {
    key,
    definitionId: definition?.id ?? workflowId,
    definition,
    label: definition?.name ?? missingWorkflowNodeLabel(workflowId),
    availability: workflowTreeAvailability(definition),
    subflowCount,
    cycle: false,
    truncated: false,
    children: [],
  };
}

function buildChildNode(
  context: TreeBuildContext,
  workflowId: string,
  parentKey: string,
  ancestry: readonly string[],
  depth: number,
): WorkflowTreeNode {
  const definition = context.byId.get(workflowId) ?? null;
  const cycle = ancestry.includes(workflowId);
  const key = `${parentKey}/${workflowId}${cycle ? '~cycle' : ''}`;
  if (definition !== null) {
    context.appeared.add(definition.id);
  }
  const refs = collectWorkflowSubflowRefs(resolveWorkflowTreeSpec(definition));
  const node = baseTreeNode(definition, workflowId, key, refs.length);
  node.cycle = cycle;
  if (cycle) {
    return node;
  }
  if (depth >= context.maxDepth) {
    node.truncated = refs.length > 0;
    return node;
  }
  node.children = uniqueRefsByWorkflow(refs)
    .map((childId) => buildChildNode(context, childId, key, [...ancestry, workflowId], depth + 1))
    .sort(compareTreeNodes);
  return node;
}

/**
 * Builds a subflow dependency forest from the definitions' active/draft specs.
 * Roots are definitions not referenced by another definition. A definition used by
 * several parents appears under each of them; unreachable cycles fall back to roots;
 * references to missing definitions stay visible as placeholder nodes.
 */
export function buildWorkflowTree(
  definitions: readonly WorkflowDefinition[],
  options: WorkflowTreeOptions = {},
): WorkflowTreeNode[] {
  const byId = new Map(definitions.map((definition) => [definition.id, definition] as const));
  const maxDepth = options.maxDepth ?? WORKFLOW_TREE_MAX_DEPTH;
  const incoming = new Set<string>();
  for (const definition of definitions) {
    const refs = collectWorkflowSubflowRefs(resolveWorkflowTreeSpec(definition));
    for (const ref of refs) {
      if (ref.workflowId !== definition.id) {
        incoming.add(ref.workflowId);
      }
    }
  }
  const context: TreeBuildContext = { byId, maxDepth, appeared: new Set() };
  const roots: WorkflowTreeNode[] = [];
  for (const definition of sortDefinitions(definitions)) {
    if (incoming.has(definition.id)) {
      continue;
    }
    context.appeared.add(definition.id);
    const refs = collectWorkflowSubflowRefs(resolveWorkflowTreeSpec(definition));
    const node = baseTreeNode(definition, definition.id, definition.id, refs.length);
    node.children = uniqueRefsByWorkflow(refs)
      .map((childId) => buildChildNode(context, childId, node.key, [definition.id], 1))
      .sort(compareTreeNodes);
    roots.push(node);
  }
  for (const definition of sortDefinitions(definitions)) {
    if (context.appeared.has(definition.id)) {
      continue;
    }
    context.appeared.add(definition.id);
    const refs = collectWorkflowSubflowRefs(resolveWorkflowTreeSpec(definition));
    const node = baseTreeNode(definition, definition.id, definition.id, refs.length);
    node.children = uniqueRefsByWorkflow(refs)
      .map((childId) => buildChildNode(context, childId, node.key, [definition.id], 1))
      .sort(compareTreeNodes);
    roots.push(node);
  }
  return roots.sort(compareTreeNodes);
}

/** Keeps matching nodes plus their ancestors; a matching node keeps its whole subtree. */
export function filterWorkflowTree(
  nodes: readonly WorkflowTreeNode[],
  predicate: (node: WorkflowTreeNode) => boolean,
): WorkflowTreeNode[] {
  const result: WorkflowTreeNode[] = [];
  for (const node of nodes) {
    if (predicate(node)) {
      result.push({ ...node, matched: true });
      continue;
    }
    const children = filterWorkflowTree(node.children, predicate);
    if (children.length > 0) {
      result.push({ ...node, matched: false, children });
    }
  }
  return result;
}

export interface WorkflowAncestor {
  id: string;
  name: string;
}

/** Ancestor chain from the root workflow down to (but excluding) `workflowId`. */
export function workflowAncestorChain(
  workflowId: string,
  definitions: readonly WorkflowDefinition[],
): WorkflowAncestor[] {
  const tree = buildWorkflowTree(definitions);
  const walk = (
    nodes: readonly WorkflowTreeNode[],
    trail: readonly WorkflowAncestor[],
  ): WorkflowAncestor[] | null => {
    for (const node of nodes) {
      if (node.definitionId === workflowId && node.definition !== null) {
        return [...trail];
      }
      const found = walk(node.children, [...trail, { id: node.definitionId, name: node.label }]);
      if (found !== null) {
        return found;
      }
    }
    return null;
  };
  return walk(tree, []) ?? [];
}

export function countWorkflowTreeNodes(nodes: readonly WorkflowTreeNode[]): number {
  return nodes.reduce((total, node) => total + 1 + countWorkflowTreeNodes(node.children), 0);
}

export function collectWorkflowTreeExpandableKeys(nodes: readonly WorkflowTreeNode[]): string[] {
  const keys: string[] = [];
  for (const node of nodes) {
    if (node.children.length > 0) {
      keys.push(node.key);
    }
    keys.push(...collectWorkflowTreeExpandableKeys(node.children));
  }
  return keys;
}

export function isWorkflowTreeNodeExpanded(collapsedKeys: readonly string[], key: string): boolean {
  return !collapsedKeys.includes(key);
}

export function toggleWorkflowTreeCollapsed(
  collapsedKeys: readonly string[],
  key: string,
): string[] {
  return collapsedKeys.includes(key)
    ? collapsedKeys.filter((entry) => entry !== key)
    : [...collapsedKeys, key];
}

export function pruneWorkflowTreeCollapsedKeys(
  collapsedKeys: readonly string[],
  validKeys: readonly string[],
): string[] {
  const valid = new Set(validKeys);
  return collapsedKeys.filter((key) => valid.has(key));
}

export function isSubflowNode(node: WorkflowNode): node is SubflowNode {
  return node.type === 'subflow';
}
