import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph } from '@harnesys/contracts';
import { parseWorkflowSpec, validateWorkflowSpec, WorkflowValidationError } from './index.ts';

const AGENT_A = '11111111-1111-4111-8111-111111111111';
const WORKFLOW_ID = '33333333-3333-4333-8333-333333333333';

function graph(nodes: unknown[], edges: unknown[]): WorkflowGraph {
  return { nodes, edges } as WorkflowGraph;
}

function specWithGraph(value: WorkflowGraph) {
  return { meta: { name: 'Test workflow' }, graph: value };
}

function agentNode(id: string, prompt = 'Do the work', extra: Record<string, unknown> = {}) {
  return { id, type: 'agent', prompt, agentId: AGENT_A, ...extra };
}

function linearAgentGraph(count: number, promptFor?: (index: number) => string): WorkflowGraph {
  const nodes: unknown[] = [{ id: 'start', type: 'start' }];
  const edges: unknown[] = [];
  for (let index = 0; index < count; index += 1) {
    const id = `step${index}`;
    nodes.push(agentNode(id, promptFor?.(index) ?? 'Do work'));
    edges.push({
      id: `e-start-${index}`,
      from: index === 0 ? 'start' : `step${index - 1}`,
      fromHandle: 'out',
      to: id,
    });
  }
  nodes.push({ id: 'done', type: 'end' });
  edges.push({ id: 'e-end', from: `step${count - 1}`, fromHandle: 'out', to: 'done' });
  return graph(nodes, edges);
}

function codes(result: ReturnType<typeof validateWorkflowSpec>): string[] {
  return result.issues.map((issue) => issue.code);
}

describe('validateWorkflowSpec limits, subflows and errors', () => {
  test('enforces configured fanout, concurrency, node and agent-call limits', () => {
    const foreach = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            {
              id: 'audit',
              type: 'foreach',
              items: 'inputs.files',
              concurrency: 16,
              maxItems: 100,
              body: graph(
                [
                  { id: 's', type: 'start' },
                  { id: 'e', type: 'end' },
                ],
                [{ id: 'b', from: 's', fromHandle: 'out', to: 'e' }],
              ),
            },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'audit' },
            { id: 'e2', from: 'audit', fromHandle: 'done', to: 'done' },
          ],
        ),
      ),
      { limits: { fanoutMaxItems: 10, agentConcurrencyMax: 8 } },
    );
    expect(codes(foreach)).toContain('limit_max_items');
    expect(codes(foreach)).toContain('limit_max_concurrency');

    const agents = validateWorkflowSpec(specWithGraph(linearAgentGraph(3)), {
      limits: { maxAgentCalls: 2 },
    });
    expect(codes(agents)).toContain('limit_max_agent_calls');

    const nodes = validateWorkflowSpec(specWithGraph(linearAgentGraph(1)), {
      maxTotalNodes: 2,
    });
    expect(codes(nodes)).toContain('limit_total_nodes');

    const nestingGraph = specWithGraph(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'outer',
            type: 'foreach',
            items: 'inputs.files',
            body: graph(
              [
                { id: 'bs', type: 'start' },
                {
                  id: 'inner',
                  type: 'foreach',
                  items: 'item.children',
                  body: graph(
                    [
                      { id: 's', type: 'start' },
                      { id: 'e', type: 'end' },
                    ],
                    [{ id: 'b', from: 's', fromHandle: 'out', to: 'e' }],
                  ),
                },
                { id: 'be', type: 'end' },
              ],
              [
                { id: 'b1', from: 'bs', fromHandle: 'out', to: 'inner' },
                { id: 'b2', from: 'inner', fromHandle: 'done', to: 'be' },
              ],
            ),
          },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'outer' },
          { id: 'e2', from: 'outer', fromHandle: 'done', to: 'done' },
        ],
      ),
    );
    const nesting = validateWorkflowSpec(nestingGraph, { maxGraphNesting: 1 });
    expect(codes(nesting)).toContain('limit_graph_nesting');
  });

  test('checks subflow depth and optional workflow links', () => {
    const subflowSpec = specWithGraph(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'child',
            type: 'subflow',
            workflowId: WORKFLOW_ID,
            inputs: { query: '{{ inputs.query }}' },
          },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'child' },
          { id: 'e2', from: 'child', fromHandle: 'out', to: 'done' },
        ],
      ),
    );
    expect(validateWorkflowSpec(subflowSpec, { maxSubflowDepth: 1 }).valid).toBe(true);
    const tooDeep = validateWorkflowSpec(subflowSpec, {
      maxSubflowDepth: 1,
      subflowDepth: 1,
    });
    expect(codes(tooDeep)).toContain('subflow_depth_exceeded');
    const unknownLink = validateWorkflowSpec(subflowSpec, {
      knownWorkflowIds: new Set(['44444444-4444-4444-8444-444444444444']),
    });
    expect(codes(unknownLink)).toContain('unknown_subflow_workflow');
    const pinned = structuredClone(subflowSpec) as typeof subflowSpec & {
      graph: { nodes: Array<Record<string, unknown>> };
    };
    const subflowNode = pinned.graph.nodes[1];
    if (subflowNode !== undefined) {
      subflowNode.versionId = '66666666-6666-4666-8666-666666666666';
    }
    const missingVersion = validateWorkflowSpec(pinned, {
      knownWorkflowIds: new Set([WORKFLOW_ID]),
      knownWorkflowVersions: new Map([[WORKFLOW_ID, new Set()]]),
    });
    expect(codes(missingVersion)).toContain('subflow_version_missing');
  });

  test('parseWorkflowSpec throws WorkflowValidationError with issues', () => {
    let caught: unknown;
    try {
      parseWorkflowSpec({ meta: { name: 'Bad' }, graph: { nodes: [], edges: [] } });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(WorkflowValidationError);
    const error = caught as WorkflowValidationError;
    expect(error.issues.length).toBeGreaterThan(0);
  });
});
