import { describe, expect, test } from 'bun:test';
import type { WorkflowSpec } from '@harnesys/contracts';
import { defaultWorkflowSpec } from './workflow-catalog';
import {
  localWorkflowValidation,
  mapValidationIssuesToCanvas,
  resolveWorkflowValidationIssueLocation,
  scopeWorkflowIssuesToGraph,
  summarizeWorkflowValidation,
} from './workflow-validation';

function nestedSpec(): WorkflowSpec {
  const spec = defaultWorkflowSpec('Nested');
  return {
    ...spec,
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'each',
          type: 'foreach',
          items: 'inputs.items',
          maxItems: 10,
          errorMode: 'fail-fast',
          streaming: false,
          body: {
            nodes: [
              { id: 'start', type: 'start' },
              { id: 'inner', type: 'note', text: 'Inner', level: 'info' },
              { id: 'end', type: 'end' },
            ],
            edges: [],
          },
        },
        {
          id: 'fan',
          type: 'parallel',
          errorMode: 'fail-fast',
          branches: [
            {
              id: 'left',
              graph: {
                nodes: [
                  { id: 'start', type: 'start' },
                  { id: 'worker', type: 'note', text: 'Work', level: 'info' },
                  { id: 'end', type: 'end' },
                ],
                edges: [],
              },
            },
          ],
        },
        { id: 'end', type: 'end' },
      ],
      edges: [],
    },
  };
}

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

  test('resolves nested foreach and parallel issue paths to drill paths', () => {
    const spec = nestedSpec();
    expect(
      resolveWorkflowValidationIssueLocation(spec, {
        path: ['graph', 'nodes', 1, 'body', 'nodes', 1, 'text'],
      }),
    ).toEqual({ nodeId: 'inner', drillPath: [{ nodeId: 'each' }] });
    expect(
      resolveWorkflowValidationIssueLocation(spec, {
        path: ['graph', 'nodes', 2, 'branches', 0, 'graph', 'nodes', 1, 'text'],
      }),
    ).toEqual({ nodeId: 'worker', drillPath: [{ nodeId: 'fan', branchId: 'left' }] });
  });

  test('resolves nested graph-level paths and explicit nested node ids', () => {
    const spec = nestedSpec();
    expect(
      resolveWorkflowValidationIssueLocation(spec, {
        path: ['graph', 'nodes', 1, 'body', 'nodes'],
      }),
    ).toEqual({ drillPath: [{ nodeId: 'each' }] });
    expect(
      resolveWorkflowValidationIssueLocation(spec, {
        path: [],
        nodeId: 'worker',
      }),
    ).toEqual({ nodeId: 'worker', drillPath: [{ nodeId: 'fan', branchId: 'left' }] });
    expect(
      resolveWorkflowValidationIssueLocation(spec, {
        path: ['meta', 'name'],
      }),
    ).toBeNull();
  });

  test('maps nested validation issue paths to canvas node ids', () => {
    const spec = nestedSpec();
    const canvasIssues = mapValidationIssuesToCanvas(spec, [
      {
        path: ['graph', 'nodes', 1, 'body', 'nodes', 1, 'text'],
        code: 'template_syntax',
        message: 'nested issue',
        severity: 'error',
      },
    ]);
    expect(canvasIssues[0]).toMatchObject({ nodeId: 'inner', path: expect.any(Array) });
  });

  test('scopes nested issues to their visible ancestor containers on the canvas', () => {
    const spec = nestedSpec();
    const issues = mapValidationIssuesToCanvas(spec, [
      {
        path: ['graph', 'nodes', 1, 'body', 'nodes', 1, 'text'],
        code: 'inner',
        message: 'nested issue',
        severity: 'error',
      },
      {
        path: ['graph', 'nodes', 2, 'branches', 0, 'graph', 'nodes', 1, 'text'],
        code: 'branch',
        message: 'branch issue',
        severity: 'warning',
      },
    ]);
    const eachNode = spec.graph.nodes[1];
    const fanNode = spec.graph.nodes[2];
    expect(
      scopeWorkflowIssuesToGraph(spec, issues, [], spec.graph).map((issue) => issue.nodeId),
    ).toEqual(['each', 'fan']);
    const body = eachNode?.type === 'foreach' ? eachNode.body : spec.graph;
    expect(
      scopeWorkflowIssuesToGraph(spec, issues, [{ nodeId: 'each' }], body).map(
        (issue) => issue.nodeId,
      ),
    ).toEqual(['inner']);
    expect(fanNode?.type).toBe('parallel');
  });
});
