import { describe, expect, test } from 'bun:test';
import type {
  TriggerFireCompletion,
  TriggerInstanceRow,
} from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { TriggerFireOutcomeCode } from '../../../domain/addons/run-dispatch.ts';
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
import { notifyTargetOf } from './fire-target.ts';
import { FireTriggerUseCase } from './fire-trigger.use-case.ts';
import { AGENT_ID, build, ORG, TARGET, THREAD_ID } from './manage-instance.fakes.ts';
import { FireWindowTracker } from './trigger-limits.ts';
import { TriggerTargetUnionSchema } from './trigger-target.schema.ts';

const THREAD_INSTANCE = { threadId: 'th1', agentId: 'ag1' };

class JournalingTriggers extends InMemoryTriggers {
  readonly completions: Array<{ runKey: string; outcome: TriggerFireOutcomeCode }> = [];

  override async completeFire(completion: TriggerFireCompletion): Promise<void> {
    this.completions.push({ runKey: completion.runKey, outcome: completion.outcome });
  }
}

function instanceWithTarget(targetJson: string): TriggerInstanceRow {
  return {
    id: 'inst1',
    orgId: ORG,
    addonId: 'acme.tool',
    triggerId: 'feed',
    label: 'feed',
    configJson: '{}',
    instructions: '',
    targetJson,
    enabled: true,
    createdByUserId: null,
    createdAt: 't0',
    updatedAt: 't0',
  };
}

function buildFire(targetJson: string, notify: FakeNotificationDispatch) {
  const triggers = new JournalingTriggers();
  void triggers.create(instanceWithTarget(targetJson));
  const useCase = new FireTriggerUseCase(
    triggers,
    new FakeRegistry(),
    new FakeDispatch(),
    new FireWindowTracker(),
    new FakeMetrics(),
    new FakeTriggerWorkspace(),
    buildTriggerScripts(triggers).useCase,
    new FakeLocalExecutor(),
    notify,
    new NullLogger(),
  );
  return { useCase, triggers };
}

describe('TriggerTargetUnionSchema back-compat', () => {
  test('a stored thread target without kind parses as thread', () => {
    const parsed = TriggerTargetUnionSchema.safeParse(TARGET);
    if (!parsed.success) {
      throw new Error('thread target without kind must parse');
    }
    expect(parsed.data.kind).toBe('thread');
  });

  test('a REST body without kind parses as thread', () => {
    const parsed = TriggerTargetUnionSchema.safeParse({ threadId: THREAD_ID, agentId: AGENT_ID });
    expect(parsed.success).toBe(true);
  });

  test('a notify target with scripts is rejected by the schema', () => {
    const parsed = TriggerTargetUnionSchema.safeParse({
      kind: 'notify',
      channel: 'inbox',
      recipient: {},
      scripts: { acknowledged: true, pre: { script: { command: 'echo hi' } } },
    });
    expect(parsed.success).toBe(false);
  });

  test('notifyTargetOf returns null for thread and loose stored targets', () => {
    expect(notifyTargetOf(instanceWithTarget(JSON.stringify(THREAD_INSTANCE)))).toBeNull();
    expect(notifyTargetOf(instanceWithTarget('not-json'))).toBeNull();
    expect(notifyTargetOf(instanceWithTarget('{}'))).toBeNull();
  });

  test('notifyTargetOf parses a notify target with channel and recipient', () => {
    const target = notifyTargetOf(
      instanceWithTarget('{"kind":"notify","channel":"inbox","recipient":{}}'),
    );
    expect(target).toEqual({ kind: 'notify', channel: 'inbox', recipient: {} });
  });
});

describe('FireTriggerUseCase notify branch', () => {
  test('a notify target dispatches to the notification port and journals notified', async () => {
    const notify = new FakeNotificationDispatch();
    const { useCase, triggers } = buildFire(
      '{"kind":"notify","channel":"inbox","recipient":{}}',
      notify,
    );
    const result = await useCase.execute({
      orgId: ORG,
      addonId: 'acme.tool',
      instanceId: 'inst1',
      runKey: 'k1',
      title: 'platform:runs:failed',
      text: 'boom',
    });
    expect(result.outcome).toBe('notified');
    expect(notify.delivered).toHaveLength(1);
    expect(notify.delivered[0]).toMatchObject({
      orgId: ORG,
      instanceId: 'inst1',
      channel: 'inbox',
      title: 'platform:runs:failed',
      event: { name: 'platform:runs:failed' },
    });
    expect(triggers.completions).toEqual([{ runKey: 'k1', outcome: 'notified' }]);
  });

  test('a failed delivery journals failed with label-derived defaults', async () => {
    const notify = new FakeNotificationDispatch();
    notify.outcome = 'failed';
    const { useCase, triggers } = buildFire(
      '{"kind":"notify","channel":"webhook","recipient":{"url":"https://x"}}',
      notify,
    );
    const result = await useCase.execute({
      orgId: ORG,
      addonId: 'acme.tool',
      instanceId: 'inst1',
      runKey: 'k1',
    });
    expect(result.outcome).toBe('failed');
    expect(notify.delivered[0]?.title).toBe('feed');
    expect(notify.delivered[0]?.event.name).toBe('acme.tool.feed');
    expect(triggers.completions).toEqual([{ runKey: 'k1', outcome: 'failed' }]);
  });

  test('the thread target fire path is unchanged for a target without kind', async () => {
    const notify = new FakeNotificationDispatch();
    const { useCase, triggers } = buildFire(JSON.stringify(THREAD_INSTANCE), notify);
    const result = await useCase.execute({
      orgId: ORG,
      addonId: 'acme.tool',
      instanceId: 'inst1',
      runKey: 'k1',
      text: 'hello',
    });
    expect(result.outcome).toBe('fired');
    expect(notify.delivered).toHaveLength(0);
    expect(triggers.completions).toEqual([{ runKey: 'k1', outcome: 'fired' }]);
  });
});

describe('ManageTriggerInstanceUseCase notify validation', () => {
  test('an unknown channel is rejected with the valid channels list', async () => {
    const { useCase } = build();
    await expect(
      useCase.create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'notify',
        config: {},
        target: { kind: 'notify', channel: 'carrier-pigeon', recipient: {} },
        actor: { kind: 'user', id: 'admin' },
      }),
    ).rejects.toThrow(/unknown notification channel: carrier-pigeon/);
  });

  test('a recipient missing a required channel field is rejected', async () => {
    const { useCase, channelCatalog } = build();
    channelCatalog.items.push({
      addonId: 'acme.telegram',
      kind: 'telegram',
      title: 'Telegram',
      configFields: [{ key: 'chatId', label: 'Chat', type: 'text', required: true }],
      connection: { required: true, connected: true },
    });
    await expect(
      useCase.create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'notify',
        config: {},
        target: { kind: 'notify', channel: 'telegram', recipient: {} },
        actor: { kind: 'user', id: 'admin' },
      }),
    ).rejects.toThrow(/chatId: required/);
  });

  test('scripts on a notify target are rejected with the schema message', async () => {
    const { useCase } = build();
    await expect(
      useCase.create({
        orgId: ORG,
        addonId: 'acme.tool',
        triggerId: 'feed',
        label: 'notify',
        config: {},
        target: { kind: 'notify', channel: 'inbox', recipient: {}, scripts: { pre: {} } },
        actor: { kind: 'user', id: 'admin' },
      }),
    ).rejects.toThrow(/notification targets do not support scripts/);
  });

  test('an inbox notify target stores a notify target json', async () => {
    const { useCase, triggers } = build();
    const created = await useCase.create({
      orgId: ORG,
      addonId: 'acme.tool',
      triggerId: 'feed',
      label: 'notify',
      config: {},
      target: { kind: 'notify', channel: 'inbox', recipient: {} },
      actor: { kind: 'user', id: 'admin' },
    });
    expect(JSON.parse(created.targetJson)).toMatchObject({ kind: 'notify', channel: 'inbox' });
    expect((await triggers.find(ORG, created.id))?.targetJson).toContain('notify');
  });
});
