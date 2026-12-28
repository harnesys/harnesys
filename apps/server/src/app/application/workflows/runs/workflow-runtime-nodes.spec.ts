import { describe, expect, test } from 'bun:test';
import type { ActorRef } from '@harnesys/contracts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow runtime nodes', () => {
  test('human step waits durably, notifies and resumes after response', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'approve',
          type: 'human',
          kind: 'approval',
          title: 'Ship it?',
          prompt: 'Please approve',
          allowAttachments: false,
          onTimeout: 'fail',
          assignee: { actorIds: [h.actor.id] },
        },
        endNode('end', { decision: '{{ steps.approve.output.decision }}' }),
      ],
      edges: [edge('start', 'approve'), edge('approve', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'waiting');
    expect((await h.run(run.id)).status).toBe('waiting');
    const tasks = await h.tasks(run.id);
    expect(tasks).toHaveLength(1);
    const task = tasks[0];
    if (task === undefined) {
      throw new Error('expected a human task');
    }
    expect(tasks[0]).toMatchObject({
      kind: 'approval',
      status: 'pending',
      pathKey: 'root/human:approve',
    });
    expect(h.sinkCalls[0]).toMatchObject({
      title: 'Ship it?',
      recipientActorIds: [h.actor.id],
      sourceKind: 'workflow_run',
      sourceId: run.id,
      dedupeKey: `workflow-human:${run.id}:${task.id}`,
    });
    expect(h.sinkCalls[0]?.fields).toEqual([
      { label: 'Run', value: run.id },
      { label: 'Workflow', value: WORKFLOW_ID },
      { label: 'Task', value: task.id },
    ]);
    const answered = await h.respondHumanTask.execute({
      orgId: h.orgId,
      taskId: task.id,
      body: { response: { kind: 'approval', decision: 'approved', note: 'lgtm' } },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    expect(answered.task.status).toBe('answered');
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ decision: 'approved' });
    const types = (await h.runEvents(run.id)).map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(['human.requested', 'human.responded']));
  });

  test('human task renders title, prompt and options templates once at creation', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'rank',
          type: 'transform',
          code: 'return { okCount: 2, failedCount: 1, ranked: "A, B" };',
        },
        {
          id: 'confirm',
          type: 'human',
          kind: 'question',
          title: 'Подтвердить разбор обращений? ({{ steps.rank.output.okCount }})',
          prompt:
            'Разобрано обращений: {{ steps.rank.output.okCount }}, ошибок: {{ steps.rank.output.failedCount }}. Рейтинг: {{ steps.rank.output.ranked }}',
          options: [
            'Принять {{ steps.rank.output.ranked }}',
            'Отклонить ({{ steps.rank.output.failedCount }})',
          ],
          allowAttachments: false,
          onTimeout: 'fail',
        },
        endNode('end', { answer: '{{ steps.confirm.output.answer }}' }),
      ],
      edges: [edge('start', 'rank'), edge('rank', 'confirm'), edge('confirm', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'waiting');
    const tasks = await h.tasks(run.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.payload).toEqual({
      title: 'Подтвердить разбор обращений? (2)',
      prompt: 'Разобрано обращений: 2, ошибок: 1. Рейтинг: A, B',
      options: ['Принять A, B', 'Отклонить (1)'],
      allowAttachments: false,
    });
    expect(JSON.stringify(tasks[0]?.payload)).not.toContain('{{');
    await h.tick();
    const afterTick = await h.tasks(run.id);
    expect(afterTick).toHaveLength(1);
    expect(afterTick[0]?.id).toBe(tasks[0]?.id);
    expect(afterTick[0]?.payload).toEqual(tasks[0]?.payload);
  });

  test('human task with agent initiator and no assignee notifies org users instead of the agent', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'approve',
          type: 'human',
          kind: 'approval',
          title: 'Approve spend?',
          allowAttachments: false,
          onTimeout: 'fail',
        },
        endNode(),
      ],
      edges: [edge('start', 'approve'), edge('approve', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const agentRef: ActorRef = {
      id: 'actor-agent-1',
      kind: 'agent',
      displayName: 'Genie',
      handle: null,
      avatar: null,
      color: null,
      status: 'active',
    };
    const run = await h.launcher.launch({
      orgId: h.orgId,
      workflowId: WORKFLOW_ID,
      inputs: {},
      origin: 'api',
      initiator: agentRef,
      confirm: true,
    });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'waiting');
    const tasks = await h.tasks(run.id);
    expect(tasks).toHaveLength(1);
    const task = tasks[0];
    if (task === undefined) {
      throw new Error('expected a human task');
    }
    const call = h.sinkCalls.find((entry) => entry.title === 'Approve spend?');
    expect(call?.recipientActorIds).toEqual([h.actor.id]);
    expect(call?.recipientActorIds).not.toContain(agentRef.id);
    expect(call).toMatchObject({
      sourceKind: 'workflow_run',
      sourceId: run.id,
      dedupeKey: `workflow-human:${run.id}:${task.id}`,
    });
    expect(call?.fields).toEqual([
      { label: 'Run', value: run.id },
      { label: 'Workflow', value: WORKFLOW_ID },
      { label: 'Task', value: task.id },
    ]);
  });

  test('wait timer survives ticks and resumes after deadline', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'pause', type: 'wait', waitFor: { kind: 'timer', durationMs: 5_000 } },
        endNode('end', { kind: '{{ steps.pause.output.kind }}' }),
      ],
      edges: [edge('start', 'pause'), edge('pause', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect((await h.run(run.id)).status).toBe('waiting');
    expect((await h.run(run.id)).waitingReason).toBe('wait:root/wait:pause');
    await h.tick(4_999);
    expect((await h.run(run.id)).status).toBe('waiting');
    await h.tick(1);
    expect((await h.run(run.id)).status).toBe('completed');
    expect((await h.run(run.id)).outputs).toEqual({ kind: 'timer' });
  });

  test('wait event matches and resumes on signal', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'signal',
          type: 'wait',
          timeoutMs: 60_000,
          waitFor: { kind: 'event', eventName: 'platform:test:done', filter: { ok: true } },
        },
        endNode('end', { payload: '{{ steps.signal.output.payload }}' }),
      ],
      edges: [edge('start', 'signal'), edge('signal', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.tick();
    expect((await h.run(run.id)).status).toBe('waiting');
    h.waitEvents.match(h.orgId, run.id, 'root/wait:signal', { done: 42 });
    await h.tick();
    expect((await h.run(run.id)).status).toBe('completed');
    expect((await h.run(run.id)).outputs).toEqual({ payload: { done: 42 } });
  });

  test('branch routes by expression and fails when no case or default matches', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: { type: 'object', properties: { flag: { type: 'boolean' } }, required: ['flag'] },
      nodes: [
        startNode(),
        {
          id: 'choose',
          type: 'branch',
          cases: [
            { id: 'yes', when: 'inputs.flag === true' },
            { id: 'no', when: 'inputs.flag === false' },
          ],
        },
        endNode('yes_end', { branch: 'yes' }),
        endNode('no_end', { branch: 'no' }),
      ],
      edges: [
        edge('start', 'choose'),
        edge('choose', 'yes_end', 'case:yes' as never),
        edge('choose', 'no_end', 'case:no' as never),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const yesRun = await h.start(WORKFLOW_ID, { flag: true });
    await h.driveUntil(async () => (await h.run(yesRun.id)).status === 'completed');
    expect((await h.run(yesRun.id)).outputs).toEqual({ branch: 'yes' });
    const noRun = await h.start(WORKFLOW_ID, { flag: false });
    await h.driveUntil(async () => (await h.run(noRun.id)).status === 'completed');
    expect((await h.run(noRun.id)).outputs).toEqual({ branch: 'no' });

    const specNoDefault = makeSpec({
      inputs: { type: 'object', properties: { flag: { type: 'boolean' } }, required: ['flag'] },
      nodes: [
        startNode(),
        { id: 'choose', type: 'branch', cases: [{ id: 'yes', when: 'inputs.flag === true' }] },
        endNode('yes_end', { branch: 'yes' }),
      ],
      edges: [edge('start', 'choose'), edge('choose', 'yes_end', 'case:yes' as never)],
    });
    h.registerWorkflow(WORKFLOW_ID, specNoDefault);
    const unmatched = await h.start(WORKFLOW_ID, { flag: false });
    await h.driveUntil(async () => (await h.run(unmatched.id)).status === 'failed');
    expect((await h.run(unmatched.id)).error?.code).toBe('branch_no_match');
  });

  test('launcher rejects box decisions on openrouter and accepts them on typesafe providers', async () => {
    const boxSpec = (provider: string, model: string) =>
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          {
            id: 'locate',
            type: 'decision',
            state: 'Find the defect',
            images: ['data:image/png;base64,iVBORw0KGgo='],
            model: { provider, model },
            questions: { where: { type: 'box', instructions: 'Where is it?' } },
          },
          endNode('end', { top: '{{ steps.locate.output.answers.where.box.top }}' }),
        ],
        edges: [edge('start', 'locate'), edge('locate', 'end')],
      });

    const rejected = createRuntimeHarness();
    const openrouter = rejected.providers.add(rejected.orgId, {
      name: 'OpenRouter',
      driver: 'openrouter',
    });
    rejected.models.add(rejected.orgId, {
      providerId: openrouter.id,
      name: 'pplx',
      kind: 'decision',
    });
    rejected.registerWorkflow(WORKFLOW_ID, boxSpec('OpenRouter', 'pplx'));
    const error = await rejected.start(WORKFLOW_ID, {}).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    const details = (
      error as {
        details?: {
          code?: string;
          warnings?: Array<{
            code: string;
            message: string;
            severity?: string;
            nodeId?: string;
          }>;
        };
      }
    ).details;
    expect(details?.code).toBe('validation_error');
    expect(details?.warnings).toContainEqual({
      code: 'decision_box_unsupported',
      severity: 'error',
      nodeId: 'locate',
      message:
        'decision "locate" has a box question but model "OpenRouter/pplx" (driver "openrouter") does not support box questions; use a typesafe decision provider (Alibaba/Qwen) or remove the box question',
    });
    expect(
      (await rejected.listRuns.execute({ orgId: rejected.orgId, query: { limit: 50 } })).items,
    ).toHaveLength(0);

    const accepted = createRuntimeHarness();
    const alibaba = accepted.providers.add(accepted.orgId, { name: 'Alibaba', driver: 'alibaba' });
    accepted.models.add(accepted.orgId, {
      providerId: alibaba.id,
      name: 'qwen-vl',
      kind: 'decision',
    });
    accepted.registerWorkflow(WORKFLOW_ID, boxSpec('Alibaba', 'qwen-vl'));
    const run = await accepted.start(WORKFLOW_ID, {});
    await accepted.driveUntil(async () => (await accepted.run(run.id)).status === 'completed');
    expect((await accepted.run(run.id)).status).toBe('completed');
    expect((await accepted.run(run.id)).outputs).toEqual({ top: 0.1 });
    expect(accepted.decisionSteps.requests).toHaveLength(1);
    expect(accepted.decisionSteps.requests[0]?.questions.where).toMatchObject({ type: 'box' });
  });
});
