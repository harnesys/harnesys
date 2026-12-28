import { describe, expect, test } from 'bun:test';
import type { WorkflowSpec } from '@harnesys/contracts';
import { validateWorkflowSpec } from 'harnesys';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

function normalized(spec: unknown): WorkflowSpec {
  const result = validateWorkflowSpec(spec);
  if (!result.valid || result.spec === undefined) {
    throw new Error(`invalid test spec: ${JSON.stringify(result.issues)}`);
  }
  return result.spec;
}

function workflowSpec(transformCode = 'return { value: 1 };'): WorkflowSpec {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [
      startNode(),
      {
        id: 'approve',
        type: 'human',
        kind: 'approval',
        title: 'Approve',
        allowAttachments: false,
        onTimeout: 'fail',
      },
      { id: 'compute', type: 'transform', code: transformCode },
      endNode('end', { value: '{{ steps.compute.output.value }}' }),
    ],
    edges: [edge('start', 'approve'), edge('approve', 'compute'), edge('compute', 'end')],
  });
}

describe('workflow amendments', () => {
  test('validates patch/derivedSpec, locks started nodes and applies amendment on resume', async () => {
    const h = createRuntimeHarness();
    const spec = workflowSpec();
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect((await h.run(run.id)).status).toBe('waiting');
    const principal = {
      kind: 'user' as const,
      userId: h.userId,
      capabilities: ['desk.write'],
      orgId: h.orgId,
      isHostAdmin: false,
    };

    const lockedDerived = normalized(
      structuredClone({
        ...spec,
        graph: {
          ...spec.graph,
          nodes: spec.graph.nodes.map((node) =>
            node.id === 'approve' ? { ...node, title: 'Changed locked title' } : node,
          ),
        },
      }),
    );
    await expect(
      h.createAmendment.execute({
        orgId: h.orgId,
        runId: run.id,
        body: {
          baseVersionId: run.versionId,
          derivedSpec: lockedDerived,
          patch: [{ op: 'replace', path: '/graph/nodes/1/title', value: 'Changed locked title' }],
        },
        principal,
      }),
    ).rejects.toThrow(/locked/);

    const derived = normalized(workflowSpec('return { value: 99 };'));
    const result = await h.createAmendment.execute({
      orgId: h.orgId,
      runId: run.id,
      body: {
        baseVersionId: run.versionId,
        derivedSpec: derived,
        patch: [{ op: 'replace', path: '/graph/nodes/2/code', value: 'return { value: 99 };' }],
        reason: 'change future step',
      },
      principal,
    });
    expect(result.amendment).toMatchObject({
      runId: run.id,
      baseVersionId: run.versionId,
      previousAmendmentId: null,
      reason: 'change future step',
      createdBy: h.actorRef,
    });
    const updatedRun = await h.run(run.id);
    expect(updatedRun.currentAmendmentId).toBe(result.amendment.id);
    expect((await h.listAmendments.execute({ orgId: h.orgId, runId: run.id })).items).toHaveLength(
      1,
    );
    const tasks = await h.tasks(run.id);
    const task = tasks[0];
    if (task === undefined) {
      throw new Error('expected a human task');
    }
    await h.respondHumanTask.execute({
      orgId: h.orgId,
      taskId: task.id,
      body: { response: { kind: 'approval', decision: 'approved' } },
      principal,
    });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ value: 99 });
    const events = (await h.runEvents(run.id)).map((event) => event.type);
    expect(events).toContain('amendment.created');

    const saved = await h.saveAmendmentAsVersion.execute({
      orgId: h.orgId,
      runId: run.id,
      amendmentId: result.amendment.id,
      actorId: h.actor.id,
    });
    expect(saved.versionId).toBe('00000000-0000-4000-8000-000000000099');
    expect(h.versionWriter.calls).toHaveLength(1);
    expect(h.definitionEmitted).toContainEqual(
      expect.objectContaining({
        type: 'definition',
        action: 'version_saved',
        orgId: h.orgId,
        workflowId: WORKFLOW_ID,
        versionId: saved.versionId,
      }),
    );
  });

  test('rejects amendment when patch result diverges or run is terminal', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(WORKFLOW_ID, workflowSpec());
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    const principal = {
      kind: 'user' as const,
      userId: h.userId,
      capabilities: ['desk.write'],
      orgId: h.orgId,
      isHostAdmin: false,
    };
    const derived = normalized(workflowSpec('return { value: 42 };'));
    await expect(
      h.createAmendment.execute({
        orgId: h.orgId,
        runId: run.id,
        body: {
          baseVersionId: run.versionId,
          derivedSpec: derived,
          patch: [{ op: 'replace', path: '/graph/nodes/2/code', value: 'return { value: 7 };' }],
        },
        principal,
      }),
    ).rejects.toThrow(/does not match derivedSpec/);
    await h.controlRun.execute({
      orgId: h.orgId,
      runId: run.id,
      body: { action: 'stop' },
      principal,
    });
    await expect(
      h.createAmendment.execute({
        orgId: h.orgId,
        runId: run.id,
        body: {
          baseVersionId: run.versionId,
          derivedSpec: derived,
          patch: [],
        },
        principal,
      }),
    ).rejects.toThrow(/already cancelled/);
  });
});
