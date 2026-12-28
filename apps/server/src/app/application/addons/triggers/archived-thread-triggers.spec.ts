import { describe, expect, test } from 'bun:test';
import { AddonException } from '../../../domain/addons/errors.ts';
import type { TriggerFireCompletion } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { notificationTargetHarness } from '../../notifications/notification-target.fixture.ts';
import { FakeThreads, memoryThread } from '../../threads/thread.fakes.ts';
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
import { instanceRow } from './fire-trigger.use-case.fixtures.ts';
import { FireTriggerUseCase } from './fire-trigger.use-case.ts';
import { ACTOR, build as buildManage, ORG, TARGET, THREAD_ID } from './manage-instance.fakes.ts';
import { FireWindowTracker } from './trigger-limits.ts';
import { fakeTriggerOnce } from './trigger-once.fakes.ts';
import { missingTargetWarning, triggerTargetHealth } from './trigger-target-health.ts';
import { FakeWorkflowTriggerStartPort } from './workflow-target.fakes.ts';

const ARCHIVED_AT = '2026-12-01T10:00:00.000Z';

class JournalingTriggers extends InMemoryTriggers {
  readonly completions: TriggerFireCompletion[] = [];

  override async completeFire(completion: TriggerFireCompletion): Promise<void> {
    this.completions.push(completion);
  }
}

describe('trigger validation, health and firing for archived threads', () => {
  test('assertThreadTarget rejects binding, patching, or enabling triggers on archived threads', async () => {
    const { useCase, threads, triggers } = buildManage();
    await threads.patch(ORG, THREAD_ID, { archivedAt: ARCHIVED_AT });

    const createErr = await useCase
      .create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'Archived target',
        config: {},
        target: TARGET,
        actor: ACTOR,
      })
      .catch((thrown: unknown) => thrown);
    expect(createErr).toBeInstanceOf(AddonException);
    expect((createErr as AddonException).status).toBe(422);
    expect((createErr as Error).message).toContain('target.threadId is archived');

    // Restore thread -> create succeeds, then archive thread again -> patch/enable reject
    await threads.patch(ORG, THREAD_ID, { archivedAt: null });
    const created = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'Active target',
      config: {},
      target: TARGET,
      enabled: false,
      actor: ACTOR,
    });
    expect(await triggers.find(ORG, created.id)).not.toBeNull();

    await threads.patch(ORG, THREAD_ID, { archivedAt: ARCHIVED_AT });
    await expect(
      useCase.patch(ORG, created.id, { targetJson: JSON.stringify(TARGET) }),
    ).rejects.toThrow('target.threadId is archived');
    await expect(useCase.enable({ orgId: ORG, instanceId: created.id })).rejects.toThrow(
      'target.threadId is archived',
    );
    expect((await triggers.find(ORG, created.id))?.enabled).toBe(false);

    // Restoring the thread allows enabling again
    await threads.patch(ORG, THREAD_ID, { archivedAt: null });
    await useCase.enable({ orgId: ORG, instanceId: created.id });
    expect((await triggers.find(ORG, created.id))?.enabled).toBe(true);
  });

  test('triggerTargetHealth flags archived thread targets as unhealthy/archived', async () => {
    const threads = new FakeThreads();
    threads.items.set(
      'th-active',
      memoryThread({ id: 'th-active', orgId: 'org1', archivedAt: null }),
    );
    threads.items.set(
      'th-archived',
      memoryThread({ id: 'th-archived', orgId: 'org1', archivedAt: ARCHIVED_AT }),
    );

    expect(
      await triggerTargetHealth(threads, 'org1', {
        ...instanceRow('i1'),
        targetJson: JSON.stringify({ threadId: 'th-active', agentId: 'ag1' }),
      }),
    ).toEqual({ threadId: 'th-active', missing: false, archived: false });

    expect(
      await triggerTargetHealth(threads, 'org1', {
        ...instanceRow('i2'),
        targetJson: JSON.stringify({ threadId: 'th-archived', agentId: 'ag1' }),
      }),
    ).toEqual({ threadId: 'th-archived', missing: true, archived: true });

    expect(
      await triggerTargetHealth(threads, 'org1', {
        ...instanceRow('i3'),
        targetJson: JSON.stringify({ threadId: 'th-missing', agentId: 'ag1' }),
      }),
    ).toEqual({ threadId: 'th-missing', missing: true, archived: false });

    expect(
      await triggerTargetHealth(threads, 'org1', {
        ...instanceRow('i4'),
        targetJson: JSON.stringify({ kind: 'notify', channel: 'inbox', recipient: {} }),
      }),
    ).toEqual({ threadId: null, missing: false, archived: false });

    expect(missingTargetWarning(true, 'th-archived', true)).toContain('is archived');
    expect(missingTargetWarning(false, 'th-archived', true)).toContain('is archived');
  });

  test('FireTriggerUseCase suppresses and logs archived_thread without dispatching or consuming once', async () => {
    const triggers = new JournalingTriggers();
    await triggers.create({
      ...instanceRow('inst1'),
      once: true,
      targetJson: JSON.stringify({ threadId: 'th1', agentId: 'ag1' }),
    });
    const threads = new FakeThreads();
    threads.items.set('th1', memoryThread({ id: 'th1', orgId: 'org1', archivedAt: ARCHIVED_AT }));
    const dispatch = new FakeDispatch();
    const scripts = buildTriggerScripts(triggers);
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
      new FakeWorkflowTriggerStartPort(),
      threads,
    );

    const suppressed = await useCase.execute({
      orgId: 'org1',
      addonId: 'acme.tool',
      instanceId: 'inst1',
      runKey: 'rk-archived',
      text: 'should not fire',
    });
    expect(suppressed).toEqual({ outcome: 'suppressed' });
    expect(dispatch.calls).toHaveLength(0);
    expect(triggers.completions).toEqual([
      {
        orgId: 'org1',
        instanceId: 'inst1',
        runKey: 'rk-archived',
        outcome: 'suppressed',
        reason: 'archived_thread',
      },
    ]);
    // One-shot trigger was not consumed while suppressed
    expect((await triggers.find('org1', 'inst1'))?.archivedAt).toBeNull();

    // Restoring the thread lets subsequent fires run normally
    await threads.patch('org1', 'th1', { archivedAt: null });
    const fired = await useCase.execute({
      orgId: 'org1',
      addonId: 'acme.tool',
      instanceId: 'inst1',
      runKey: 'rk-restored',
      text: 'should fire now',
    });
    expect(fired.outcome).toBe('fired');
    expect(dispatch.calls).toHaveLength(1);
  });
});
