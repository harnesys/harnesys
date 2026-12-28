import { describe, expect, test } from 'bun:test';
import { WorkflowTriggerStartAdapter } from '../../../infra/workflows/runtime/workflow-trigger-start.adapter.ts';
import { createRuntimeActorMocks } from '../runs/workflow-runtime.actor-fakes.ts';
import { createRuntimeHarness } from '../runs/workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from '../runs/workflow-spec.fixtures.ts';

const PRINCIPAL = {
  kind: 'user' as const,
  userId: 'user-1',
  capabilities: ['desk.write'],
  orgId: 'org-1',
  isHostAdmin: false,
};

describe('workflow human tasks and start adapters', () => {
  test('validates form and question responses, lists enriched tasks and expires deadlines', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'form',
          type: 'human',
          kind: 'form',
          title: 'Fill form',
          schema: {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
            additionalProperties: false,
          },
          allowAttachments: false,
          onTimeout: 'fail',
        },
        endNode('end', { name: '{{ steps.form.output.values.name }}' }),
      ],
      edges: [edge('start', 'form'), edge('form', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec, { versionNumber: 1 });
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'waiting');
    const [task] = await h.tasks(run.id);
    if (task === undefined) {
      throw new Error('expected a human task');
    }
    await expect(
      h.respondHumanTask.execute({
        orgId: h.orgId,
        taskId: task.id,
        body: { response: { kind: 'form', values: { wrong: 1 } } },
        principal: PRINCIPAL,
      }),
    ).rejects.toThrow(/schema/);
    await expect(
      h.respondHumanTask.execute({
        orgId: h.orgId,
        taskId: task.id,
        body: { response: { kind: 'approval', decision: 'approved' } },
        principal: PRINCIPAL,
      }),
    ).rejects.toThrow(/does not match task kind/);
    const answered = await h.respondHumanTask.execute({
      orgId: h.orgId,
      taskId: task.id,
      body: { response: { kind: 'form', values: { name: 'Ada' } } },
      principal: PRINCIPAL,
    });
    expect(answered.task).toMatchObject({
      status: 'answered',
      response: { kind: 'form', values: { name: 'Ada' } },
      respondedBy: { id: h.actor.id },
      workflowId: WORKFLOW_ID,
      workflowName: `Workflow ${WORKFLOW_ID}`,
    });
    const repeat = await h.respondHumanTask.execute({
      orgId: h.orgId,
      taskId: task.id,
      body: { response: { kind: 'form', values: { name: 'Ada' } } },
      principal: PRINCIPAL,
    });
    expect(repeat.task.status).toBe('answered');
    await expect(
      h.respondHumanTask.execute({
        orgId: h.orgId,
        taskId: task.id,
        body: { response: { kind: 'form', values: { name: 'Grace' } } },
        principal: PRINCIPAL,
      }),
    ).rejects.toThrow(/already answered/);
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ name: 'Ada' });
    const listed = await h.listHumanTasks.execute({
      orgId: h.orgId,
      query: { status: 'answered', workflowId: WORKFLOW_ID, limit: 50 },
    });
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).toMatchObject({
      id: task.id,
      runStatus: 'completed',
      workflowName: `Workflow ${WORKFLOW_ID}`,
    });

    const h2 = createRuntimeHarness();
    const timedSpec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'gate',
          type: 'human',
          kind: 'question',
          title: 'Answer',
          options: ['yes', 'no'],
          allowAttachments: false,
          onTimeout: 'fail',
          timeoutMs: 1_000,
        },
        endNode(),
      ],
      edges: [edge('start', 'gate'), edge('gate', 'end')],
    });
    h2.registerWorkflow(WORKFLOW_ID, timedSpec);
    const timedRun = await h2.start(WORKFLOW_ID, {});
    await h2.tick();
    const [timedTask] = await h2.tasks(timedRun.id);
    if (timedTask === undefined) {
      throw new Error('expected a timed human task');
    }
    await expect(
      h2.respondHumanTask.execute({
        orgId: h2.orgId,
        taskId: timedTask.id,
        body: { response: { kind: 'question', answer: 'maybe' } },
        principal: PRINCIPAL,
      }),
    ).rejects.toThrow(/one of/);
    h2.clock.advance(1_000);
    expect(await h2.humanTaskService.expireDue(h2.orgId)).toBe(1);
    await h2.driveUntil(async () => (await h2.run(timedRun.id)).status === 'timeout');
    const expired = await h2.run(timedRun.id);
    expect(expired.status).toBe('timeout');
    expect(expired.outcome).toBe('timeout');
    expect(expired.error?.code).toBe('human_timeout');
  });

  test('StartIssueWorkflowRun merges issue snapshot and TriggerStartAdapter maps TRIG port', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: {
        type: 'object',
        properties: { issue: { type: 'object' } },
      },
      nodes: [
        startNode(),
        {
          id: 'read',
          type: 'transform',
          code: 'return { issueId: inputs.issue.id, args: inputs.flag };',
        },
        endNode('end', { issueId: '{{ steps.read.output.issueId }}' }),
      ],
      edges: [edge('start', 'read'), edge('read', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const started = await h.startIssueRun.execute({
      orgId: h.orgId,
      context: {
        issueId: 'issue-1',
        boardId: 'board-1',
        issueSnapshot: { id: 'issue-1', title: 'Bug' },
        origin: 'issue',
      },
      body: {
        workflowId: WORKFLOW_ID,
        inputs: { flag: true },
        comment: 'always',
      },
      principal: PRINCIPAL,
    });
    expect(started.run.origin).toBe('issue');
    expect(started.run.originRef).toMatchObject({ issueId: 'issue-1', boardId: 'board-1' });
    await h.driveUntil(async () => (await h.run(started.run.id)).status === 'completed');
    expect((await h.run(started.run.id)).outputs).toEqual({ issueId: 'issue-1' });

    const { actorPort } = createRuntimeActorMocks(h.orgId, h.userId);
    const adapter = new WorkflowTriggerStartAdapter(h.definitions, h.launcher, actorPort);
    await expect(
      adapter.assertStartable({
        orgId: h.orgId,
        workflowId: '55555555-5555-4555-8555-555555555555',
      }),
    ).rejects.toMatchObject({ reason: 'invalid_params', status: 422 });
    const triggerInput = {
      orgId: h.orgId,
      workflowId: WORKFLOW_ID,
      inputs: { issue: { id: 'from-trigger' }, flag: false },
      origin: 'schedule' as const,
      originRef: { scheduleId: 'sched-1', fireId: 'fire-1' },
      idempotencyKey: 'trigger-fire:inst:1',
      actorUserId: h.userId,
      trigger: {
        addonId: 'harnesys.scheduler',
        triggerId: 'scheduler.cron',
        instanceId: 'inst',
        label: 'daily',
        runKey: 'rk',
        firedAt: '2026-01-01T00:00:00.000Z',
      },
    };
    const first = await adapter.start(triggerInput);
    const second = await adapter.start(triggerInput);
    expect(second.runId).toBe(first.runId);
    const run = await h.run(first.runId);
    expect(run.origin).toBe('schedule');
    expect(run.originRef).toMatchObject({ scheduleId: 'sched-1', fireId: 'fire-1' });
    expect(run.initiator?.id).toBe(h.actor.id);
  });
});
