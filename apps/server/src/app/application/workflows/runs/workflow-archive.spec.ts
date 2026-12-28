import { describe, expect, test } from 'bun:test';
import { memoryThread } from '../../threads/thread.fakes.ts';
import { agentState } from './workflow-runtime.fakes.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from './workflow-spec.fixtures.ts';

function transformSpec() {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [
      startNode(),
      { id: 'compute', type: 'transform', code: 'return { value: 1 };' },
      endNode('end', { value: '{{ steps.compute.output.value }}' }),
    ],
    edges: [edge('start', 'compute'), edge('compute', 'end')],
  });
}

function agentSpec() {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [
      startNode(),
      { id: 'work', type: 'agent', agentId: AGENT_ID, prompt: 'do work' },
      endNode('end', { out: '{{ steps.work.output.ok }}' }),
    ],
    edges: [edge('start', 'work'), edge('work', 'end')],
  });
}

function principalFor(h: ReturnType<typeof createRuntimeHarness>) {
  return {
    kind: 'user' as const,
    userId: h.userId,
    capabilities: ['desk.read', 'desk.write'],
    orgId: h.orgId,
    isHostAdmin: false,
  };
}

describe('workflow run archive', () => {
  test('archive cancels an active run, archives linked threads and hides it from default lists', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('queued', {
        threadId: `thread-${request.workflowRunId}-1`,
        runId: `child-${request.workflowRunId}-1`,
      });
    h.registerWorkflow(WORKFLOW_ID, agentSpec());
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect((await h.run(run.id)).status).toBe('running');
    const threadId = 'thread-workflow-1';
    h.threadRecords.set(
      threadId,
      memoryThread({
        id: threadId,
        orgId: h.orgId,
        kind: 'workflow',
        metadata: { workflow: { runId: run.id } },
      }),
    );

    const archived = await h.setRunArchive.execute({
      orgId: h.orgId,
      runId: run.id,
      archived: true,
      principal: principalFor(h),
    });
    expect(archived.run.status).toBe('cancelled');
    expect(archived.run.outcome).toBe('cancelled');
    expect(archived.run.stopReason).toBe('user-cancel');
    expect(archived.run.archivedAt).not.toBeNull();
    expect(h.agentSteps.cancels).toHaveLength(1);
    expect(h.threadRecords.get(threadId)?.archivedAt).not.toBeNull();
    expect(h.audit.rows.at(-1)).toMatchObject({
      action: 'workflow.run.archive',
      resource: `workflow_run:${run.id}`,
      result: 'ok',
    });
    expect(h.emitted.at(-1)).toMatchObject({ type: 'run', action: 'updated', run: { id: run.id } });

    const defaultList = await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } });
    expect(defaultList.items.map((item) => item.id)).not.toContain(run.id);
    const allList = await h.listRuns.execute({
      orgId: h.orgId,
      query: { limit: 50, includeArchived: 'true' },
    });
    expect(allList.items.map((item) => item.id)).toContain(run.id);
    expect(allList.items.find((item) => item.id === run.id)?.archivedAt).toBe(
      archived.run.archivedAt,
    );

    const restored = await h.setRunArchive.execute({
      orgId: h.orgId,
      runId: run.id,
      archived: false,
      principal: principalFor(h),
    });
    expect(restored.run.status).toBe('cancelled');
    expect(restored.run.archivedAt).toBeNull();
    expect(h.threadRecords.get(threadId)?.archivedAt).toBeNull();
    expect(h.audit.rows.at(-1)).toMatchObject({ action: 'workflow.run.unarchive' });
    expect(
      (await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } })).items.map(
        (item) => item.id,
      ),
    ).toContain(run.id);
  });

  test('archiving a terminal run preserves its status and unarchive does not change status', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(WORKFLOW_ID, transformSpec());
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const threadId = 'thread-workflow-terminal';
    h.threadRecords.set(
      threadId,
      memoryThread({
        id: threadId,
        orgId: h.orgId,
        kind: 'workflow',
        metadata: { workflow: { runId: run.id } },
      }),
    );

    const archived = await h.setRunArchive.execute({
      orgId: h.orgId,
      runId: run.id,
      archived: true,
    });
    expect(archived.run.status).toBe('completed');
    expect(archived.run.archivedAt).not.toBeNull();
    expect(h.threadRecords.get(threadId)?.archivedAt).not.toBeNull();

    const restored = await h.setRunArchive.execute({
      orgId: h.orgId,
      runId: run.id,
      archived: false,
    });
    expect(restored.run.status).toBe('completed');
    expect(restored.run.archivedAt).toBeNull();
    expect(h.threadRecords.get(threadId)?.archivedAt).toBeNull();

    await expect(
      h.setRunArchive.execute({ orgId: h.orgId, runId: crypto.randomUUID(), archived: true }),
    ).rejects.toMatchObject({ errorCode: 'ENTITY_NOT_FOUND' });
  });
});
