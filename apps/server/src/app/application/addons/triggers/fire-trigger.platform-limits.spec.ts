import { describe, expect, test } from 'bun:test';
import { PLATFORM_TRIGGER_OWNER } from '../../../domain/addons/platform-trigger.ts';
import type { TriggerFireCompletion } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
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

class JournalingTriggers extends InMemoryTriggers {
  readonly reasons = new Map<string, string>();

  override async completeFire(completion: TriggerFireCompletion): Promise<void> {
    if (completion.outcome === 'suppressed' && completion.reason !== undefined) {
      this.reasons.set(completion.runKey, completion.reason);
    }
    await super.completeFire(completion);
  }
}

describe('FireTriggerUseCase platform subscription limits', () => {
  test('a platform instance is suppressed with reason limits when the window is exhausted', async () => {
    const triggers = new JournalingTriggers();
    void triggers.create({
      id: 'inst-p',
      orgId: 'org1',
      addonId: PLATFORM_TRIGGER_OWNER,
      triggerId: 'subscription',
      label: 'subscription',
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
    });
    const registry = new FakeRegistry();
    const dispatch = new FakeDispatch();
    const scripts = buildTriggerScripts(triggers);
    const useCase = new FireTriggerUseCase(
      triggers,
      registry,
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
    );
    const platformFire = (runKey: string) =>
      useCase.execute({
        orgId: 'org1',
        addonId: PLATFORM_TRIGGER_OWNER,
        instanceId: 'inst-p',
        runKey,
        text: 'event',
      });
    expect(registry.contributions('org1', 'trigger')).toHaveLength(0);
    expect((await platformFire('k1')).outcome).toBe('fired');
    expect((await platformFire('k2')).outcome).toBe('suppressed');
    expect(triggers.reasons.get('k2')).toBe('limits');
    expect(dispatch.calls).toHaveLength(1);
  });

  test('a script-only platform fire is gated by limits before the script runs', async () => {
    const triggers = new JournalingTriggers();
    void triggers.create({
      id: 'inst-s',
      orgId: 'org1',
      addonId: PLATFORM_TRIGGER_OWNER,
      triggerId: 'subscription',
      label: 'subscription',
      configJson: '{}',
      instructions: '',
      targetJson: JSON.stringify({
        threadId: 'th1',
        agentId: 'ag1',
        scripts: { acknowledged: true, agent: 'never', pre: { script: { command: 'do' } } },
      }),
      enabled: true,
      once: false,
      archivedAt: null,
      archivedFromEnabled: true,
      createdByUserId: null,
      createdAt: 't0',
      updatedAt: 't0',
    });
    const scripts = buildTriggerScripts(triggers);
    const useCase = new FireTriggerUseCase(
      triggers,
      new FakeRegistry(),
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
    const scriptFire = (runKey: string) =>
      useCase.execute({
        orgId: 'org1',
        addonId: PLATFORM_TRIGGER_OWNER,
        instanceId: 'inst-s',
        runKey,
        text: 'event',
      });
    expect((await scriptFire('k1')).outcome).toBe('script-running');
    expect((await scriptFire('k2')).outcome).toBe('suppressed');
    expect(triggers.reasons.get('k2')).toBe('limits');
    await scripts.jobs.drain();
    expect(scripts.process.calls).toHaveLength(1);
  });
});
