import { describe, expect, test } from 'bun:test';
import { CoreWorkflowSpecValidator } from './core-workflow-spec.validator.ts';
import { agentSpec, minimalSpec } from './workflow-sql.test-fixtures.ts';

const validator = new CoreWorkflowSpecValidator();

describe('CoreWorkflowSpecValidator', () => {
  test('accepts valid specs and returns normalized contract results', async () => {
    expect(await validator.validate(minimalSpec())).toEqual({ valid: true, issues: [] });
    expect(await validator.validate(agentSpec())).toEqual({ valid: true, issues: [] });
  });

  test('rejects structurally invalid specs', async () => {
    const result = await validator.validate({
      meta: { name: 'Broken' },
      graph: { nodes: [], edges: [] },
    });
    expect(result.valid).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
  });

  test('rejects semantic/reference errors that structural validation misses', async () => {
    const spec = {
      meta: { name: 'Bad reference' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'decide',
            type: 'branch',
            cases: [{ id: 'bad', when: 'steps.missing.output.ok' }],
          },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'decide' },
          { id: 'e2', from: 'decide', fromHandle: 'case:bad', to: 'done' },
          { id: 'e3', from: 'decide', fromHandle: 'default', to: 'done' },
        ],
      },
    };
    const result = await validator.validate(spec);
    expect(result.valid).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
  });
});
