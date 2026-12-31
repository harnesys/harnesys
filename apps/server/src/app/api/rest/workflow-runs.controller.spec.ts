import { describe, expect, test } from 'bun:test';
import type { WorkflowSpec } from '@harnesys/contracts';
import { validateWorkflowSpec } from 'harnesys';
import { PermanentlyDeleteWorkflowRunUseCase } from '../../application/workflows/control/permanently-delete-workflow-run.use-case.ts';
import { agentState } from '../../application/workflows/runs/workflow-runtime.fakes.ts';
import { createRuntimeHarness } from '../../application/workflows/runs/workflow-runtime.fixture.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from '../../application/workflows/runs/workflow-spec.fixtures.ts';
import { WorkflowRunsController } from './workflow-runs.controller.ts';

function specWithCode(code: string): WorkflowSpec {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [
      startNode(),
      { id: 'compute', type: 'transform', code },
      endNode('end', { value: '{{ steps.compute.output.value }}' }),
    ],
    edges: [edge('start', 'compute'), edge('compute', 'end')],
  });
}

function normalized(spec: unknown): WorkflowSpec {
  const result = validateWorkflowSpec(spec);
  if (!result.valid || result.spec === undefined) {
    throw new Error(`invalid test spec: ${JSON.stringify(result.issues)}`);
  }
  return result.spec;
}

function controllerFor(h: ReturnType<typeof createRuntimeHarness>): WorkflowRunsController {
  return new WorkflowRunsController(
    h.startRun,
    h.listRuns,
    h.getRun,
    h.getAgentStepExecution,
    h.getLlmStepExecution,
    h.controlRun,
    h.setRunArchive,
    new PermanentlyDeleteWorkflowRunUseCase(h.runs, {
      purgeArchivedWorkflowRun: async () => true,
    }),
    h.retryRun,
    h.retryStep,
    h.createAmendment,
    h.listAmendments,
    h.saveAmendmentAsVersion,
    h.runs,
    h.steps,
    h.humanTaskRepo,
    h.eventRepo,
    h.runtimeEvents,
    h.logger,
  );
}

describe('WorkflowRunsController', () => {
  test('save-as-version route resolves the principal, forwards changeNote and audits', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(WORKFLOW_ID, specWithCode('return { value: 1 };'));
    const run = await h.start(WORKFLOW_ID, {});
    const principal = {
      kind: 'user' as const,
      userId: h.userId,
      capabilities: ['desk.write'],
      orgId: h.orgId,
      isHostAdmin: false,
    };
    const amendment = await h.createAmendment.execute({
      orgId: h.orgId,
      runId: run.id,
      principal,
      body: {
        baseVersionId: run.versionId,
        derivedSpec: normalized(specWithCode('return { value: 2 };')),
        patch: [{ op: 'replace', path: '/graph/nodes/1/code', value: 'return { value: 2 };' }],
      },
    });
    const controller = controllerFor(h);
    const saved = await controller.saveAmendmentAsVersionRoute(
      h.orgId,
      run.id,
      amendment.amendment.id,
      principal,
      { changeNote: '  keep v2  ' },
    );
    expect(saved).toEqual({
      versionId: '00000000-0000-4000-8000-000000000099',
      versionNumber: 2,
    });
    expect(h.versionWriter.calls).toHaveLength(1);
    expect(h.versionWriter.calls[0]).toMatchObject({
      orgId: h.orgId,
      workflowId: WORKFLOW_ID,
      sourceRunId: run.id,
      amendmentId: amendment.amendment.id,
      changeNote: '  keep v2  ',
      actor: h.actorRef,
    });
    expect(h.audit.rows).toContainEqual(
      expect.objectContaining({
        action: 'workflow_amendment_saved_as_version',
        resource: `workflow:${WORKFLOW_ID}:version:00000000-0000-4000-8000-000000000099`,
        actorId: h.actorRef.id,
        result: 'ok',
      }),
    );

    await expect(
      controller.saveAmendmentAsVersionRoute(h.orgId, run.id, crypto.randomUUID(), principal, {}),
    ).rejects.toMatchObject({ errorCode: 'ENTITY_NOT_FOUND' });
    await expect(
      controller.saveAmendmentAsVersionRoute(
        h.orgId,
        crypto.randomUUID(),
        amendment.amendment.id,
        principal,
        {},
      ),
    ).rejects.toMatchObject({ errorCode: 'ENTITY_NOT_FOUND' });
  });

  test('archive and unarchive routes stamp and clear archivedAt', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) =>
      agentState('queued', {
        threadId: `thread-${request.workflowRunId}-1`,
        runId: `child-${request.workflowRunId}-1`,
      });
    h.registerWorkflow(
      WORKFLOW_ID,
      normalized(
        makeSpec({
          inputs: { type: 'object' },
          nodes: [
            startNode(),
            { id: 'work', type: 'agent', agentId: AGENT_ID, prompt: 'go' },
            endNode(),
          ],
          edges: [edge('start', 'work'), edge('work', 'end')],
        }),
      ),
    );
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect((await h.run(run.id)).status).toBe('running');
    const controller = controllerFor(h);
    const principal = {
      kind: 'user' as const,
      userId: h.userId,
      capabilities: ['desk.write'],
      orgId: h.orgId,
      isHostAdmin: false,
    };
    const archived = await controller.archive(h.orgId, run.id, principal);
    expect(archived.run.archivedAt).not.toBeNull();
    expect(archived.run.status).toBe('cancelled');
    expect(
      (await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } })).items.map(
        (item) => item.id,
      ),
    ).not.toContain(run.id);
    const restored = await controller.unarchive(h.orgId, run.id, principal);
    expect(restored.run.archivedAt).toBeNull();
    expect(restored.run.status).toBe('cancelled');
    expect(
      (await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } })).items.map(
        (item) => item.id,
      ),
    ).toContain(run.id);
  });

  test('agent step execution route decodes the path key and validates the attempt number', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Scout');
    h.registerWorkflow(
      WORKFLOW_ID,
      normalized(
        makeSpec({
          inputs: { type: 'object' },
          nodes: [
            startNode(),
            { id: 'research', type: 'agent', agentId: AGENT_ID, prompt: 'go' },
            endNode(),
          ],
          edges: [edge('start', 'research'), edge('research', 'end')],
        }),
      ),
    );
    const run = await h.start(WORKFLOW_ID, {});
    const controller = controllerFor(h);
    const result = await controller.getAgentStepExecutionRoute(
      h.orgId,
      run.id,
      encodeURIComponent('root/agent:research'),
      '1',
    );
    expect(result).toMatchObject({
      runId: run.id,
      pathKey: 'root/agent:research',
      attempt: 1,
      agent: { id: AGENT_ID, found: true, name: 'Scout' },
    });
    expect(result.transcript).toEqual({
      threadId: null,
      childRunId: null,
      status: null,
      userPrompt: null,
      finalText: null,
    });
    await expect(
      controller.getAgentStepExecutionRoute(
        h.orgId,
        run.id,
        encodeURIComponent('root/agent:research'),
        '0',
      ),
    ).rejects.toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  });
});
