import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_WORKFLOW_LIMITS,
  WORKFLOW_AGENT_CONCURRENCY_DEFAULT,
  WORKFLOW_AGENT_CONCURRENCY_MAX,
  WORKFLOW_AGENT_CONCURRENCY_MIN,
  WORKFLOW_FANOUT_MAX_ITEMS,
  WORKFLOW_MAX_AGENT_CALLS,
  WORKFLOW_SCHEMA_REPAIR_MAX_ATTEMPTS,
  WORKFLOW_STALL_RESTART_MAX_ATTEMPTS,
  WORKFLOW_WAIT_MAX_MS,
} from './workflows-common.ts';
import { WorkflowSpecSchema } from './workflows-spec.ts';
import { isTerminalWorkflowRunStatus, workflowOutcomeOfRunStatus } from './workflows-status.ts';

const AGENT_ID = '11111111-1111-4111-8111-111111111111';
const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';

function graphOf(nodes: unknown[], edges: unknown[]) {
  return { nodes, edges };
}

function minimalGraph() {
  return graphOf(
    [
      { id: 'start', type: 'start' },
      { id: 'done', type: 'end' },
    ],
    [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
  );
}

function minimalSpec() {
  return { meta: { name: 'Audit' }, graph: minimalGraph() };
}

function withNode(node: Record<string, unknown>, extraEdges: Array<Record<string, unknown>> = []) {
  const graph = graphOf(
    [
      { id: 'start', type: 'start' },
      { id: 'step', ...node },
      { id: 'done', type: 'end' },
    ],
    [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'step' }, ...extraEdges],
  );
  return { meta: { name: 'Audit' }, graph };
}

describe('workflow constants and outcomes', () => {
  test('defaults match the plan limits', () => {
    expect(WORKFLOW_FANOUT_MAX_ITEMS).toBe(4096);
    expect(WORKFLOW_MAX_AGENT_CALLS).toBe(1000);
    expect(WORKFLOW_AGENT_CONCURRENCY_DEFAULT).toBe(16);
    expect([WORKFLOW_AGENT_CONCURRENCY_MIN, WORKFLOW_AGENT_CONCURRENCY_MAX]).toEqual([1, 256]);
    expect(WORKFLOW_SCHEMA_REPAIR_MAX_ATTEMPTS).toBe(5);
    expect(WORKFLOW_STALL_RESTART_MAX_ATTEMPTS).toBe(5);
    expect(DEFAULT_WORKFLOW_LIMITS.maxAgentCalls).toBe(1000);
  });

  test('maps terminal statuses and ignores waiting statuses', () => {
    expect(workflowOutcomeOfRunStatus('completed')).toBe('completed');
    expect(workflowOutcomeOfRunStatus('failed')).toBe('failed');
    expect(workflowOutcomeOfRunStatus('cancelled')).toBe('cancelled');
    expect(workflowOutcomeOfRunStatus('timeout')).toBe('timeout');
    expect(workflowOutcomeOfRunStatus('running')).toBeNull();
    expect(workflowOutcomeOfRunStatus('waiting_capacity')).toBeNull();
    expect(isTerminalWorkflowRunStatus('paused')).toBe(false);
    expect(isTerminalWorkflowRunStatus('completed')).toBe(true);
  });
});

describe('workflow spec and nodes', () => {
  test('accepts a minimal spec and fills defaults', () => {
    const parsed = WorkflowSpecSchema.parse(minimalSpec());
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.phases).toEqual([]);
    expect(parsed.inputs).toEqual({});
  });

  test('rejects missing start, duplicate nodes and unknown handles', () => {
    expect(
      WorkflowSpecSchema.safeParse({
        meta: { name: 'Broken' },
        graph: graphOf([{ id: 'done', type: 'end' }], []),
      }).success,
    ).toBe(false);
    expect(
      WorkflowSpecSchema.safeParse({
        meta: { name: 'Broken' },
        graph: graphOf(
          [
            { id: 'start', type: 'start' },
            { id: 'start', type: 'start' },
            { id: 'done', type: 'end' },
          ],
          [],
        ),
      }).success,
    ).toBe(false);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'agent', prompt: 'do it', agentId: AGENT_ID }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode(
          {
            type: 'agent',
            prompt: 'do it',
            agentId: AGENT_ID,
            modeId: 'review',
            skills: ['review', 'org:lint'],
          },
          [{ id: 'e2', from: 'step', fromHandle: 'out', to: 'done' }],
        ),
      ).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'agent', prompt: 'do it', agentId: AGENT_ID, skills: ['bad skill'] }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(false);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'agent', prompt: 'do it', agentId: AGENT_ID, modeId: 'Bad Mode' }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(false);
    expect(
      WorkflowSpecSchema.safeParse({
        meta: { name: 'Bad handle' },
        graph: graphOf(
          [
            { id: 'start', type: 'start' },
            { id: 'done', type: 'end' },
          ],
          [{ id: 'e1', from: 'start', fromHandle: 'error', to: 'done' }],
        ),
      }).success,
    ).toBe(false);
  });

  test('validates branch case handles and duplicate case ids', () => {
    const branch = {
      type: 'branch',
      cases: [
        { id: 'pass', when: 'true' },
        { id: 'fail', when: 'false' },
      ],
    };
    expect(
      WorkflowSpecSchema.safeParse({
        meta: { name: 'Branch' },
        graph: graphOf(
          [
            { id: 'start', type: 'start' },
            { id: 'step', ...branch },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'step' },
            { id: 'e2', from: 'step', fromHandle: 'case:pass', to: 'done' },
          ],
        ),
      }).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse({
        meta: { name: 'Branch' },
        graph: graphOf(
          [
            { id: 'start', type: 'start' },
            { id: 'step', ...branch },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'step' },
            { id: 'e2', from: 'step', fromHandle: 'case:missing', to: 'done' },
          ],
        ),
      }).success,
    ).toBe(false);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({
          type: 'branch',
          cases: [
            { id: 'dup', when: 'true' },
            { id: 'dup', when: 'false' },
          ],
        }),
      ).success,
    ).toBe(false);
  });

  test('accepts foreach, loop and parallel containers with bodies', () => {
    const each = withNode(
      {
        type: 'foreach',
        items: 'inputs.files',
        itemKey: 'path',
        concurrency: 4,
        workspace: { kind: 'worktree-per-item' },
        worktreePolicy: 'cleanup-on-success',
        errorMode: 'collect-errors',
        body: minimalGraph(),
      },
      [{ id: 'e2', from: 'step', fromHandle: 'done', to: 'done' }],
    );
    const parsedEach = WorkflowSpecSchema.parse(each);
    const step = parsedEach.graph.nodes.find((node) => node.id === 'step');
    expect(step?.type === 'foreach' && step.maxItems).toBe(4096);

    const loop = withNode(
      {
        type: 'loop',
        while: 'attempts < 3',
        maxIterations: 3,
        body: minimalGraph(),
      },
      [
        { id: 'e2', from: 'step', fromHandle: 'done', to: 'done' },
        { id: 'e3', from: 'step', fromHandle: 'exhausted', to: 'done' },
      ],
    );
    expect(WorkflowSpecSchema.safeParse(loop).success).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'loop', maxIterations: 3, body: minimalGraph() }),
      ).success,
    ).toBe(false);

    const parallel = withNode(
      {
        type: 'parallel',
        branches: [
          { id: 'a', graph: minimalGraph() },
          { id: 'b', graph: minimalGraph() },
        ],
      },
      [{ id: 'e2', from: 'step', fromHandle: 'done', to: 'done' }],
    );
    expect(WorkflowSpecSchema.safeParse(parallel).success).toBe(true);
  });

  test('validates human, wait, subflow, issueOp, notify, note and fail steps', () => {
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'human', kind: 'approval', title: 'Approve' }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(withNode({ type: 'human', kind: 'form', title: 'Form' }))
        .success,
    ).toBe(false);
    expect(
      WorkflowSpecSchema.safeParse(withNode({ type: 'human', kind: 'question', title: 'Q' }))
        .success,
    ).toBe(false);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'wait', waitFor: { kind: 'timer', durationMs: 60_000 } }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({
          type: 'wait',
          waitFor: { kind: 'timer', durationMs: WORKFLOW_WAIT_MAX_MS + 1 },
        }),
      ).success,
    ).toBe(false);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'subflow', workflowId: WORKFLOW_ID }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'issueOp', operation: 'comment', input: { issueId: 'x', body: 'done' } }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'notify', title: 'Done', text: 'Workflow finished' }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'note', text: 'hello' }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'fail', code: 'workspace_unavailable', message: 'No workspace' }, [
          { id: 'e2', from: 'step', fromHandle: 'error', to: 'done' },
        ]),
      ).success,
    ).toBe(true);
    expect(
      WorkflowSpecSchema.safeParse(
        withNode({ type: 'agent', prompt: 'x', agentId: AGENT_ID }, [
          { id: 'e2', from: 'step', fromHandle: 'out', to: 'done' },
        ]),
      ).success,
    ).toBe(true);
  });

  test('rejects unknown phases and invalid phase references', () => {
    const graph = minimalGraph();
    graph.nodes[1] = { id: 'done', type: 'end', phase: 'missing' } as never;
    expect(WorkflowSpecSchema.safeParse({ meta: { name: 'Phase' }, graph }).success).toBe(false);
    expect(
      WorkflowSpecSchema.safeParse({
        meta: { name: 'Phase' },
        phases: [
          { id: 'p', title: 'One' },
          { id: 'p', title: 'Two' },
        ],
        graph: minimalGraph(),
      }).success,
    ).toBe(false);
  });
});
