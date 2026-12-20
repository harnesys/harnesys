import {
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowHandle,
  type WorkflowNode,
  type WorkflowNodeId,
  type WorkflowSpec,
  WorkflowSpecSchema,
} from '@harnesys/contracts';
import type {
  WorkflowDrillStep,
  WorkflowPoint,
  WorkflowRankdir,
} from '@/features/workflows/common';
import {
  graphAtDrillPath,
  layoutWorkflowGraph,
  toWorkflowGraphLayout,
  workflowNodeHasHandle,
} from '@/features/workflows/common';

export type WorkflowEdgeValidation = { ok: true } | { ok: false; error: string };

export type WorkflowAddEdgeResult =
  | { ok: true; graph: WorkflowGraph; edge: WorkflowEdge }
  | { ok: false; error: string };

export type ParseWorkflowSpecResult =
  | { ok: true; spec: WorkflowSpec }
  | { ok: false; errors: string[] };

export function cloneWorkflowSpec(spec: WorkflowSpec): WorkflowSpec {
  return structuredClone(spec);
}

export function formatWorkflowSpecJson(spec: WorkflowSpec): string {
  return JSON.stringify(spec, null, 2);
}

export function parseWorkflowSpecText(text: string): ParseWorkflowSpecResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      errors: [error instanceof Error ? `Invalid JSON: ${error.message}` : 'Invalid JSON'],
    };
  }
  const result = WorkflowSpecSchema.safeParse(parsed);
  if (result.success) {
    return { ok: true, spec: result.data };
  }
  return {
    ok: false,
    errors: result.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `${path}: ${issue.message}`;
    }),
  };
}

export function updateWorkflowGraphAtPath(
  graph: WorkflowGraph,
  path: readonly WorkflowDrillStep[],
  update: (graph: WorkflowGraph) => WorkflowGraph,
): WorkflowGraph {
  if (path.length === 0) {
    return update(graph);
  }
  const [step, ...rest] = path;
  if (step === undefined) {
    return update(graph);
  }
  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      if (node.id !== step.nodeId) {
        return node;
      }
      if (node.type === 'parallel') {
        if (step.branchId === undefined) {
          return node;
        }
        return {
          ...node,
          branches: node.branches.map((branch) =>
            branch.id === step.branchId
              ? { ...branch, graph: updateWorkflowGraphAtPath(branch.graph, rest, update) }
              : branch,
          ),
        };
      }
      if (node.type === 'foreach' || node.type === 'loop') {
        if (step.branchId !== undefined) {
          return node;
        }
        return {
          ...node,
          body: updateWorkflowGraphAtPath(node.body, rest, update),
        };
      }
      return node;
    }),
  };
}

export function updateWorkflowSpecGraph(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
  update: (graph: WorkflowGraph) => WorkflowGraph,
): WorkflowSpec {
  return { ...spec, graph: updateWorkflowGraphAtPath(spec.graph, path, update) };
}

export function addWorkflowNode(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
  node: WorkflowNode,
  position?: WorkflowPoint,
): WorkflowSpec {
  return updateWorkflowSpecGraph(spec, path, (graph) => {
    const layoutNodes =
      position === undefined
        ? graph.layout?.nodes
        : {
            ...(graph.layout?.nodes ?? {}),
            [node.id]: { x: position.x, y: position.y },
          };
    return {
      ...graph,
      nodes: [...graph.nodes, node],
      ...(layoutNodes === undefined ? {} : { layout: { nodes: layoutNodes } }),
    };
  });
}

export function updateWorkflowNode(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
  nodeId: WorkflowNodeId,
  updater: (node: WorkflowNode) => WorkflowNode,
): WorkflowSpec {
  return updateWorkflowSpecGraph(spec, path, (graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) => (node.id === nodeId ? updater(node) : node)),
  }));
}

export function removeWorkflowNode(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
  nodeId: WorkflowNodeId,
): WorkflowSpec {
  return updateWorkflowSpecGraph(spec, path, (graph) => {
    const layoutNodes = graph.layout?.nodes;
    const nextLayoutNodes =
      layoutNodes === undefined
        ? undefined
        : Object.fromEntries(Object.entries(layoutNodes).filter(([id]) => id !== nodeId));
    return {
      ...graph,
      nodes: graph.nodes.filter((node) => node.id !== nodeId),
      edges: graph.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId),
      ...(nextLayoutNodes === undefined ? {} : { layout: { nodes: nextLayoutNodes } }),
    };
  });
}

export function removeWorkflowEdge(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
  edgeId: string,
): WorkflowSpec {
  return updateWorkflowSpecGraph(spec, path, (graph) => ({
    ...graph,
    edges: graph.edges.filter((edge) => edge.id !== edgeId),
  }));
}

function edgeWithLabel(edge: WorkflowEdge, label: string | undefined): WorkflowEdge {
  if (label === undefined || label.trim().length === 0) {
    const { label: _removed, ...rest } = edge;
    return rest;
  }
  return { ...edge, label };
}

export function updateWorkflowEdgeLabel(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
  edgeId: string,
  label: string | undefined,
): WorkflowSpec {
  return updateWorkflowSpecGraph(spec, path, (graph) => ({
    ...graph,
    edges: graph.edges.map((edge) => (edge.id === edgeId ? edgeWithLabel(edge, label) : edge)),
  }));
}

export function setWorkflowNodePosition(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
  nodeId: WorkflowNodeId,
  position: WorkflowPoint,
): WorkflowSpec {
  return updateWorkflowSpecGraph(spec, path, (graph) => ({
    ...graph,
    layout: {
      nodes: {
        ...(graph.layout?.nodes ?? {}),
        [nodeId]: { x: position.x, y: position.y },
      },
    },
  }));
}

export function validateWorkflowConnection(
  graph: WorkflowGraph,
  from: WorkflowNodeId,
  fromHandle: WorkflowHandle,
  to: WorkflowNodeId,
): WorkflowEdgeValidation {
  const source = graph.nodes.find((node) => node.id === from);
  const target = graph.nodes.find((node) => node.id === to);
  if (source === undefined) {
    return { ok: false, error: `Missing source node "${from}"` };
  }
  if (target === undefined) {
    return { ok: false, error: `Missing target node "${to}"` };
  }
  if (from === to) {
    return { ok: false, error: 'A node cannot connect to itself' };
  }
  if (target.type === 'start') {
    return { ok: false, error: 'Start node cannot have incoming edges' };
  }
  if (source.type === 'end') {
    return { ok: false, error: 'End node has no outgoing handles' };
  }
  if (!workflowNodeHasHandle(source, fromHandle)) {
    return {
      ok: false,
      error: `Node "${from}" does not expose handle "${fromHandle}"`,
    };
  }
  const duplicate = graph.edges.some(
    (edge) => edge.from === from && edge.fromHandle === fromHandle && edge.to === to,
  );
  if (duplicate) {
    return { ok: false, error: 'This connection already exists' };
  }
  return { ok: true };
}

function uniqueEdgeId(graph: WorkflowGraph, from: string, fromHandle: string, to: string): string {
  const base = `edge:${from}:${fromHandle}->${to}`;
  const taken = new Set(graph.edges.map((edge) => edge.id));
  if (!taken.has(base)) {
    return base;
  }
  let suffix = 2;
  while (taken.has(`${base}:${suffix}`)) {
    suffix += 1;
  }
  return `${base}:${suffix}`;
}

export function addWorkflowEdge(
  graph: WorkflowGraph,
  from: WorkflowNodeId,
  fromHandle: WorkflowHandle,
  to: WorkflowNodeId,
): WorkflowAddEdgeResult {
  const validation = validateWorkflowConnection(graph, from, fromHandle, to);
  if (!validation.ok) {
    return validation;
  }
  const edge: WorkflowEdge = {
    id: uniqueEdgeId(graph, from, fromHandle, to),
    from,
    fromHandle,
    to,
  };
  return { ok: true, graph: { ...graph, edges: [...graph.edges, edge] }, edge };
}

export function autoArrangeWorkflowAtPath(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
  rankdir: WorkflowRankdir = 'LR',
): WorkflowSpec {
  return updateWorkflowSpecGraph(spec, path, (graph) => {
    const layout = layoutWorkflowGraph(graph, { rankdir, useSavedPositions: false });
    return { ...graph, layout: toWorkflowGraphLayout(layout.positions) };
  });
}

export function workflowGraphAtPath(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
): WorkflowGraph | null {
  return graphAtDrillPath(spec.graph, path);
}

function pushStepOutputs(variables: string[], graph: WorkflowGraph): void {
  for (const entry of graph.nodes) {
    variables.push(`steps.${entry.id}.output`);
  }
}

export function availableWorkflowVariables(
  spec: WorkflowSpec,
  path: readonly WorkflowDrillStep[],
): string[] {
  const variables = ['inputs', 'state'];
  let graph: WorkflowGraph | null = spec.graph;
  pushStepOutputs(variables, spec.graph);
  for (let index = 0; index < path.length; index += 1) {
    const step = path[index];
    if (graph === null || step === undefined) {
      break;
    }
    const node = graph.nodes.find((entry) => entry.id === step.nodeId);
    if (node === undefined) {
      break;
    }
    if (node.type === 'foreach') {
      variables.push('item', 'index', 'items');
    }
    if (node.type === 'loop') {
      variables.push('iteration');
    }
    graph = graphAtDrillPath(spec.graph, path.slice(0, index + 1));
    if (graph !== null) {
      pushStepOutputs(variables, graph);
    }
  }
  return [...new Set(variables)];
}
