import { describe, expect, test } from 'bun:test';
import { TRIGGER_HUMAN_ORIGIN } from '@harnesys/studio-shared';
import { AddonException } from '../../../domain/addons/errors.ts';
import { notificationTargetHarness } from '../../notifications/notification-target.fixture.ts';
import {
  FakeDispatch,
  FakeLocalExecutor,
  FakeMetrics,
  FakeNotificationDispatch,
  FakeRegistry,
  FakeTriggerWorkspace,
  InMemoryTriggers,
  NullLogger,
} from '../addons.fakes.ts';
import { buildTriggerScripts } from '../trigger-script.fakes.ts';
import { FireTriggerUseCase } from './fire-trigger.use-case.ts';
import { FireWindowTracker } from './trigger-limits.ts';
import { fakeTriggerOnce } from './trigger-once.fakes.ts';
import { FakeWorkflowTriggerStartPort } from './workflow-target.fakes.ts';

const WORKFLOW_ID = '66666666-6666-4666-8666-666666666666';
const WORKFLOW_VERSION = '77777777-7777-4777-8777-777777777777';

function instanceRow(id: string, triggerId = 'feed') {
  return {
    id,
    orgId: 'org1',
    addonId: 'acme.tool',
    triggerId,
    label: triggerId,
    configJson: '{}',
    instructions: '',
    targetJson: JSON.stringify({ threadId: 'th1', agentId: 'ag1' }),
    enabled: true,
    once: false,
    archivedAt: null,
    archivedFromEnabled: true,
    createdByUserId: null,
    createdAt: 't0',
    updatedAt: 't0',
  };
}

function build(limits?: Record<string, number>, target?: Record<string, unknown>) {
  const triggers = new InMemoryTriggers();
  void triggers.create({
    ...instanceRow('inst1'),
    ...(target === undefined ? {} : { targetJson: JSON.stringify(target) }),
  });
  const registry = new FakeRegistry();
  registry.contributionsByOrg.set('org1', [
    {
      owner: { orgId: 'org1', addonId: 'acme.tool', version: '1.0.0' },
      contributionId: 'feed',
      family: 'trigger',
      descriptor: { kind: 'feed', limits: limits ?? {} },
    },
  ]);
  const dispatch = new FakeDispatch();
  const tracker = new FireWindowTracker();
  const scripts = buildTriggerScripts(triggers);
  const executor = new FakeLocalExecutor();
  const useCase = new FireTriggerUseCase(
    triggers,
    registry,
    dispatch,
    tracker,
    new FakeMetrics(),
    new FakeTriggerWorkspace(),
    scripts.useCase,
    scripts.jobs,
    executor,
    new FakeNotificationDispatch(),
    notificationTargetHarness().resolver,
    fakeTriggerOnce(triggers),
    new NullLogger(),
  );
  return { useCase, triggers, dispatch, tracker, scripts, executor };
}

function fire(useCase: FireTriggerUseCase, runKey: string) {
  return useCase.execute({
    orgId: 'org1',
    addonId: 'acme.tool',
    instanceId: 'inst1',
    runKey,
    text: 'hello',
  });
}

describe('FireTriggerUseCase', () => {
  test('fires to run dispatch with target from instance', async () => {
    const { useCase, dispatch } = build();
    const result = await fire(useCase, 'k1');
    expect(result.outcome).toBe('fired');
    expect(dispatch.calls[0]).toMatchObject({ orgId: 'org1', threadId: 'th1', runKey: 'k1' });
  });

  test('deduplicates by runKey', async () => {
    const { useCase, dispatch } = build();
    await fire(useCase, 'k1');
    const second = await fire(useCase, 'k1');
    expect(second.outcome).toBe('suppressed');
    expect(dispatch.calls).toHaveLength(1);
  });

  test('one-shot archives after the first accepted fire and refuses the next', async () => {
    const { useCase, triggers, dispatch } = build();
    await triggers.update('org1', 'inst1', { once: true });
    expect((await fire(useCase, 'k1')).outcome).toBe('fired');
    expect((await fire(useCase, 'k2')).outcome).toBe('suppressed');
    expect(dispatch.calls).toHaveLength(1);
    const stored = await triggers.find('org1', 'inst1');
    expect(stored?.archivedAt).not.toBeNull();
    expect(stored?.enabled).toBe(false);
  });

  test('suppresses foreign addon instance', async () => {
    const { useCase } = build();
    await expect(
      useCase.execute({
        orgId: 'org1',
        addonId: 'acme.other',
        instanceId: 'inst1',
        runKey: 'k1',
        text: 'hi',
      }),
    ).rejects.toThrow(AddonException);
  });

  test('suppresses disabled instance without dispatch', async () => {
    const { useCase, dispatch, triggers } = build();
    await triggers.update('org1', 'inst1', { enabled: false });
    const result = await fire(useCase, 'k1');
    expect(result.outcome).toBe('suppressed');
    expect(dispatch.calls).toHaveLength(0);
  });

  test('applies perDay limit', async () => {
    const { useCase, dispatch } = build({ perDay: 1 });
    await fire(useCase, 'k1');
    const second = await fire(useCase, 'k2');
    expect(second.outcome).toBe('suppressed');
    expect(dispatch.calls).toHaveLength(1);
  });

  test('applies throttleSec limit', async () => {
    const { useCase, dispatch } = build({ throttleSec: 60 });
    await fire(useCase, 'k1');
    const second = await fire(useCase, 'k2');
    expect(second.outcome).toBe('suppressed');
    expect(dispatch.calls).toHaveLength(1);
  });

  test('applies maxBurst limit', async () => {
    const { useCase, dispatch } = build({ maxBurst: 2 });
    await fire(useCase, 'k1');
    await fire(useCase, 'k2');
    const third = await fire(useCase, 'k3');
    expect(third.outcome).toBe('suppressed');
    expect(dispatch.calls).toHaveLength(2);
  });

  test('propagates dispatch outcome', async () => {
    const { useCase, dispatch } = build();
    dispatch.outcome = 'busy';
    expect((await fire(useCase, 'k1')).outcome).toBe('queued');
    dispatch.outcome = 'failed';
    expect((await fire(useCase, 'k2')).outcome).toBe('failed');
  });

  test('suppresses instance without thread target', async () => {
    const triggers = new InMemoryTriggers();
    void triggers.create({ ...instanceRow('inst1'), targetJson: '{}' });
    const registry = new FakeRegistry();
    const scripts = buildTriggerScripts(triggers);
    const useCase = new FireTriggerUseCase(
      triggers,
      registry,
      new FakeDispatch(),
      new FireWindowTracker(),
      new FakeMetrics(),
      new FakeTriggerWorkspace(),
      scripts.useCase,
      scripts.jobs,
      new FakeLocalExecutor(),
      new FakeNotificationDispatch(),
      notificationTargetHarness().resolver,
      fakeTriggerOnce(triggers),
      new NullLogger(),
    );
    expect((await fire(useCase, 'k1')).outcome).toBe('suppressed');
  });

  test('queues the dispatched text on the thread when the run dispatch is busy', async () => {
    const { useCase, dispatch, executor } = build();
    dispatch.outcome = 'busy';
    const result = await fire(useCase, 'k1');
    expect(result).toEqual({ outcome: 'queued', runId: null });
    expect(executor.enqueued).toHaveLength(1);
    expect(executor.enqueued[0]).toMatchObject({
      orgId: 'org1',
      input: {
        threadId: 'th1',
        text: expect.stringContaining('hello'),
        targetAgentIds: ['ag1'],
        origin: TRIGGER_HUMAN_ORIGIN,
        clientEventId: 'trigger-fire:inst1:k1',
        threadScoped: true,
      },
    });
  });

  test('busy fire with a post script registers the deferred post for the queued item', async () => {
    const { useCase, dispatch, scripts } = build(undefined, {
      threadId: 'th1',
      agentId: 'ag1',
      scripts: { acknowledged: true, post: { script: { command: 'report' }, when: 'always' } },
    });
    dispatch.outcome = 'busy';
    const result = await fire(useCase, 'k1');
    expect(result.outcome).toBe('queued');
    const deferred = scripts.runs.deferred.get('item-1');
    expect(deferred).toBeDefined();
    expect(JSON.parse(deferred ?? '{}')).toMatchObject({
      itemId: 'item-1',
      context: { instanceId: 'inst1', addonId: 'acme.tool', threadId: 'th1', agentId: 'ag1' },
      cwd: '/workspace',
    });
  });

  test('duplicate busy enqueue returns queued and registers no deferred post', async () => {
    const { useCase, dispatch, executor, scripts } = build(undefined, {
      threadId: 'th1',
      agentId: 'ag1',
      scripts: { acknowledged: true, post: { script: { command: 'report' }, when: 'always' } },
    });
    dispatch.outcome = 'busy';
    executor.enqueueResult = { threadSeq: null, itemIds: [], duplicate: true };
    const result = await fire(useCase, 'k1');
    expect(result.outcome).toBe('queued');
    expect(scripts.runs.deferred.size).toBe(0);
  });
});

describe('FireTriggerUseCase agentless modes', () => {
  const scriptedTarget = (scripts: Record<string, unknown>) => ({
    threadId: 'th1',
    agentId: 'ag1',
    scripts,
  });

  test('never mode runs the script without dispatching', async () => {
    const { useCase, dispatch, scripts } = build(
      undefined,
      scriptedTarget({ acknowledged: true, agent: 'never', pre: { script: { command: 'do' } } }),
    );
    const result = await fire(useCase, 'k1');
    expect(result.outcome).toBe('script-running');
    await scripts.jobs.drain();
    expect(dispatch.calls).toHaveLength(0);
    expect(scripts.process.calls).toHaveLength(1);
    expect(scripts.runs.recorded[0]).toMatchObject({ stage: 'pre', runId: null, status: 'ok' });
  });

  test('conditional mode escalates a failing script to an agent run with diagnostics', async () => {
    const { useCase, dispatch, scripts } = build(
      undefined,
      scriptedTarget({
        acknowledged: true,
        agent: 'conditional',
        escalate: { onFailure: true },
        pre: { script: { command: 'do' } },
      }),
    );
    scripts.process.results.push({
      exitCode: 1,
      stdout: '',
      stderr: 'boom',
      durationMs: 1,
      timedOut: false,
      aborted: false,
    });
    const result = await fire(useCase, 'k1');
    expect(result.outcome).toBe('script-running');
    await scripts.jobs.drain();
    expect(dispatch.calls[0]?.text).toContain('Pre-run script failed');
    expect(dispatch.calls[0]?.text).toContain('boom');
  });

  test('conditional quiet path runs the post script against the job result', async () => {
    const { useCase, dispatch, scripts } = build(
      undefined,
      scriptedTarget({
        acknowledged: true,
        agent: 'conditional',
        escalate: { onFailure: false, gate: { on: 'json', path: 'need', op: 'truthy' } },
        pre: { script: { command: 'do' } },
        post: { script: { command: 'report' }, when: 'always' },
      }),
    );
    scripts.process.results.push({
      exitCode: 0,
      stdout: '{"need":false}',
      stderr: '',
      durationMs: 1,
      timedOut: false,
      aborted: false,
    });
    const result = await fire(useCase, 'k1');
    expect(result.outcome).toBe('script-running');
    await scripts.jobs.drain();
    expect(dispatch.calls).toHaveLength(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(scripts.runs.recorded.some((row) => row.stage === 'post')).toBe(true);
  });

  test('agentless config without a pre script fails the schema and falls back to the classic fire', async () => {
    const { useCase, dispatch } = build(
      undefined,
      scriptedTarget({ acknowledged: true, agent: 'never' }),
    );
    expect((await fire(useCase, 'k1')).outcome).toBe('fired');
    expect(dispatch.calls).toHaveLength(1);
  });
});

describe('FireTriggerUseCase workflow targets', () => {
  function buildWorkflowFire(input: {
    addonId: string;
    triggerId: string;
    target: Record<string, unknown>;
  }) {
    const triggers = new InMemoryTriggers();
    void triggers.create({
      ...instanceRow('inst1', input.triggerId),
      addonId: input.addonId,
      targetJson: JSON.stringify(input.target),
      createdByUserId: 'user-1',
    });
    const workflow = new FakeWorkflowTriggerStartPort();
    const scripts = buildTriggerScripts(triggers);
    const dispatch = new FakeDispatch();
    const useCase = new FireTriggerUseCase(
      triggers,
      new FakeRegistry(),
      dispatch,
      new FireWindowTracker(),
      new FakeMetrics(),
      new FakeTriggerWorkspace(),
      scripts.useCase,
      scripts.jobs,
      new FakeLocalExecutor(),
      new FakeNotificationDispatch(),
      notificationTargetHarness().resolver,
      fakeTriggerOnce(triggers),
      new NullLogger(),
      workflow,
    );
    return { useCase, triggers, workflow, dispatch };
  }

  test('starts a workflow with mapped inputs, origin and idempotency key', async () => {
    const { useCase, workflow, dispatch } = buildWorkflowFire({
      addonId: 'harnesys.scheduler',
      triggerId: 'scheduler.cron',
      target: {
        kind: 'workflow',
        workflowId: WORKFLOW_ID,
        workflowVersion: WORKFLOW_VERSION,
        args: {
          repo: '{{payload.repo}}',
          summary: '{{title}}: {{text}}',
          literal: 3,
        },
      },
    });
    const result = await useCase.execute({
      orgId: 'org1',
      addonId: 'harnesys.scheduler',
      instanceId: 'inst1',
      runKey: 'rk-1',
      title: 'Nightly',
      text: 'Audit the repo',
      fields: [{ label: 'Schedule', value: '0 2 * * *' }],
      payload: { repo: 'acme/api' },
    });
    expect(result).toEqual({ outcome: 'fired', runId: 'run-wf-1' });
    expect(dispatch.calls).toHaveLength(0);
    expect(workflow.starts).toHaveLength(1);
    const started = workflow.starts[0];
    expect(started).toMatchObject({
      orgId: 'org1',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      inputs: { repo: 'acme/api', summary: 'Nightly: Audit the repo', literal: 3 },
      origin: 'schedule',
      originRef: {
        triggerKind: 'harnesys.scheduler.scheduler.cron',
        fireId: 'inst1:rk-1',
        scheduleId: 'inst1',
      },
      idempotencyKey: 'trigger-fire:inst1:rk-1',
      actorUserId: 'user-1',
      trigger: {
        addonId: 'harnesys.scheduler',
        triggerId: 'scheduler.cron',
        instanceId: 'inst1',
        label: 'scheduler.cron',
        runKey: 'rk-1',
        title: 'Nightly',
        text: 'Audit the repo',
        fields: [{ label: 'Schedule', value: '0 2 * * *' }],
        payload: { repo: 'acme/api' },
      },
    });
    expect(started?.trigger.firedAt).toBeString();
  });

  test('deduplicates workflow fires by runKey before starting a run', async () => {
    const { useCase, workflow } = buildWorkflowFire({
      addonId: 'harnesys.webhook',
      triggerId: 'webhook.http',
      target: { kind: 'workflow', workflowId: WORKFLOW_ID },
    });
    const fire = () =>
      useCase.execute({
        orgId: 'org1',
        addonId: 'harnesys.webhook',
        instanceId: 'inst1',
        runKey: 'rk-1',
        payload: { event: 'push' },
      });
    expect((await fire()).outcome).toBe('fired');
    expect((await fire()).outcome).toBe('suppressed');
    expect(workflow.starts).toHaveLength(1);
    expect(workflow.starts[0]?.origin).toBe('webhook');
    expect(workflow.starts[0]?.inputs).toEqual({});
  });

  test('uses event origin for platform subscriptions without a thread', async () => {
    const { useCase, workflow } = buildWorkflowFire({
      addonId: 'platform',
      triggerId: 'subscription',
      target: { kind: 'workflow', workflowId: WORKFLOW_ID, args: { issue: '{{payload.issueId}}' } },
    });
    const result = await useCase.execute({
      orgId: 'org1',
      addonId: 'platform',
      instanceId: 'inst1',
      runKey: 'rk-1',
      payload: { issueId: 'issue-1' },
    });
    expect(result.outcome).toBe('fired');
    expect(workflow.starts[0]?.origin).toBe('event');
    expect(workflow.starts[0]?.originRef).toEqual({
      triggerKind: 'platform.subscription',
      fireId: 'inst1:rk-1',
    });
    expect(workflow.starts[0]?.inputs).toEqual({ issue: 'issue-1' });
  });

  test('suppresses a malformed stored workflow target without starting a run', async () => {
    const { useCase, workflow } = buildWorkflowFire({
      addonId: 'acme.tool',
      triggerId: 'feed',
      target: { kind: 'workflow', workflowId: 'not-a-uuid' },
    });
    expect((await fire(useCase, 'k1')).outcome).toBe('suppressed');
    expect(workflow.starts).toHaveLength(0);
  });
});
