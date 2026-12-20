import { describe, expect, test } from 'bun:test';
import { defaultWorkflowSpec } from './workflow-catalog';
import {
  localWorkflowValidation,
  mapValidationIssuesToCanvas,
  summarizeWorkflowValidation,
} from './workflow-validation';

describe('workflow validation helpers', () => {
  test('maps explicit nodeId and graph path node indexes to canvas issues', () => {
    const spec = defaultWorkflowSpec();
    const canvasIssues = mapValidationIssuesToCanvas(spec, [
      {
        path: ['graph', 'nodes', 0],
        code: 'node',
        message: 'start issue',
        severity: 'warning',
      },
      {
        path: [],
        code: 'custom',
        message: 'explicit',
        severity: 'error',
        nodeId: 'end',
      },
      { path: ['meta'], code: 'meta', message: 'root issue', severity: 'error' },
    ]);
    expect(canvasIssues[0]).toMatchObject({ nodeId: 'start', severity: 'warning' });
    expect(canvasIssues[1]).toMatchObject({ nodeId: 'end', severity: 'error' });
    expect(canvasIssues[2]?.nodeId).toBeUndefined();
  });

  test('summarizes local contract validation', () => {
    const valid = defaultWorkflowSpec();
    expect(localWorkflowValidation(valid)).toEqual([]);
    const broken = { ...valid, graph: { ...valid.graph, nodes: [] } };
    const issues = localWorkflowValidation(broken);
    expect(issues.length).toBeGreaterThan(0);
    const summary = summarizeWorkflowValidation(broken, issues);
    expect(summary.errors).toBeGreaterThan(0);
    expect(summary.canvasIssues.length).toBe(issues.length);
  });
});
