import { describe, expect, test } from 'bun:test';
import { UpdateWorkflowBodySchema, type WorkflowSpec } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import {
  AGENT_ID,
  ctx,
  FakePort,
  lastCall,
  RUN_ID,
  SCOPE,
  toolOf,
  toolsOf,
  validSpec,
  WORKFLOW_ID,
  workflowDefinition,
  workflowVersion,
} from './tools-test-fixtures.ts';

describe('workflow_def get projection and update specPatch', () => {
  test('workflow_def action get projects large specs via summary/nodeIds or auto-projection', async () => {
    const port = new FakePort();
    const spec = validSpec();
    const definition = workflowDefinition({
      draft: workflowVersion({ status: 'draft', spec }),
      activeVersion: workflowVersion({ spec }),
    });
    port.getWorkflow = async () => {
      port.calls.push({ method: 'getWorkflow', args: [SCOPE, WORKFLOW_ID] });
      return { definition } as never;
    };
    const tool = toolOf(port, 'workflow_def');

    const summary = (await tool.execute(
      { action: 'get', workflowId: WORKFLOW_ID, summary: true },
      ctx,
    )) as {
      definition: { draft?: { spec?: unknown } };
      specSummary: { nodeCount: number; nodes: Array<{ id: string }> };
    };
    expect(summary.definition.draft?.spec).toBeUndefined();
    expect(summary.specSummary.nodeCount).toBe(3);
    expect(summary.specSummary.nodes.map((node) => node.id)).toEqual(['start', 'work', 'done']);

    const projected = (await tool.execute(
      { action: 'get', workflowId: WORKFLOW_ID, nodeIds: ['work'] },
      ctx,
    )) as {
      definition: {
        draft?: { spec: { graph: { nodes: Array<{ id: string }>; edges: unknown[] } } };
      };
      projection: { nodeIds: string[]; matchedNodeIds: string[]; omittedNodes: number };
    };
    expect(projected.definition.draft?.spec.graph.nodes.map((node) => node.id)).toEqual(['work']);
    expect(projected.definition.draft?.spec.graph.edges).toEqual([]);
    expect(projected.projection).toEqual({
      nodeIds: ['work'],
      matchedNodeIds: ['work'],
      omittedNodes: 2,
    });

    const combined = (await tool.execute(
      { action: 'get', workflowId: WORKFLOW_ID, summary: true, nodeIds: ['work'] },
      ctx,
    )) as { code: string };
    expect(combined.code).toBe('workflow_input_invalid');

    const bigSpec = validSpec();
    bigSpec.graph.nodes[1] = {
      ...bigSpec.graph.nodes[1],
      type: 'agent',
      agentId: AGENT_ID,
      prompt: 'x'.repeat(30_000),
    } as never;
    port.getWorkflow = async () =>
      ({
        definition: workflowDefinition({
          draft: workflowVersion({ status: 'draft', spec: bigSpec }),
          activeVersion: workflowVersion({ spec: bigSpec }),
        }),
      }) as never;
    const auto = (await tool.execute({ action: 'get', workflowId: WORKFLOW_ID }, ctx)) as {
      autoProjected: boolean;
      originalChars: number;
      specSummary: { nodeCount: number };
      hint: string;
      definition: { draft?: { spec?: unknown } };
    };
    expect(auto.autoProjected).toBe(true);
    expect(auto.originalChars).toBeGreaterThan(24_000);
    expect(auto.specSummary.nodeCount).toBe(3);
    expect(auto.hint).toContain('nodeIds');
    expect(auto.definition.draft?.spec).toBeUndefined();
  });

  test('workflow_def action update applies specPatch to the current draft before validation', async () => {
    const port = new FakePort();
    const draftSpec = validSpec();
    draftSpec.meta.description = 'old';
    port.getWorkflow = async () =>
      ({
        definition: workflowDefinition({
          draft: workflowVersion({ status: 'draft', spec: draftSpec }),
          activeVersion: workflowVersion({ spec: draftSpec }),
        }),
      }) as never;
    const tool = toolOf(port, 'workflow_def');
    const updated = (await tool.execute(
      {
        action: 'update',
        workflowId: WORKFLOW_ID,
        specPatch: [{ op: 'replace', path: '/meta/description', value: 'new description' }],
      },
      ctx,
    )) as { definition: unknown };
    expect(updated.definition).toBeDefined();
    const [, id, body] = lastCall(port, 'updateWorkflow') as [CapabilityScope, string, unknown];
    expect(id).toBe(WORKFLOW_ID);
    const parsedBody = UpdateWorkflowBodySchema.parse(body);
    const spec = parsedBody.spec as WorkflowSpec;
    expect(spec.meta.description).toBe('new description');
    expect(draftSpec.meta.description).toBe('old');
    const added = (await tool.execute(
      {
        action: 'update',
        workflowId: WORKFLOW_ID,
        specPatch: [{ op: 'replace', path: '/meta/icon', value: 'audit' }],
      },
      ctx,
    )) as { definition: unknown };
    expect(added.definition).toBeDefined();

    const both = (await tool.execute(
      {
        action: 'update',
        workflowId: WORKFLOW_ID,
        spec: validSpec(),
        specPatch: [{ op: 'replace', path: '/meta/description', value: 'x' }],
      },
      ctx,
    )) as { code: string };
    expect(both.code).toBe('workflow_input_invalid');

    const before = port.calls.filter((call) => call.method === 'updateWorkflow').length;
    const badPatch = (await tool.execute(
      {
        action: 'update',
        workflowId: WORKFLOW_ID,
        specPatch: [{ op: 'replace', path: '/graph/nodes/999/prompt', value: 'x' }],
      },
      ctx,
    )) as { code: string; details?: { issues: Array<{ code?: string }> } };
    expect(badPatch.code).toBe('workflow_input_invalid');
    expect(badPatch.details?.issues[0]?.code).toBe('invalid_patch');
    expect(port.calls.filter((call) => call.method === 'updateWorkflow').length).toBe(before);

    const invalidAfterPatch = (await tool.execute(
      {
        action: 'update',
        workflowId: WORKFLOW_ID,
        specPatch: [{ op: 'replace', path: '/meta/name', value: '' }],
      },
      ctx,
    )) as { code: string };
    expect(invalidAfterPatch.code).toBe('workflow_validation_failed');
  });

  test('workflow_run_admin status include accepts failedSteps projection', () => {
    const tools = toolsOf(new FakePort());
    const admin = tools.find((entry) => entry.name === 'workflow_run_admin');
    expect(
      validateToolInput(admin?.input, {
        action: 'status',
        runId: RUN_ID,
        include: ['failedSteps'],
      }).ok,
    ).toBe(true);
  });
});
