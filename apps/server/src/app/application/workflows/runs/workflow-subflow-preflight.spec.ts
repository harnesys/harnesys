import { describe, expect, test } from 'bun:test';
import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import {
  edge,
  endNode,
  makeSpec,
  SUBFLOW_ID,
  startNode,
  WORKFLOW_ID,
} from './workflow-spec.fixtures.ts';

function childScriptsSpec(env?: Record<string, string>): WorkflowSpec {
  const second: WorkflowNode = {
    id: 'second',
    type: 'script',
    command: 'echo second',
    shell: 'bash',
    timeoutS: 30,
    ...(env === undefined ? {} : { env }),
  };
  return makeSpec({
    name: 'Child scripts',
    inputs: { type: 'object' },
    nodes: [
      startNode(),
      {
        id: 'first',
        type: 'script',
        command: 'echo first',
        shell: 'bash',
        timeoutS: 30,
      },
      second,
      endNode(),
    ],
    edges: [edge('start', 'first'), edge('first', 'second'), edge('second', 'end')],
  });
}

function parentSubflowSpec(childId = SUBFLOW_ID, childVersionId?: string): WorkflowSpec {
  return makeSpec({
    name: 'Parent subflow',
    inputs: { type: 'object' },
    nodes: [
      startNode(),
      {
        id: 'call',
        type: 'subflow',
        workflowId: childId,
        inputs: {},
        ...(childVersionId === undefined ? {} : { versionId: childVersionId }),
      },
      endNode(),
    ],
    edges: [edge('start', 'call'), edge('call', 'end')],
  });
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  return await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
}

describe('workflow subflow preflight expansion', () => {
  test('launcher does not require confirmation for a deterministic workflow', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        name: 'Deterministic',
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'shape', type: 'transform', code: 'return { ok: true };' },
          endNode(),
        ],
        edges: [edge('start', 'shape'), edge('shape', 'end')],
      }),
    );
    const started = await h.start(WORKFLOW_ID, {}, { confirm: false });
    await h.driveUntil(async () => (await h.run(started.id)).status === 'completed');
    expect((await h.run(started.id)).status).toBe('completed');
  });

  test('launcher requires confirmation for nested subflow scripts', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(SUBFLOW_ID, childScriptsSpec());
    h.registerWorkflow(WORKFLOW_ID, parentSubflowSpec());

    const error = await captureError(h.start(WORKFLOW_ID, {}, { confirm: false }));
    expect(error).toMatchObject({ errorCode: 'confirmation_required', status: 409 });
    const details = (
      error as {
        details?: {
          code?: string;
          confirmationRequired?: boolean;
          scripts?: Array<{ nodeId: string; command: string }>;
        };
      }
    ).details;
    expect(details?.code).toBe('confirmation_required');
    expect(details?.confirmationRequired).toBe(true);
    expect(details?.scripts).toHaveLength(2);
    expect(details?.scripts?.map((script) => script.command)).toEqual([
      'echo first',
      'echo second',
    ]);
    expect((await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } })).items).toHaveLength(
      0,
    );

    const started = await h.start(WORKFLOW_ID, {}, { confirm: true });
    await h.driveUntil(async () => (await h.run(started.id)).status === 'completed');
    expect((await h.run(started.id)).status).toBe('completed');
    expect(h.scripts.executes).toHaveLength(2);
  });

  test('launcher rejects missing nested subflow dependencies at preflight', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(WORKFLOW_ID, parentSubflowSpec());

    const error = await captureError(h.start(WORKFLOW_ID, {}));
    const details = (
      error as {
        details?: {
          code?: string;
          warnings?: Array<{ code: string; severity: string; nodeId?: string }>;
        };
      }
    ).details;
    expect(details?.code).toBe('validation_error');
    expect(details?.warnings).toContainEqual(
      expect.objectContaining({
        code: 'subflow_dependency_missing',
        severity: 'error',
        nodeId: 'call',
      }),
    );
    expect((await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } })).items).toHaveLength(
      0,
    );
  });

  test('launcher rejects nested subflow vault references before starting a run', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(SUBFLOW_ID, childScriptsSpec({ TOKEN: 'secret:NOPE' }));
    h.registerWorkflow(WORKFLOW_ID, parentSubflowSpec());

    const error = await captureError(h.start(WORKFLOW_ID, {}));
    const details = (
      error as {
        details?: {
          code?: string;
          warnings?: Array<{ code: string; severity: string; nodeId?: string }>;
        };
      }
    ).details;
    expect(details?.code).toBe('validation_error');
    expect(details?.warnings).toContainEqual(
      expect.objectContaining({
        code: 'vault_secret_missing',
        severity: 'error',
        nodeId: 'second',
      }),
    );
    expect((await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } })).items).toHaveLength(
      0,
    );
  });
});
