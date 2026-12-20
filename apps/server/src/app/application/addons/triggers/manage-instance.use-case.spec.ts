import { describe, expect, test } from 'bun:test';
import { AddonException } from '../../../domain/addons/errors.ts';
import {
  ACTOR,
  AGENT_ID,
  build,
  ORG,
  OTHER_THREAD_ID,
  STRANGER_AGENT_ID,
  TARGET,
  THREAD_ID,
} from './manage-instance.fakes.ts';
import { FakeWorkflowTriggerStartPort } from './workflow-target.fakes.ts';

const WORKFLOW_ID = '66666666-6666-4666-8666-666666666666';
const WORKFLOW_VERSION = '77777777-7777-4777-8777-777777777777';

describe('ManageTriggerInstanceUseCase', () => {
  test('creates instance and starts it when enabled', async () => {
    const { useCase, triggers, calls } = build();
    const row = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: { url: 'https://acme.dev' },
      target: TARGET,
      actor: ACTOR,
    });
    expect(row.enabled).toBe(true);
    expect((await triggers.find(ORG, row.id))?.label).toBe('Feed');
    expect(calls.calls).toContain(`trigger.start:${row.id}`);
  });

  test('rejects create when addon is disabled', async () => {
    const { useCase } = build(false);
    await expect(
      useCase.create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'Feed',
        config: {},
        actor: ACTOR,
      }),
    ).rejects.toThrow(AddonException);
  });

  test('rejects undeclared trigger kind', async () => {
    const { useCase } = build();
    await expect(
      useCase.create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'ghost',
        label: 'Ghost',
        config: {},
        actor: ACTOR,
      }),
    ).rejects.toThrow('not declared');
  });

  test('rejects target pointing at a missing thread', async () => {
    const { useCase } = build();
    await expect(
      useCase.create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'Feed',
        config: {},
        target: { threadId: OTHER_THREAD_ID, agentId: AGENT_ID },
        actor: ACTOR,
      }),
    ).rejects.toThrow('target.threadId not found');
  });

  test('rejects target agent outside the thread', async () => {
    const { useCase } = build();
    await expect(
      useCase.create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'Feed',
        config: {},
        target: { threadId: THREAD_ID, agentId: STRANGER_AGENT_ID },
        actor: ACTOR,
      }),
    ).rejects.toThrow('not a thread member');
  });

  test('disable stops the instance and flips the flag', async () => {
    const { useCase, triggers, calls } = build();
    const row = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: {},
      target: TARGET,
      actor: ACTOR,
    });
    await useCase.disable({ orgId: ORG, instanceId: row.id });
    expect(calls.calls).toContain(`trigger.stop:${row.id}`);
    expect((await triggers.find(ORG, row.id))?.enabled).toBe(false);
  });

  test('delete stops enabled instance and removes the row', async () => {
    const { useCase, triggers, calls } = build();
    const row = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: {},
      target: TARGET,
      actor: ACTOR,
    });
    await useCase.delete({ orgId: ORG, instanceId: row.id });
    expect(calls.calls).toContain(`trigger.stop:${row.id}`);
    expect(await triggers.find(ORG, row.id)).toBeNull();
  });

  test('enable restarts a disabled instance', async () => {
    const { useCase, calls } = build();
    const row = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: {},
      target: TARGET,
      enabled: false,
      actor: ACTOR,
    });
    expect(calls.calls).toEqual([]);
    await useCase.enable({ orgId: ORG, instanceId: row.id });
    expect(calls.calls).toEqual([`trigger.start:${row.id}`]);
  });

  test('patch accepts retargeting the same instance to its own thread', async () => {
    const { useCase, triggers } = build();
    const row = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: {},
      target: TARGET,
      actor: ACTOR,
    });
    await useCase.patch(ORG, row.id, { targetJson: JSON.stringify(TARGET) });
    expect(JSON.parse((await triggers.find(ORG, row.id))?.targetJson ?? '{}')).toMatchObject({
      threadId: THREAD_ID,
    });
  });

  test('accepts a second instance on the same thread when workspaces are both absent', async () => {
    const { useCase, triggers } = build();
    await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: {},
      target: TARGET,
      actor: ACTOR,
    });
    await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed 2',
      config: {},
      target: TARGET,
      actor: ACTOR,
    });
    expect(await triggers.list(ORG)).toHaveLength(2);
  });

  test('accepts a second instance on the same thread with the same workspace', async () => {
    const { useCase, triggers } = build();
    const workspace = { kind: 'folder' as const, path: '/repo' };
    await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: {},
      target: { ...TARGET, workspace },
      actor: ACTOR,
    });
    await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed 2',
      config: {},
      target: { ...TARGET, workspace },
      actor: ACTOR,
    });
    expect(await triggers.list(ORG)).toHaveLength(2);
  });

  test('rejects a second instance whose workspace diverges from the thread binding', async () => {
    const { useCase } = build();
    const first = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: {},
      target: TARGET,
      actor: ACTOR,
    });
    await expect(
      useCase.create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'Feed 2',
        config: {},
        target: { ...TARGET, workspace: { kind: 'folder', path: '/repo' } },
        actor: ACTOR,
      }),
    ).rejects.toThrow(
      `all triggers on one thread must share the same workspace (or none): instance ${first.id}`,
    );
  });

  test('rejects a workspace-less instance on a thread already bound to a workspace', async () => {
    const { useCase } = build();
    await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Feed',
      config: {},
      target: { ...TARGET, workspace: { kind: 'folder', path: '/repo' } },
      actor: ACTOR,
    });
    await expect(
      useCase.create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'Feed 2',
        config: {},
        target: TARGET,
        actor: ACTOR,
      }),
    ).rejects.toThrow('must share the same workspace');
  });
});

describe('ManageTriggerInstanceUseCase platform subscriptions', () => {
  const platformCreate = {
    orgId: ORG,
    addonId: 'platform',
    triggerId: 'subscription',
    label: 'Watch issues',
    config: { events: 'platform:issues:*' },
    target: TARGET,
    actor: ACTOR,
  };

  test('creates a platform subscription without addon checks or RPC', async () => {
    const { useCase, triggers, calls, automationEvents } = build();
    const row = await useCase.create(platformCreate);
    expect(row.addonId).toBe('platform');
    expect(row.enabled).toBe(true);
    expect(calls.calls).toEqual([]);
    expect(automationEvents.published.at(-1)).toEqual({
      orgId: ORG,
      kind: 'platform.subscription',
      action: 'changed',
    });
    await useCase.disable({ orgId: ORG, instanceId: row.id });
    await useCase.delete({ orgId: ORG, instanceId: row.id });
    expect(calls.calls).toEqual([]);
    expect(await triggers.find(ORG, row.id)).toBeNull();
  });

  test('rejects unknown platform trigger kinds', async () => {
    const { useCase } = build();
    await expect(useCase.create({ ...platformCreate, triggerId: 'ghost' })).rejects.toThrow(
      'not declared',
    );
  });

  test('rejects dead event patterns with nearest catalog names', async () => {
    const { useCase, triggers } = build();
    const error = await useCase
      .create({ ...platformCreate, config: { events: 'platform:issuez:chnged' } })
      .catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(AddonException);
    expect((error as AddonException).status).toBe(422);
    expect((error as Error).message).toContain('platform:issuez:chnged');
    expect((error as Error).message).toContain('platform:issues:changed');
    expect(triggers.rows.size).toBe(0);
  });

  test('rejects empty events config on create and patch', async () => {
    const { useCase } = build();
    await expect(useCase.create({ ...platformCreate, config: { events: ' , ' } })).rejects.toThrow(
      'at least one event pattern',
    );
    const row = await useCase.create(platformCreate);
    await expect(
      useCase.patch(ORG, row.id, { configJson: JSON.stringify({ events: '' }) }),
    ).rejects.toThrow('events: required');
  });

  test('accepts patterns that only match unavailable addon entries', async () => {
    const { useCase, eventCatalog } = build();
    eventCatalog.entries = [
      {
        name: 'harnesys.scheduler:schedules:missed',
        source: { addonId: 'harnesys.scheduler', available: false },
      },
    ];
    const row = await useCase.create({
      ...platformCreate,
      config: { events: 'harnesys.scheduler:schedules:*' },
    });
    expect(row.id).toBeDefined();
  });

  test('validates patterns again on config patch', async () => {
    const { useCase, triggers } = build();
    const row = await useCase.create(platformCreate);
    await expect(
      useCase.patch(ORG, row.id, { configJson: JSON.stringify({ events: 'platform:nope:*' }) }),
    ).rejects.toThrow('matches no catalog event');
    expect(JSON.parse(String((await triggers.find(ORG, row.id))?.configJson)).events).toBe(
      'platform:issues:*',
    );
    await useCase.patch(ORG, row.id, {
      configJson: JSON.stringify({ events: 'platform:runs:failed' }),
    });
    expect(JSON.parse(String((await triggers.find(ORG, row.id))?.configJson)).events).toBe(
      'platform:runs:failed',
    );
  });
});

describe('ManageTriggerInstanceUseCase workflow targets', () => {
  const workflowTarget = {
    kind: 'workflow',
    workflowId: WORKFLOW_ID,
    workflowVersion: WORKFLOW_VERSION,
    args: { repo: '{{payload.repo}}' },
  };

  test('validates and stores a workflow target', async () => {
    const workflow = new FakeWorkflowTriggerStartPort();
    const { useCase, triggers, calls } = build(true, undefined, undefined, workflow);
    const row = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Run workflow',
      config: {},
      target: workflowTarget,
      actor: ACTOR,
    });
    expect(workflow.asserts).toEqual([
      { orgId: ORG, workflowId: WORKFLOW_ID, workflowVersion: WORKFLOW_VERSION },
    ]);
    expect(JSON.parse(row.targetJson)).toEqual(workflowTarget);
    expect(calls.calls).toContain(`trigger.start:${row.id}`);
    expect(await triggers.list(ORG)).toHaveLength(1);
  });

  test('rejects a missing workflow target with a 422 AddonException', async () => {
    const workflow = new FakeWorkflowTriggerStartPort();
    workflow.assertError = new Error(`workflow not found: ${WORKFLOW_ID}`);
    const { useCase } = build(true, undefined, undefined, workflow);
    const error = await useCase
      .create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'Run workflow',
        config: {},
        target: workflowTarget,
        actor: ACTOR,
      })
      .catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(AddonException);
    expect((error as AddonException).status).toBe(422);
    expect((error as Error).message).toContain('target.workflowId rejected');
    expect((error as Error).message).toContain('workflow not found');
  });

  test('revalidates a workflow target on patch and enable', async () => {
    const workflow = new FakeWorkflowTriggerStartPort();
    const { useCase, triggers } = build(true, undefined, undefined, workflow);
    const row = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Run workflow',
      config: {},
      target: workflowTarget,
      actor: ACTOR,
      enabled: false,
    });
    await useCase.patch(ORG, row.id, {
      targetJson: JSON.stringify({ ...workflowTarget, workflowVersion: undefined, args: undefined }),
    });
    expect(workflow.asserts.at(-1)).toEqual({ orgId: ORG, workflowId: WORKFLOW_ID });
    workflow.assertError = new Error('workflow archived');
    await expect(useCase.enable({ orgId: ORG, instanceId: row.id })).rejects.toThrow(
      'target.workflowId rejected: workflow archived',
    );
    expect((await triggers.find(ORG, row.id))?.enabled).toBe(false);
  });
});
