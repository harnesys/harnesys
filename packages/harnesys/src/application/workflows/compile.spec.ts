import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph, WorkflowSpec } from '@harnesys/contracts';
import {
  buildWorkflowDryRun,
  compileWorkflow,
  parseWorkflowSpec,
  preflightWorkflow,
  resolveCompiledRoute,
  workflowSpecHash,
  WorkflowValidationError,
} from './index.ts';

const AGENT_A = '11111111-1111-4111-8111-111111111111';
const AGENT_B = '22222222-2222-4222-8222-222222222222';

function graph(nodes: unknown[], edges: unknown[]): WorkflowGraph {
  return { nodes, edges } as WorkflowGraph;
}

function specOf(value: WorkflowGraph, extra: Record<string, unknown> = {}): WorkflowSpec {
  return parseWorkflowSpec({ meta: { name: 'Test' }, graph: value, ...extra });
}

function foreachSpec(maxItems = 4096): WorkflowSpec {
  return specOf(
    graph(
      [
        { id: 'start', type: 'start' },
        {
          id: 'audit',
          type: 'foreach',
          items: 'inputs.files',
          maxItems,
          body: graph(
            [
              { id: 'bs', type: 'start' },
              { id: 'verify', type: 'agent', prompt: 'Verify', agentId: AGENT_A },
              { id: 'be', type: 'end' },
            ],
            [
              { id: 'b1', from: 'bs', fromHandle: 'out', to: 'verify' },
              { id: 'b2', from: 'verify', fromHandle: 'out', to: 'be' },
            ],
          ),
        },
        { id: 'done', type: 'end' },
      ],
      [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'audit' },
        { id: 'e2', from: 'audit', fromHandle: 'done', to: 'done' },
        { id: 'e3', from: 'audit', fromHandle: 'empty', to: 'done' },
      ],
    ),
    {
      inputs: {
        type: 'object',
        properties: { files: { type: 'array' } },
        required: ['files'],
      },
    },
  );
}

describe('compileWorkflow', () => {
  test('normalizes order, routes, handles and capabilities', () => {
    const spec = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'route',
            type: 'branch',
            cases: [
              { id: 'yes', when: 'inputs.flag' },
              { id: 'no', when: '!inputs.flag' },
            ],
          },
          {
            id: 'work',
            type: 'agent',
            prompt: 'Do work',
            agentId: AGENT_A,
            tools: ['read', 'write'],
            workspace: { kind: 'worktree', sourceId: 'src-1', worktreeId: 'wt-1' },
          },
          { id: 'shell', type: 'script', command: 'echo hi' },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'route' },
          { id: 'e2', from: 'route', fromHandle: 'case:yes', to: 'work' },
          { id: 'e3', from: 'route', fromHandle: 'default', to: 'shell' },
          { id: 'e4', from: 'work', fromHandle: 'out', to: 'done' },
          { id: 'e5', from: 'shell', fromHandle: 'out', to: 'done' },
        ],
      ),
    );
    const plan = compileWorkflow(spec);
    expect(plan.graph.startId).toBe('start');
    expect(plan.graph.endIds).toEqual(['done']);
    expect(plan.graph.pathPrefix).toBe('root');
    expect(plan.graph.order).toEqual(['start', 'route', 'work', 'shell', 'done']);
    expect(plan.graph.nodes.route?.handles).toEqual([
      'default',
      'case:yes',
      'case:no',
    ]);
    expect(plan.graph.nodes.route?.route).toEqual({
      'case:yes': 'work',
      default: 'shell',
    });
    expect(resolveCompiledRoute(plan.graph, 'route', 'case:yes')).toBe('work');
    expect(resolveCompiledRoute(plan.graph, 'route', 'out')).toBeUndefined();
    expect(plan.graph.nodes.work?.segment).toBe('agent:work');
    expect(plan.capabilities.usesScripts).toBe(true);
    expect(plan.capabilities.usesWorktrees).toBe(true);
    expect(plan.capabilities.tools).toEqual(['read', 'write']);
    expect(plan.capabilities.agents).toEqual([{ agentId: AGENT_A, nodeIds: ['work'] }]);
  });

  test('compiles nested foreach/loop/parallel containers with path prefixes', () => {
    const spec = specOf(
      graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'fan',
            type: 'parallel',
            branches: [
              {
                id: 'left',
                graph: graph(
                  [
                    { id: 's1', type: 'start' },
                    { id: 'a', type: 'agent', prompt: 'A', agentId: AGENT_A },
                    { id: 'e1', type: 'end' },
                  ],
                  [
                    { id: 'l1', from: 's1', fromHandle: 'out', to: 'a' },
                    { id: 'l2', from: 'a', fromHandle: 'out', to: 'e1' },
                  ],
                ),
              },
              {
                id: 'right',
                graph: graph(
                  [
                    { id: 's2', type: 'start' },
                    {
                      id: 'loop',
                      type: 'loop',
                      until: 'iteration >= 1',
                      maxIterations: 2,
                      body: graph(
                        [
                          { id: 's3', type: 'start' },
                          { id: 'b', type: 'agent', prompt: 'B', agentId: AGENT_B },
                          { id: 'e3', type: 'end' },
                        ],
                        [
                          { id: 'r1', from: 's3', fromHandle: 'out', to: 'b' },
                          { id: 'r2', from: 'b', fromHandle: 'out', to: 'e3' },
                        ],
                      ),
                    },
                    { id: 'e2', type: 'end' },
                  ],
                  [
                    { id: 'r0', from: 's2', fromHandle: 'out', to: 'loop' },
                    { id: 'r3', from: 'loop', fromHandle: 'done', to: 'e2' },
                  ],
                ),
              },
            ],
          },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'fan' },
          { id: 'e2', from: 'fan', fromHandle: 'done', to: 'done' },
        ],
      ),
    );
    const plan = compileWorkflow(spec);
    const parallel = plan.graph.nodes.fan;
    expect(parallel?.branches?.map((branch) => branch.id)).toEqual(['left', 'right']);
    expect(parallel?.branches?.[0]?.graph.pathPrefix).toBe('root/parallel:fan/branch:left');
    const loop = parallel?.branches?.[1]?.graph.nodes.loop;
    expect(loop?.body?.pathPrefix).toBe('root/parallel:fan/branch:right/loop:loop');
    expect(plan.capabilities.agents.map((entry) => entry.agentId)).toEqual([
      AGENT_A,
      AGENT_B,
    ]);
  });

  test('hashes specs ignoring layout and rejects invalid specs', () => {
    const baseGraph = graph(
      [
        { id: 'start', type: 'start' },
        { id: 'done', type: 'end' },
      ],
      [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
    );
    const base = specOf(baseGraph);
    const withLayout = specOf({
      ...baseGraph,
      layout: { nodes: { start: { x: 1, y: 2 } } },
    });
    expect(workflowSpecHash(base)).toBe(workflowSpecHash(withLayout));
    expect(workflowSpecHash(base).startsWith('sha256:')).toBe(true);
    const invalid = { meta: { name: 'Bad' }, graph: { nodes: [], edges: [] } };
    expect(() => compileWorkflow(invalid as unknown as WorkflowSpec)).toThrow(
      WorkflowValidationError,
    );
  });
});
