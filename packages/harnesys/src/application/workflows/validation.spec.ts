import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph } from '@harnesys/contracts';
import {
  parseWorkflowSpec,
  validateWorkflowSpec,
  WorkflowValidationError,
} from './index.ts';

const AGENT_A = '11111111-1111-4111-8111-111111111111';
const AGENT_B = '22222222-2222-4222-8222-222222222222';
const WORKFLOW_ID = '33333333-3333-4333-8333-333333333333';

function graph(nodes: unknown[], edges: unknown[]): WorkflowGraph {
  return { nodes, edges } as WorkflowGraph;
}

function specWithGraph(value: WorkflowGraph) {
  return { meta: { name: 'Test workflow' }, graph: value };
}

function startEnd() {
  return graph(
    [
      { id: 'start', type: 'start' },
      { id: 'done', type: 'end' },
    ],
    [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
  );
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
    edges.push({ id: `e-start-${index}`, from: index === 0 ? 'start' : `step${index - 1}`, fromHandle: 'out', to: id });
  }
  nodes.push({ id: 'done', type: 'end' });
  edges.push({ id: 'e-end', from: `step${count - 1}`, fromHandle: 'out', to: 'done' });
  return graph(nodes, edges);
}

function codes(result: ReturnType<typeof validateWorkflowSpec>): string[] {
  return result.issues.map((issue) => issue.code);
}

describe('validateWorkflowSpec structure', () => {
  test('accepts a minimal spec and returns normalized defaults', () => {
    const result = validateWorkflowSpec({ meta: { name: 'Minimal' }, graph: startEnd() });
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.spec?.schemaVersion).toBe(1);
    expect(result.spec?.inputs).toEqual({});
    expect(parseWorkflowSpec({ meta: { name: 'Minimal' }, graph: startEnd() }).phases).toEqual([]);
  });

  test('reports duplicate node ids and invalid handles with node paths', () => {
    const duplicate = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'start', type: 'start' },
            { id: 'done', type: 'end' },
          ],
          [],
        ),
      ),
    );
    expect(duplicate.valid).toBe(false);
    const duplicateIssue = duplicate.issues.find((issue) => issue.code === 'duplicate_node_id');
    expect(duplicateIssue?.nodeId).toBe('start');
    expect(duplicateIssue?.path).toEqual(['graph', 'nodes', 1, 'id']);

    const handle = validateWorkflowSpec(
      specWithGraph(
        graph(
          [{ id: 'start', type: 'start' }, { id: 'done', type: 'end' }],
          [{ id: 'e1', from: 'start', fromHandle: 'error', to: 'done' }],
        ),
      ),
    );
    expect(handle.valid).toBe(false);
    expect(codes(handle)).toContain('edge_handle_invalid');
    expect(handle.issues[0]?.nodeId).toBe('start');
  });

  test('accepts branch case handles and warns when default edge is missing', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            {
              id: 'route',
              type: 'branch',
              cases: [
                { id: 'pass', when: 'inputs.ok' },
                { id: 'fail', when: '!inputs.ok' },
              ],
            },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'route' },
            { id: 'e2', from: 'route', fromHandle: 'case:pass', to: 'done' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(true);
    expect(result.issues.some((issue) => issue.code === 'branch_no_default')).toBe(true);
    expect(result.issues.find((issue) => issue.code === 'branch_no_default')?.severity).toBe(
      'warning',
    );
  });

  test('rejects ambiguous outgoing edges from the same handle', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'mid', type: 'note', text: 'hi' },
            { id: 'done', type: 'end' },
            { id: 'done2', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'mid' },
            { id: 'e2', from: 'mid', fromHandle: 'out', to: 'done' },
            { id: 'e3', from: 'mid', fromHandle: 'out', to: 'done2' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'edge_ambiguous')).toBe(true);
  });

  test('rejects cycles and unreachable nodes', () => {
    const cycle = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'x', type: 'note', text: 'x' },
            { id: 'y', type: 'note', text: 'y' },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'x' },
            { id: 'e2', from: 'x', fromHandle: 'out', to: 'y' },
            { id: 'e3', from: 'y', fromHandle: 'out', to: 'x' },
            { id: 'e4', from: 'y', fromHandle: 'error', to: 'done' },
          ],
        ),
      ),
    );
    expect(codes(cycle)).toContain('graph_cycle');

    const unreachable = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'orphan', type: 'note', text: 'never' },
            { id: 'done', type: 'end' },
          ],
          [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
        ),
      ),
    );
    expect(unreachable.valid).toBe(false);
    const orphan = unreachable.issues.find((issue) => issue.code === 'unreachable_node');
    expect(orphan?.nodeId).toBe('orphan');
    expect(orphan?.path).toEqual(['graph', 'nodes', 1]);
  });

  test('maps schema validation errors to node field paths', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            agentNode('work', 'Do work', {
              outputSchema: {
                type: 'object',
                properties: { ok: { type: 'boolean' } },
                required: ['missing'],
                additionalProperties: false,
              },
            }),
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'work' },
            { id: 'e2', from: 'work', fromHandle: 'out', to: 'done' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(false);
    const issue = result.issues.find((entry) => entry.nodeId === 'work');
    expect(issue?.path[0]).toBe('graph');
    expect(issue?.path).toContain('outputSchema');
    expect(issue?.message).toContain('missing');
  });

  test('rejects unknown phases', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'work', type: 'note', text: 'x', phase: 'ghost' },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'work' },
            { id: 'e2', from: 'work', fromHandle: 'out', to: 'done' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.message.includes('ghost'))).toBe(true);
  });
});
