import type {
  WorkflowBudget,
  WorkflowEdge,
  WorkflowJsonSchema,
  WorkflowNode,
  WorkflowSpec,
} from '@harnesys/contracts';

export function makeSpec(input: {
  name?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  inputs?: WorkflowJsonSchema;
  outputs?: WorkflowJsonSchema;
  budget?: WorkflowBudget;
}): WorkflowSpec {
  return {
    schemaVersion: 1,
    meta: { name: input.name ?? 'Test workflow', tags: [] },
    inputs: input.inputs ?? { type: 'object' },
    outputs: input.outputs ?? {},
    phases: [],
    graph: { nodes: input.nodes, edges: input.edges },
    ...(input.budget === undefined ? {} : { budget: input.budget }),
  };
}

export function startNode(id = 'start'): WorkflowNode {
  return { id, type: 'start' };
}

export function endNode(
  id = 'end',
  output?: Record<string, string>,
): WorkflowNode {
  return { id, type: 'end', ...(output === undefined ? {} : { output }) };
}

export function edge(
  from: string,
  to: string,
  fromHandle = 'out',
  id = `${from}:${fromHandle}->${to}`,
): WorkflowEdge {
  return { id, from, fromHandle: fromHandle as WorkflowEdge['fromHandle'], to };
}

export function linearSpec(nodes: WorkflowNode[], name = 'Linear workflow'): WorkflowSpec {
  const all: WorkflowNode[] = [startNode(), ...nodes, endNode()];
  const edges: WorkflowEdge[] = [];
  for (let index = 0; index < all.length - 1; index += 1) {
    const from = all[index];
    const to = all[index + 1];
    if (from !== undefined && to !== undefined) {
      edges.push(edge(from.id, to.id));
    }
  }
  return makeSpec({ name, nodes: all, edges });
}

export const AGENT_ID = '11111111-1111-4111-8111-111111111111';
export const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
export const SUBFLOW_ID = '33333333-3333-4333-8333-333333333333';
