import { describe, expect, test } from 'bun:test';
import {
  WORKFLOW_FANOUT_MAX_ITEMS,
  WORKFLOW_NODE_TYPES,
  WorkflowNodeSchema,
  WorkflowSpecSchema,
} from '@harnesys/contracts';
import {
  createWorkflowNodeForAdd,
  defaultWorkflowNode,
  defaultWorkflowSpec,
  emptyWorkflowSubgraph,
  nextWorkflowNodeId,
  WORKFLOW_NODE_CATALOG,
  workflowNodeAddBlockedReason,
  workflowNodeCatalogInfo,
  workflowNodeSlug,
} from './workflow-catalog';

describe('workflow node catalog', () => {
  test('covers every node type exactly once', () => {
    expect(WORKFLOW_NODE_CATALOG.map((entry) => entry.type).sort()).toEqual(
      [...WORKFLOW_NODE_TYPES].sort(),
    );
    expect(new Set(WORKFLOW_NODE_CATALOG.map((entry) => entry.type)).size).toBe(
      WORKFLOW_NODE_TYPES.length,
    );
    expect(workflowNodeCatalogInfo('agent').group).toBe('steps');
    expect(workflowNodeCatalogInfo('decision').group).toBe('steps');
    expect(workflowNodeCatalogInfo('foreach').description.length).toBeGreaterThan(0);
  });

  test('default node for every type satisfies the contract node schema', () => {
    for (const type of WORKFLOW_NODE_TYPES) {
      const node = defaultWorkflowNode(type, `node-${workflowNodeSlug(type)}`);
      const parsed = WorkflowNodeSchema.safeParse(node);
      expect(parsed.success ? null : parsed.error.message).toBeNull();
    }
    expect(
      defaultWorkflowNode('agent', 'agent-1', { agentId: '11111111-1111-4111-8111-111111111111' }),
    ).toMatchObject({
      agentId: '11111111-1111-4111-8111-111111111111',
    });
    expect(defaultWorkflowNode('foreach', 'each')).toMatchObject({
      maxItems: WORKFLOW_FANOUT_MAX_ITEMS,
      body: { nodes: [{ id: 'start' }, { id: 'end' }], edges: [{ id: 'edge-start-end' }] },
    });
    expect(defaultWorkflowNode('decision', 'decision')).toMatchObject({
      type: 'decision',
      state: { text: '{{ inputs }}' },
      questions: {
        classification: {
          type: 'choice',
          instructions: 'Classify the input',
          criteria: { a: 'Option A', b: 'Option B' },
        },
      },
    });
    expect(
      defaultWorkflowNode('subflow', 'call', {
        workflowId: '11111111-1111-4111-8111-111111111111',
      }),
    ).toMatchObject({ workflowId: '11111111-1111-4111-8111-111111111111' });
  });

  test('blocks duplicate start nodes and subflows without a target workflow', () => {
    const graph = emptyWorkflowSubgraph();
    expect(workflowNodeAddBlockedReason('start', graph)).toContain('one start node');
    expect(workflowNodeAddBlockedReason('note', graph)).toBeNull();
    expect(workflowNodeAddBlockedReason('subflow', graph, { hasWorkflowTarget: false })).toContain(
      'No other workflow',
    );
    expect(workflowNodeAddBlockedReason('subflow', graph, { hasWorkflowTarget: true })).toBeNull();
    expect(
      workflowNodeAddBlockedReason('start', {
        nodes: [{ id: 'end', type: 'end' }],
        edges: [],
      }),
    ).toBeNull();
  });

  test('creates addable nodes with the first workflow and agent defaults', () => {
    const graph = emptyWorkflowSubgraph();
    const added = createWorkflowNodeForAdd('subflow', graph, {
      workflowOptions: [{ id: '11111111-1111-4111-8111-111111111111' }],
    });
    expect(added).toMatchObject({
      ok: true,
      node: { type: 'subflow', workflowId: '11111111-1111-4111-8111-111111111111' },
    });
    expect(
      createWorkflowNodeForAdd('agent', graph, {
        agents: [{ id: '22222222-2222-4222-8222-222222222222' }],
      }),
    ).toMatchObject({
      ok: true,
      node: { type: 'agent', agentId: '22222222-2222-4222-8222-222222222222' },
    });
    expect(createWorkflowNodeForAdd('start', graph)).toMatchObject({ ok: false });
    expect(createWorkflowNodeForAdd('subflow', graph, { workflowOptions: [] })).toMatchObject({
      ok: false,
    });
  });

  test('default spec is a valid start -> end workflow', () => {
    const spec = defaultWorkflowSpec('Audit');
    expect(spec.meta.name).toBe('Audit');
    expect(spec.graph).toEqual(emptyWorkflowSubgraph());
    const parsed = WorkflowSpecSchema.safeParse(spec);
    expect(parsed.success ? null : parsed.error.message).toBeNull();
  });

  test('generates unique node ids', () => {
    expect(nextWorkflowNodeId('agent', [])).toBe('agent');
    expect(nextWorkflowNodeId('agent', ['agent'])).toBe('agent-2');
    expect(nextWorkflowNodeId('agent', ['agent', 'agent-2'])).toBe('agent-3');
    expect(nextWorkflowNodeId('issueOp', [])).toBe('issue-op');
    expect(nextWorkflowNodeId('decision', [])).toBe('decision');
    expect(nextWorkflowNodeId('decision', ['decision'])).toBe('decision-2');
  });
});
