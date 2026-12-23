import type {
  WorkflowDefinition,
  WorkflowGraph,
  WorkflowNode,
  WorkflowSpec,
  WorkflowVersion,
} from '@harnesys/contracts';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

interface ProjectedGraph {
  graph: WorkflowGraph;
  kept: Set<string>;
  matched: Set<string>;
  omitted: number;
}

interface ProjectedNode {
  node: WorkflowNode | undefined;
  matched: Set<string>;
  omitted: number;
}

function projectParallelNode(
  node: Extract<WorkflowNode, { type: 'parallel' }>,
  selected: ReadonlySet<string>,
): ProjectedNode {
  const branches = [];
  const matched = new Set<string>();
  let omitted = 0;
  for (const branch of node.branches) {
    const child = projectGraph(branch.graph, selected);
    if (child.matched.size === 0) {
      omitted += 1 + child.omitted;
      continue;
    }
    for (const id of child.matched) {
      matched.add(id);
    }
    branches.push({ ...clone(branch), graph: child.graph });
  }
  if (branches.length === 0) {
    return { node: undefined, matched, omitted: omitted + 1 };
  }
  return { node: { ...clone(node), branches }, matched, omitted };
}

function projectContainerNode(
  node: Extract<WorkflowNode, { type: 'foreach' | 'loop' }>,
  selected: ReadonlySet<string>,
): ProjectedNode {
  const child = projectGraph(node.body, selected);
  if (child.matched.size === 0) {
    return { node: undefined, matched: new Set(), omitted: 1 + child.omitted };
  }
  return {
    node: { ...clone(node), body: child.graph },
    matched: child.matched,
    omitted: child.omitted,
  };
}

function projectNode(node: WorkflowNode, selected: ReadonlySet<string>): ProjectedNode {
  if (selected.has(node.id)) {
    return { node: clone(node), matched: new Set([node.id]), omitted: 0 };
  }
  if (node.type === 'parallel') {
    return projectParallelNode(node, selected);
  }
  if (node.type === 'foreach' || node.type === 'loop') {
    return projectContainerNode(node, selected);
  }
  return { node: undefined, matched: new Set(), omitted: 1 };
}

function projectedLayout(graph: WorkflowGraph, kept: ReadonlySet<string>) {
  if (graph.layout === undefined) {
    return undefined;
  }
  return {
    nodes: Object.fromEntries(Object.entries(graph.layout.nodes).filter(([id]) => kept.has(id))),
  };
}

function projectGraph(graph: WorkflowGraph, selected: ReadonlySet<string>): ProjectedGraph {
  const nodes: WorkflowNode[] = [];
  const matched = new Set<string>();
  let omitted = 0;
  for (const node of graph.nodes) {
    const projected = projectNode(node, selected);
    omitted += projected.omitted;
    if (projected.node === undefined) {
      continue;
    }
    nodes.push(projected.node);
    for (const id of projected.matched) {
      matched.add(id);
    }
  }
  const kept = new Set(nodes.map((node) => node.id));
  const edges = graph.edges.filter((edge) => kept.has(edge.from) && kept.has(edge.to));
  const layout = projectedLayout(graph, kept);
  return {
    graph: {
      nodes,
      edges,
      ...(layout === undefined ? {} : { layout }),
    },
    kept,
    matched,
    omitted,
  };
}

export interface WorkflowSpecProjection {
  spec: WorkflowSpec;
  matchedNodeIds: string[];
  omittedNodes: number;
}

export function projectWorkflowSpec(
  spec: WorkflowSpec,
  nodeIds: readonly string[],
): WorkflowSpecProjection {
  const selected = new Set(nodeIds);
  const projected = projectGraph(spec.graph, selected);
  return {
    spec: { ...clone(spec), graph: projected.graph },
    matchedNodeIds: [...projected.matched].sort(),
    omittedNodes: projected.omitted,
  };
}

export interface WorkflowSpecSummaryNode {
  id: string;
  type: string;
  label?: string;
  phase?: string;
  scope: string;
}

export interface WorkflowSpecSummary {
  nodeCount: number;
  edgeCount: number;
  nodes: WorkflowSpecSummaryNode[];
  topLevelEdgeCount: number;
}

function collectSummaryNodes(
  graph: WorkflowGraph,
  scope: string,
  out: WorkflowSpecSummaryNode[],
  edgeCounter: { count: number },
): void {
  edgeCounter.count += graph.edges.length;
  for (const node of graph.nodes) {
    out.push({
      id: node.id,
      type: node.type,
      ...(node.label === undefined ? {} : { label: node.label }),
      ...(node.phase === undefined ? {} : { phase: node.phase }),
      scope,
    });
    if (node.type === 'parallel') {
      for (const branch of node.branches) {
        collectSummaryNodes(
          branch.graph,
          `${scope}/parallel:${node.id}/${branch.id}`,
          out,
          edgeCounter,
        );
      }
    } else if (node.type === 'foreach' || node.type === 'loop') {
      collectSummaryNodes(node.body, `${scope}/${node.type}:${node.id}`, out, edgeCounter);
    }
  }
}

export function summarizeWorkflowSpec(spec: WorkflowSpec): WorkflowSpecSummary {
  const nodes: WorkflowSpecSummaryNode[] = [];
  const edgeCounter = { count: 0 };
  collectSummaryNodes(spec.graph, 'root', nodes, edgeCounter);
  return {
    nodeCount: nodes.length,
    edgeCount: edgeCounter.count,
    topLevelEdgeCount: spec.graph.edges.length,
    nodes,
  };
}

export function stripSpecFromVersion(version: WorkflowVersion | null | undefined): unknown {
  if (version === null || version === undefined) {
    return version;
  }
  const { spec: _spec, ...rest } = version;
  return rest;
}

export function stripSpecsFromDefinition(definition: WorkflowDefinition): WorkflowDefinition {
  return {
    ...definition,
    ...(definition.activeVersion === undefined
      ? {}
      : {
          activeVersion: stripSpecFromVersion(definition.activeVersion) as
            | WorkflowVersion
            | null
            | undefined,
        }),
    ...(definition.draft === undefined
      ? {}
      : { draft: stripSpecFromVersion(definition.draft) as WorkflowVersion | null | undefined }),
  } as WorkflowDefinition;
}
