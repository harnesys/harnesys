import { describe, expect, test } from 'bun:test';
import { ctx, FakePort, toolOf } from './tools-test-fixtures.ts';

const BODY = {
  nodes: [
    { id: 'inner_start', type: 'start' },
    { id: 'inner_end', type: 'end' },
  ],
  edges: [{ id: 'inner_edge', from: 'inner_start', fromHandle: 'out', to: 'inner_end' }],
};

describe('workflow_def action validate container handle warnings', () => {
  test('returns warnings with valid true and action text', async () => {
    const tool = toolOf(new FakePort(), 'workflow_def');
    const result = (await tool.execute(
      {
        action: 'validate',
        spec: {
          meta: { name: 'Container warning' },
          graph: {
            nodes: [
              { id: 'start', type: 'start' },
              { id: 'fan', type: 'foreach', items: 'inputs.items', body: BODY },
              { id: 'done', type: 'end' },
            ],
            edges: [
              { id: 'e1', from: 'start', fromHandle: 'out', to: 'fan' },
              { id: 'e2', from: 'fan', fromHandle: 'done', to: 'done' },
            ],
          },
        },
      },
      ctx,
    )) as { valid: boolean; issues: Array<{ code: string; action?: string; severity: string }> };
    expect(result.valid).toBe(true);
    const emptyIssue = result.issues.find((entry) => entry.code === 'foreach_no_empty');
    expect(emptyIssue?.severity).toBe('warning');
    expect(emptyIssue?.action).toContain('empty');
    const errorIssue = result.issues.find((entry) => entry.code === 'foreach_no_error');
    expect(errorIssue?.action).toContain('error');
  });
});
