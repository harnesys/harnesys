import { describe, expect, test } from 'bun:test';
import { type WorkflowSpec, WorkflowSpecSchema } from '@harnesys/contracts';
import {
  ctx,
  FakePort,
  toolOf,
  WORKFLOW_ID,
  workflowDefinition,
  workflowVersion,
} from './tools-test-fixtures.ts';

function subflowParentSpec(workflowId: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name: 'Subflow parent' },
    inputs: {},
    outputs: {},
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'call', type: 'subflow', workflowId, inputs: {} },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'call' },
        { id: 'e2', from: 'call', fromHandle: 'out', to: 'done' },
      ],
    },
  };
}

function specWithCalls(workflowIds: string[]): WorkflowSpec {
  const nodes: Array<Record<string, unknown>> = [{ id: 'start', type: 'start' }];
  const edges: Array<Record<string, unknown>> = [];
  let previous = 'start';
  workflowIds.forEach((workflowId, index) => {
    const id = `call${index}`;
    nodes.push({ id, type: 'subflow', workflowId, inputs: {} });
    edges.push({ id: `e${index}`, from: previous, fromHandle: 'out', to: id });
    previous = id;
  });
  nodes.push({ id: 'done', type: 'end' });
  edges.push({ id: 'e-end', from: previous, fromHandle: 'out', to: 'done' });
  return WorkflowSpecSchema.parse({ meta: { name: 'Spec' }, graph: { nodes, edges } });
}

function installPublished(
  port: FakePort,
  entries: ReadonlyArray<{ id: string; spec: WorkflowSpec }>,
): void {
  for (const entry of entries) {
    const versionId = crypto.randomUUID();
    const version = workflowVersion({
      id: versionId,
      definitionId: entry.id,
      status: 'published',
      spec: entry.spec,
    });
    port.workflowById.set(
      entry.id,
      workflowDefinition({
        id: entry.id,
        status: 'active',
        activeVersionId: versionId,
        activeVersion: version,
      }),
    );
    port.workflowVersionById.set(`${entry.id}:${versionId}`, version);
  }
}

describe('workflow_def action validate subflow link checks', () => {
  test('flags workflows that are unknown or have no published version', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_def');
    const unpublished = (await tool.execute(
      { action: 'validate', spec: subflowParentSpec(WORKFLOW_ID) },
      ctx,
    )) as {
      valid: boolean;
      issues: Array<{ code: string; nodeId?: string; action?: string }>;
    };
    expect(unpublished.valid).toBe(false);
    const issue = unpublished.issues.find((entry) => entry.code === 'unknown_subflow_workflow');
    expect(issue).toMatchObject({ nodeId: 'call' });
    expect(issue?.action).toBeTruthy();
    expect(port.calls.some((call) => call.method === 'getWorkflow')).toBe(true);

    const missingPort = new FakePort();
    missingPort.failWorkflowLookup = true;
    const missing = (await toolOf(missingPort, 'workflow_def').execute(
      { action: 'validate', spec: subflowParentSpec(crypto.randomUUID()) },
      ctx,
    )) as { valid: boolean; issues: Array<{ code: string; message: string }> };
    expect(missing.valid).toBe(false);
    expect(missing.issues.some((entry) => entry.code === 'unknown_subflow_workflow')).toBe(true);
  });

  test('flags mutual subflow cycles and accepts a non-cyclic chain', async () => {
    const aId = crypto.randomUUID();
    const bId = crypto.randomUUID();
    const port = new FakePort();
    installPublished(port, [
      { id: aId, spec: specWithCalls([bId]) },
      { id: bId, spec: specWithCalls([aId]) },
    ]);
    const cyclic = (await toolOf(port, 'workflow_def').execute(
      { action: 'validate', spec: subflowParentSpec(aId) },
      ctx,
    )) as {
      valid: boolean;
      issues: Array<{
        code: string;
        nodeId?: string;
        path?: unknown[];
        action?: string;
      }>;
    };
    expect(cyclic.valid).toBe(false);
    const issue = cyclic.issues.find((entry) => entry.code === 'subflow_cycle');
    expect(issue).toMatchObject({
      nodeId: 'call',
      path: ['graph', 'nodes', 1, 'workflowId'],
    });
    expect(issue?.action).toBeTruthy();

    const cId = crypto.randomUUID();
    const dId = crypto.randomUUID();
    const validPort = new FakePort();
    installPublished(validPort, [
      { id: cId, spec: specWithCalls([dId]) },
      { id: dId, spec: specWithCalls([]) },
    ]);
    const valid = (await toolOf(validPort, 'workflow_def').execute(
      { action: 'validate', spec: subflowParentSpec(cId) },
      ctx,
    )) as { valid: boolean; issues: unknown[] };
    expect(valid).toEqual({ valid: true, issues: [] });
  });

  test('uses workflowId context to catch candidate mutual cycles and allows direct self-reference', async () => {
    const aId = crypto.randomUUID();
    const bId = crypto.randomUUID();
    const port = new FakePort();
    installPublished(port, [
      { id: aId, spec: specWithCalls([]) },
      { id: bId, spec: specWithCalls([aId]) },
    ]);
    const tool = toolOf(port, 'workflow_def');
    const candidateA = subflowParentSpec(bId);

    const withContext = (await tool.execute(
      { action: 'validate', spec: candidateA, workflowId: aId },
      ctx,
    )) as {
      valid: boolean;
      issues: Array<{ code: string; nodeId?: string; path?: unknown[]; action?: string }>;
    };
    expect(withContext.valid).toBe(false);
    const cycle = withContext.issues.find((entry) => entry.code === 'subflow_cycle');
    expect(cycle).toMatchObject({
      nodeId: 'call',
      path: ['graph', 'nodes', 1, 'workflowId'],
    });
    expect(cycle?.action).toBeTruthy();

    const withoutContext = (await tool.execute({ action: 'validate', spec: candidateA }, ctx)) as {
      valid: boolean;
      issues: unknown[];
    };
    expect(withoutContext).toEqual({ valid: true, issues: [] });

    const selfReference = (await tool.execute(
      { action: 'validate', spec: subflowParentSpec(aId), workflowId: aId },
      ctx,
    )) as { valid: boolean; issues: unknown[] };
    expect(selfReference).toEqual({ valid: true, issues: [] });

    const validPort = new FakePort();
    const cId = crypto.randomUUID();
    const dId = crypto.randomUUID();
    installPublished(validPort, [
      { id: cId, spec: specWithCalls([dId]) },
      { id: dId, spec: specWithCalls([]) },
    ]);
    const valid = (await toolOf(validPort, 'workflow_def').execute(
      { action: 'validate', spec: subflowParentSpec(cId), workflowId: aId },
      ctx,
    )) as { valid: boolean; issues: unknown[] };
    expect(valid).toEqual({ valid: true, issues: [] });
  });
});
