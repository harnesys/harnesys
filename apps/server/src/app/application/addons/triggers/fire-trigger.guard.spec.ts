import { describe, expect, test } from 'bun:test';
import type { GuardScreenRequest } from '@harnesys/contracts';
import type { ContentGuardPort } from 'harnesys';
import { ContentGuardFactoryPort } from '../../../domain/content-guard/content-guard-factory.port.ts';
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
import { instanceRow } from './fire-trigger.use-case.fixtures.ts';
import { FireTriggerUseCase } from './fire-trigger.use-case.ts';
import { FireWindowTracker } from './trigger-limits.ts';
import { fakeTriggerOnce } from './trigger-once.fakes.ts';

function guardFactory(
  action: 'block' | 'pass',
  seen: { requests: GuardScreenRequest[]; scopes: unknown[] },
) {
  const guard = Object.create(ContentGuardFactoryPort.prototype) as ContentGuardFactoryPort;
  guard.forInbound = async (input) => {
    seen.scopes.push(input);
    const port: ContentGuardPort = {
      screen: async (request) => {
        seen.requests.push(request);
        return { action, text: request.text };
      },
      inspect: async () => {
        throw new Error('not used');
      },
    } as ContentGuardPort;
    return port;
  };
  guard.forInspection = async () => undefined;
  return guard;
}

function buildWithGuard(action: 'block' | 'pass') {
  const triggers = new InMemoryTriggers();
  void triggers.create(instanceRow('inst1'));
  const registry = new FakeRegistry();
  registry.contributionsByOrg.set('org1', [
    {
      owner: { orgId: 'org1', addonId: 'acme.tool', version: '1.0.0' },
      contributionId: 'feed',
      family: 'trigger',
      descriptor: { kind: 'feed', limits: {} },
    },
  ]);
  const dispatch = new FakeDispatch();
  const scripts = buildTriggerScripts(triggers);
  const seen = { requests: [] as GuardScreenRequest[], scopes: [] as unknown[] };
  const guard = guardFactory(action, seen);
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
    undefined,
    undefined,
    guard,
  );
  return { useCase, dispatch, seen };
}

describe('FireTriggerUseCase content guard', () => {
  test('screens incoming trigger data with trigger and target scope', async () => {
    const { useCase, dispatch, seen } = buildWithGuard('pass');
    const result = await useCase.execute({
      orgId: 'org1',
      addonId: 'acme.tool',
      instanceId: 'inst1',
      runKey: 'k1',
      title: 'New message',
      text: 'hello',
    });
    expect(result.outcome).toBe('fired');
    expect(seen.requests).toHaveLength(1);
    expect(seen.requests[0]).toMatchObject({
      seam: 'trigger_event',
      origin: 'acme.tool.feed',
      text: expect.stringContaining('hello'),
    });
    expect(seen.scopes[0]).toMatchObject({
      orgId: 'org1',
      triggerId: 'inst1',
      threadId: 'th1',
      agentId: 'ag1',
    });
    expect(dispatch.calls).toHaveLength(1);
  });

  test('suppresses the trigger without dispatch when guard blocks', async () => {
    const { useCase, dispatch } = buildWithGuard('block');
    const result = await useCase.execute({
      orgId: 'org1',
      addonId: 'acme.tool',
      instanceId: 'inst1',
      runKey: 'k1',
      text: 'malicious',
    });
    expect(result.outcome).toBe('suppressed');
    expect(dispatch.calls).toHaveLength(0);
  });
});
