import type {
  WorkflowCapabilities,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowHandle,
  WorkflowNode,
  WorkflowPathKey,
  WorkflowPhase,
  WorkflowSpec,
  WorkflowValidationIssue,
} from '@harnesys/contracts';
import { workflowSpecHash } from './hashing.ts';
import { nodePathKey, parallelBranchPathKey, workflowNodeSegment } from './paths.ts';
import {
  WORKFLOW_ROOT_PATH_KEY,
  WorkflowValidationError,
  type WorkflowValidationOptions,
} from './types.ts';
import { parseWorkflowSpec } from './validate-spec.ts';
import { handlesOfRawNode } from './validate-structure.ts';
import { addValidationIssue } from './validation-utils.ts';

export interface CompiledWorkflowEdge {
  id: string;
  from: string;
  fromHandle: string;
  to: string;
  label?: string;
}

export interface CompiledWorkflowBranch {
  id: string;
  label?: string;
  graph: CompiledWorkflowGraph;
}

export interface CompiledWorkflowNode {
  node: WorkflowNode;
  index: number;
  segment: string;
  handles: readonly string[];
  route: Readonly<Record<string, string>>;
  body?: CompiledWorkflowGraph;
  branches?: readonly CompiledWorkflowBranch[];
}

export interface CompiledWorkflowGraph {
  pathPrefix: WorkflowPathKey;
  nodes: Record<string, CompiledWorkflowNode>;
  order: readonly string[];
  edges: readonly CompiledWorkflowEdge[];
  startId: string;
  endIds: readonly string[];
}

export interface CompiledWorkflowPlan {
  spec: WorkflowSpec;
  graph: CompiledWorkflowGraph;
  phases: readonly WorkflowPhase[];
  capabilities: WorkflowCapabilities;
  contentHash: string;
}

export interface CompileWorkflowOptions {
  validate?: boolean;
  validationOptions?: WorkflowValidationOptions;
}

function compileEdges(graph: WorkflowGraph): CompiledWorkflowEdge[] {
  return graph.edges.map((edge: WorkflowEdge) => {
    const compiled: CompiledWorkflowEdge = {
      id: edge.id,
      from: edge.from,
      fromHandle: edge.fromHandle,
      to: edge.to,
    };
    if (edge.label !== undefined) {
      compiled.label = edge.label;
    }
    return compiled;
  });
}

function topologicalOrder(graph: WorkflowGraph): string[] {
  const indexOf = new Map(graph.nodes.map((node, index) => [node.id, index]));
  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const node of graph.nodes) {
    indegree.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const edge of graph.edges) {
    if (!indegree.has(edge.to) || !outgoing.has(edge.from)) {
      continue;
    }
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
    outgoing.get(edge.from)?.push(edge.to);
  }
  const ready = graph.nodes
    .filter((node) => (indegree.get(node.id) ?? 0) === 0)
    .map((node) => node.id);
  const order: string[] = [];
  while (ready.length > 0) {
    ready.sort((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0));
    const current = ready.shift() as string;
    order.push(current);
    for (const next of outgoing.get(current) ?? []) {
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) {
        ready.push(next);
      }
    }
  }
  return order;
}

function compileGraph(graph: WorkflowGraph, pathPrefix: WorkflowPathKey): CompiledWorkflowGraph {
  const edges = compileEdges(graph);
  const nodes: Record<string, CompiledWorkflowNode> = {};
  for (const [index, node] of graph.nodes.entries()) {
    const route: Record<string, string> = {};
    for (const edge of edges) {
      if (edge.from === node.id && route[edge.fromHandle] === undefined) {
        route[edge.fromHandle] = edge.to;
      }
    }
    const handlesSet = handlesOfRawNode(node) ?? new Set<string>();
    const compiled: CompiledWorkflowNode = {
      node,
      index,
      segment: workflowNodeSegment(node),
      handles: [...handlesSet],
      route,
    };
    if (node.type === 'foreach' || node.type === 'loop') {
      compiled.body = compileGraph(node.body, nodePathKey(pathPrefix, node));
    } else if (node.type === 'parallel') {
      compiled.branches = node.branches.map((branch) => {
        const entry: CompiledWorkflowBranch = {
          id: branch.id,
          graph: compileGraph(branch.graph, parallelBranchPathKey(pathPrefix, node, branch.id)),
        };
        if (branch.label !== undefined) {
          entry.label = branch.label;
        }
        return entry;
      });
    }
    nodes[node.id] = compiled;
  }
  const startNode = graph.nodes.find((node) => node.type === 'start');
  return {
    pathPrefix,
    nodes,
    order: topologicalOrder(graph),
    edges,
    startId: startNode?.id ?? '',
    endIds: graph.nodes.filter((node) => node.type === 'end').map((node) => node.id),
  };
}

function workspaceUsesWorktree(node: WorkflowNode): boolean {
  if (node.worktreePolicy !== undefined) {
    return true;
  }
  if (node.type === 'agent' || node.type === 'script' || node.type === 'foreach') {
    const kind = node.workspace?.kind;
    return kind === 'worktree' || kind === 'worktree-per-item';
  }
  return false;
}

export function collectWorkflowCapabilities(spec: WorkflowSpec): WorkflowCapabilities {
  const agents = new Map<string, string[]>();
  const tools: string[] = [];
  const toolSet = new Set<string>();
  const subflowIds: string[] = [];
  const subflowSet = new Set<string>();
  const capabilities: WorkflowCapabilities = {
    agents: [],
    tools: [],
    usesTools: false,
    usesScripts: false,
    usesIssueOps: false,
    usesNotify: false,
    usesHuman: false,
    usesWorktrees: false,
    usesSubflows: false,
    subflowWorkflowIds: [],
  };
  const visit = (graph: WorkflowGraph): void => {
    for (const node of graph.nodes) {
      if (node.type === 'agent') {
        const nodeIds = agents.get(node.agentId) ?? [];
        nodeIds.push(node.id);
        agents.set(node.agentId, nodeIds);
        for (const tool of node.tools ?? []) {
          if (!toolSet.has(tool)) {
            toolSet.add(tool);
            tools.push(tool);
          }
        }
      }
      if (node.type === 'llm' && (node.tools?.length ?? 0) > 0) {
        capabilities.usesTools = true;
        for (const tool of node.tools ?? []) {
          if (!toolSet.has(tool)) {
            toolSet.add(tool);
            tools.push(tool);
          }
        }
      }
      if (node.type === 'tool') {
        capabilities.usesTools = true;
        if (!toolSet.has(node.name)) {
          toolSet.add(node.name);
          tools.push(node.name);
        }
      }
      if (node.type === 'script') {
        capabilities.usesScripts = true;
      }
      if (node.type === 'issueOp') {
        capabilities.usesIssueOps = true;
      }
      if (node.type === 'notify') {
        capabilities.usesNotify = true;
      }
      if (node.type === 'human') {
        capabilities.usesHuman = true;
      }
      if (workspaceUsesWorktree(node)) {
        capabilities.usesWorktrees = true;
      }
      if (node.type === 'subflow') {
        capabilities.usesSubflows = true;
        if (!subflowSet.has(node.workflowId)) {
          subflowSet.add(node.workflowId);
          subflowIds.push(node.workflowId);
        }
      }
      if (node.type === 'parallel') {
        for (const branch of node.branches) {
          visit(branch.graph);
        }
      } else if (node.type === 'foreach' || node.type === 'loop') {
        visit(node.body);
      }
    }
  };
  visit(spec.graph);
  capabilities.agents = [...agents.entries()].map(([agentId, nodeIds]) => ({ agentId, nodeIds }));
  capabilities.tools = tools;
  capabilities.subflowWorkflowIds = subflowIds;
  return capabilities;
}

export function compileWorkflow(
  spec: WorkflowSpec,
  options?: CompileWorkflowOptions,
): CompiledWorkflowPlan {
  const validate = options?.validate ?? true;
  let normalized = spec;
  if (validate) {
    const result = parseWorkflowSpec(spec, options?.validationOptions);
    normalized = result;
  }
  const errors: WorkflowValidationIssue[] = [];
  const startNodes = normalized.graph.nodes.filter((node) => node.type === 'start');
  if (startNodes.length !== 1) {
    addValidationIssue(errors, {
      path: ['graph', 'nodes'],
      code: 'start_count',
      message: `graph needs exactly one start node, found ${startNodes.length}`,
      severity: 'error',
    });
  }
  if (errors.length > 0) {
    throw new WorkflowValidationError(errors);
  }
  return {
    spec: normalized,
    graph: compileGraph(normalized.graph, WORKFLOW_ROOT_PATH_KEY),
    phases: normalized.phases,
    capabilities: collectWorkflowCapabilities(normalized),
    contentHash: workflowSpecHash(normalized),
  };
}

export function resolveCompiledRoute(
  graph: CompiledWorkflowGraph,
  nodeId: string,
  handle: WorkflowHandle,
): string | undefined {
  return graph.nodes[nodeId]?.route[handle];
}

export function compiledNodeOf(
  graph: CompiledWorkflowGraph,
  nodeId: string,
): CompiledWorkflowNode | undefined {
  return graph.nodes[nodeId];
}
