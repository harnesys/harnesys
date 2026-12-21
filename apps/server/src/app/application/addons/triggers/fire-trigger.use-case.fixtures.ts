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

export const WORKFLOW_ID = '66666666-6666-4666-8666-666666666666';
export const WORKFLOW_VERSION = '77777777-7777-4777-8777-777777777777';

export function instanceRow(id: string, triggerId = 'feed') {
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

export function build(limits?: Record<string, number>, target?: Record<string, unknown>) {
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

export function fire(useCase: FireTriggerUseCase, runKey: string) {
  return useCase.execute({
    orgId: 'org1',
    addonId: 'acme.tool',
    instanceId: 'inst1',
    runKey,
    text: 'hello',
  });
}

export function buildWorkflowFire(input: {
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
