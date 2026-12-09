import { describe, expect, test } from 'bun:test';
import {
  FakeLocalExecutor,
  FakeMetrics,
  FakeNotificationDispatch,
  FakeRegistry,
  FakeTriggerWorkspace,
} from '../../../../application/addons/addons.fakes.ts';
import { buildTriggerScripts } from '../../../../application/addons/trigger-script.fakes.ts';
import { FireTriggerUseCase } from '../../../../application/addons/triggers/fire-trigger.use-case.ts';
import { FireWindowTracker } from '../../../../application/addons/triggers/trigger-limits.ts';
import { fakeTriggerOnce } from '../../../../application/addons/triggers/trigger-once.fakes.ts';
import { notificationTargetHarness } from '../../../../application/notifications/notification-target.fixture.ts';
import { FakeLogger, OWNER } from '../testing/fakes.ts';
import { FakeTriggerInstanceRepository } from '../testing/repo-fakes.ts';
import { FakeRunDispatchPort } from '../testing/run-fakes.ts';
import { TriggerFireService } from './trigger-fire.sink.ts';

describe('trigger fire service', () => {
  const buildFireService = (
    instances: FakeTriggerInstanceRepository,
    runs: FakeRunDispatchPort,
  ) => {
    const scripts = buildTriggerScripts(instances);
    return new TriggerFireService(
      new FireTriggerUseCase(
        instances,
        new FakeRegistry(),
        runs,
        new FireWindowTracker(),
        new FakeMetrics(),
        new FakeTriggerWorkspace(),
        scripts.useCase,
        scripts.jobs,
        new FakeLocalExecutor(),
        new FakeNotificationDispatch(),
        notificationTargetHarness().resolver,
        fakeTriggerOnce(instances),
        new FakeLogger(),
      ),
      new FakeLogger(),
    );
  };

  test('deduplicates by runKey and dispatches to the target', async () => {
    const instances = new FakeTriggerInstanceRepository();
    const runs = new FakeRunDispatchPort();
    const service = buildFireService(instances, runs);
    await instances.create({
      id: 'inst-1',
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      triggerId: 'feed',
      label: 'Feed',
      configJson: '{}',
      instructions: '',
      targetJson: JSON.stringify({ threadId: 't-1', agentId: 'a-1' }),
      enabled: true,
      once: false,
      archivedAt: null,
      archivedFromEnabled: true,
      createdByUserId: null,
      createdAt: '',
      updatedAt: '',
    });
    const fire = () =>
      service.fire({
        orgId: OWNER.orgId,
        addonId: OWNER.addonId,
        instanceId: 'inst-1',
        runKey: 'rk-1',
        text: 'hello',
      });
    const first = await fire();
    const second = await fire();
    expect(first.outcome).toBe('fired');
    expect(second.outcome).toBe('suppressed');
    expect(runs.dispatched).toHaveLength(1);
    expect(runs.dispatched[0]).toMatchObject({ threadId: 't-1', agentId: 'a-1' });
    expect(runs.dispatched[0]?.origin).toBe('trigger');
  });

  test('unknown or foreign instance fails closed', async () => {
    const service = buildFireService(
      new FakeTriggerInstanceRepository(),
      new FakeRunDispatchPort(),
    );
    const outcome = await service.fire({
      orgId: OWNER.orgId,
      addonId: OWNER.addonId,
      instanceId: 'nope',
      runKey: 'rk',
    });
    expect(outcome.outcome).toBe('failed');
  });
});
