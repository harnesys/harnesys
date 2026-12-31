import { describe, expect, test } from 'bun:test';
import type {
  TriggerFireCompletion,
  TriggerFireRecordDetails,
} from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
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
  readonly completions: TriggerFireCompletion[] = [];
  readonly details: Array<{ runKey: string; details: TriggerFireRecordDetails | undefined }> = [];

  override async recordFire(
    instanceId: string,
    runKey: string,
    firedAt: number,
    details?: TriggerFireRecordDetails,
  ): Promise<boolean> {
    this.details.push({ runKey, details });
    return await super.recordFire(instanceId, runKey, firedAt);
  }

  override async completeFire(completion: TriggerFireCompletion): Promise<void> {
    this.completions.push(completion);
  }
}

function build(limits?: Record<string, number>, target?: Record<string, unknown>) {
  const triggers = new JournalingTriggers();
  void triggers.create({
    id: 'inst1',
    orgId: 'org1',
    addonId: 'acme.tool',
    triggerId: 'feed',
    label: 'feed',
    configJson: '{}',
    instructions: '',
    targetJson: JSON.stringify(target ?? { threadId: 'th1', agentId: 'ag1' }),
    enabled: true,
    once: false,
    archivedAt: null,
    archivedFromEnabled: true,
    createdByUserId: null,
    createdAt: 't0',
    updatedAt: 't0',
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
  return { useCase, triggers, dispatch, scripts };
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

describe('FireTriggerUseCase fire journal', () => {
  test('a fired dispatch journals the outcome with the run id', async () => {
    const { useCase, triggers, dispatch } = build();
    dispatch.runId = 'run-7';
    await fire(useCase, 'k1');
    expect(triggers.completions).toEqual([
      { orgId: 'org1', instanceId: 'inst1', runKey: 'k1', outcome: 'fired', runId: 'run-7' },
    ]);
  });

  test('suppression after the record journals suppressed with the reason', async () => {
    const { useCase, triggers } = build(undefined, {});
    await fire(useCase, 'k1');
    expect(triggers.completions).toEqual([
      {
        orgId: 'org1',
        instanceId: 'inst1',
        runKey: 'k1',
        outcome: 'suppressed',
        reason: 'no_target',
      },
    ]);
  });

  test('a blocked pre-script and a limit hit journal their reasons', async () => {
    const { useCase, triggers } = build(undefined, {
      threadId: 'th1',
      agentId: 'ag1',
      scripts: {
        acknowledged: true,
        pre: { script: { command: 'gate' }, gate: { on: 'exit-code', pass: [3] } },
      },
    });
    await fire(useCase, 'k1');
    const blocked = triggers.completions[0];
    expect(blocked).toMatchObject({ outcome: 'suppressed', runKey: 'k1' });
    expect(blocked?.reason).toBeTruthy();
    const limited = build({ perDay: 1 });
    await fire(limited.useCase, 'k1');
    await fire(limited.useCase, 'k2');
    expect(
      limited.triggers.completions.map((entry) => [entry.runKey, entry.outcome, entry.reason]),
    ).toEqual([
      ['k1', 'fired', undefined],
      ['k2', 'suppressed', 'limits'],
    ]);
  });

  test('the journal keeps the event headline and readable summary', async () => {
    const { useCase, triggers } = build();
    await useCase.execute({
      orgId: 'org1',
      addonId: 'acme.tool',
      instanceId: 'inst1',
      runKey: 'k1',
      title: 'New mail',
      text: 'Hello from the inbox',
      fields: [
        { label: 'From', value: 'Alice' },
        { label: 'Link', value: 'Open', href: 'https://example.test' },
      ],
    });
    expect(triggers.details).toEqual([
      {
        runKey: 'k1',
        details: { title: 'New mail', summary: 'From: Alice · Hello from the inbox' },
      },
    ]);
  });

  test('disabled and dedup refusals never reach the journal', async () => {
    const { useCase, triggers } = build();
    await fire(useCase, 'k1');
    const afterFirst = [...triggers.completions];
    await fire(useCase, 'k1');
    expect(triggers.completions).toEqual(afterFirst);
    const second = build();
    await second.triggers.update('org1', 'inst1', { enabled: false });
    await fire(second.useCase, 'k9');
    expect(second.triggers.completions).toEqual([]);
  });
});
