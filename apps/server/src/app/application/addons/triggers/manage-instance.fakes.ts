import { type TriggerStartParams } from '../../../domain/addons/ports/addon-call.port.ts';
import { AutomationEventsPort } from '../../../domain/automations/automation-events.port.ts';
import type { EventCatalogEntry } from '../../../domain/events/event-catalog.port.ts';
import { EventCatalogPort } from '../../../domain/events/event-catalog.port.ts';
import { toThreadRecord } from '../../../domain/thread/thread.ts';
import { notificationTargetHarness } from '../../notifications/notification-target.fixture.ts';
import { FakeThreads } from '../../threads/thread.fakes.ts';
import { ThreadCreationService } from '../../threads/thread-creation.service.ts';
import {
  addAgentMember,
  MemoryActorStore,
  MemoryThreadMembers,
} from '../../threads/thread-member.fakes.ts';
import {
  FakeAudit,
  FakeChannelCatalog,
  FakeTriggerWorkspace,
  InMemoryCatalog,
  InMemoryOrgAddons,
  InMemoryTriggers,
  NoopCalls,
  NullLogger,
  testManifest,
} from '../addons.fakes.ts';
import { buildTriggerScripts } from '../trigger-script.fakes.ts';
import { ManageTriggerInstanceUseCase } from './manage-instance.use-case.ts';
import { TriggerInstanceLifecycleService } from './trigger-instance-lifecycle.service.ts';
import { TriggerRuntimeSync } from './trigger-runtime-sync.ts';
import { FakeWorkflowTriggerStartPort } from './workflow-target.fakes.ts';
import type { WorkflowTriggerStartPort } from './workflow-target.ts';

export const ACTOR = { kind: 'user' as const, id: 'admin' };
export const ORG = 'org1';
export const THREAD_ID = '11111111-1111-4111-8111-111111111111';
export const AGENT_ID = '22222222-2222-4222-8222-222222222222';
export const STRANGER_AGENT_ID = '33333333-3333-4333-8333-333333333333';
export const OTHER_THREAD_ID = '44444444-4444-4444-8444-444444444444';
export const NEW_THREAD_ID = '55555555-5555-4555-8555-555555555555';
export const TARGET = { threadId: THREAD_ID, agentId: AGENT_ID, modeId: 'plan' };

export class FakeAutomationEvents extends AutomationEventsPort {
  published: Array<{ orgId: string; kind: string; action: string }> = [];
  publish(orgId: string, event: { kind: string; action: 'changed' | 'removed' }): void {
    this.published.push({ orgId, kind: event.kind, action: event.action });
  }
  subscribe(): () => void {
    return () => {};
  }
}

export class FakeEventCatalog extends EventCatalogPort {
  entries: EventCatalogEntry[] = [
    { name: 'platform:issues:changed', source: 'platform' },
    { name: 'platform:issues:deleted', source: 'platform' },
    { name: 'platform:runs:failed', source: 'platform' },
    { name: 'platform:sources:changed', source: 'platform' },
  ];
  override async list(): Promise<EventCatalogEntry[]> {
    return this.entries;
  }
  override accepts(_orgId: string, name: string): boolean {
    return this.entries.some((entry) => entry.name === name);
  }
}

export class RejectingCalls extends NoopCalls {
  reject = true;
  override async triggerStart(
    _orgId: string,
    _addonId: string,
    params: TriggerStartParams,
  ): Promise<void> {
    this.calls.push(`trigger.start:${params.instanceId}`);
    if (this.reject) {
      throw new Error('invalid_params: invalid cron: "nonsense"');
    }
  }
}

export type FakeCreateThread = ThreadCreationService & {
  requests: Array<Record<string, unknown>>;
};

export function fakeCreateThread(threadId = NEW_THREAD_ID): FakeCreateThread {
  const requests: Array<Record<string, unknown>> = [];
  return Object.assign(Object.create(ThreadCreationService.prototype), {
    requests,
    execute: async (request: Record<string, unknown>) => {
      requests.push(request);
      return { id: threadId };
    },
  });
}

export function build(
  enabled = true,
  descriptorExtra?: Record<string, unknown>,
  callsArg?: NoopCalls,
  workflow: WorkflowTriggerStartPort = new FakeWorkflowTriggerStartPort(),
) {
  const { pkg } = testManifest({
    contributions: [
      {
        id: 'feed',
        family: 'trigger',
        descriptor: {
          kind: 'feed',
          title: 'Feed',
          description: '',
          configFields: [],
          ...descriptorExtra,
        },
      },
    ],
  });
  const catalog = new InMemoryCatalog();
  catalog.packages.set(`acme.tool@1.0.0`, pkg);
  const orgAddons = new InMemoryOrgAddons();
  void orgAddons.upsert({
    orgId: ORG,
    addonId: 'acme.tool',
    version: '1.0.0',
    enabled,
    grantsJson: '[]',
    grantsDigest: 'd',
    configJson: '{}',
    health: 'stopped',
    lastError: null,
    createdAt: 't0',
    updatedAt: 't0',
  });
  const triggers = new InMemoryTriggers();
  const calls = callsArg ?? new NoopCalls();
  const threads = new FakeThreads();
  const eventCatalog = new FakeEventCatalog();
  const threadMembers = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  threads.items.set(
    THREAD_ID,
    toThreadRecord({
      id: THREAD_ID,
      orgId: ORG,
      title: 'Feed thread',
      kind: 'chat',
      parentThreadId: null,
      forkAt: null,
      inheritedEventCount: 0,
      metadata: {},
      runProfileId: null,
      createdAt: 't0',
      updatedAt: 't0',
    }),
  );
  addAgentMember(threadMembers, actors, ORG, THREAD_ID, AGENT_ID);
  const automationEvents = new FakeAutomationEvents();
  const channelCatalog = new FakeChannelCatalog();
  const targets = notificationTargetHarness();
  const createThread = fakeCreateThread();
  const runtime = new TriggerRuntimeSync(calls, new NullLogger());
  const scripts = buildTriggerScripts(triggers);
  const scriptRuns = scripts.runs;
  const scriptJobs = scripts.jobs;
  const useCase = new ManageTriggerInstanceUseCase(
    orgAddons,
    catalog,
    eventCatalog,
    triggers,
    new FakeAudit(),
    threads,
    threadMembers,
    actors,
    automationEvents,
    new FakeTriggerWorkspace(),
    channelCatalog,
    targets.resolver,
    createThread,
    runtime,
    new TriggerInstanceLifecycleService(
      triggers,
      runtime,
      scriptRuns,
      scriptJobs,
      automationEvents,
    ),
    workflow,
  );
  return {
    useCase,
    triggers,
    calls,
    threads,
    threadMembers,
    actors,
    eventCatalog,
    automationEvents,
    channelCatalog,
    targets,
    createThread,
    workflow,
  };
}
