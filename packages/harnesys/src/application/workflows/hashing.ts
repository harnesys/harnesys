import type { WorkflowGraph, WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import { canonicalJson } from './canonical-json.ts';
import { sha256Hex } from './sha256.ts';

export function hashWorkflowValue(value: unknown): string {
  return `sha256:${sha256Hex(canonicalJson(value))}`;
}

/** Execution-relevant node snapshot: presentation label changes do not invalidate steps. */
export function nodeExecutionSnapshot(node: WorkflowNode): unknown {
  const { label: _label, ...rest } = node as unknown as Record<string, unknown>;
  return rest;
}

export function nodeDefinitionHash(node: WorkflowNode): string {
  return hashWorkflowValue(nodeExecutionSnapshot(node));
}

export interface StepInputHashInput {
  node: WorkflowNode;
  input: unknown;
}

export function computeStepInputHash(input: StepInputHashInput): string {
  return hashWorkflowValue({
    node: nodeExecutionSnapshot(input.node),
    input: input.input,
  });
}

function stripGraphLayout(graph: WorkflowGraph): unknown {
  const { layout: _layout, ...restGraph } = graph as unknown as Record<string, unknown>;
  const nodes = graph.nodes.map((node) => {
    if (node.type === 'parallel') {
      return {
        ...node,
        branches: node.branches.map((branch) => ({
          ...branch,
          graph: stripGraphLayout(branch.graph),
        })),
      };
    }
    if (node.type === 'foreach' || node.type === 'loop') {
      return { ...node, body: stripGraphLayout(node.body) };
    }
    return node;
  });
  return { ...restGraph, nodes, edges: graph.edges };
}

export function workflowSpecSnapshot(spec: WorkflowSpec): unknown {
  return { ...spec, graph: stripGraphLayout(spec.graph) };
}

export function workflowSpecHash(spec: WorkflowSpec): string {
  return hashWorkflowValue(workflowSpecSnapshot(spec));
}
