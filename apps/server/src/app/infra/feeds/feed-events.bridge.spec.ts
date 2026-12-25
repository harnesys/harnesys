import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type {
  PublishFeedEntryRequest,
  PublishFeedEntryUseCase,
} from '../../application/feeds/publish-feed-entry.use-case.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type {
  ApprovalEventListener,
  ApprovalEventsPort,
} from '../../domain/approval/approval-events.port.ts';
import type { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type {
  EscalationEventListener,
  EscalationEventsPort,
} from '../../domain/escalation/escalation-events.port.ts';
import type {
  EvalChangeListener,
  EvalEventHubPort,
  EvalFrameListener,
} from '../../domain/eval/eval-event-hub.port.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import type { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import type { HostEventsPort } from '../../domain/host/host-events.port.ts';
import type { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { WorkflowRuntimeEventsPort } from '../../domain/workflow/run/workflow-runtime-events.port.ts';
import { FeedEventsBridge } from './feed-events.bridge.ts';

class TestLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

function approval(): ApprovalRecord {
  return {
    id: 'approval-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: null,
    interruptId: 'int-1',
    kind: 'tool',
    question: 'Allow deploy?',
    options: ['approve', 'deny'],
    context: { source: 'permission' },
    status: 'pending',
    targetActorId: null,
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: '2026-12-19T00:00:00.000Z',
    archivedAt: null,
  };
}

describe('FeedEventsBridge', () => {
  test('subscribes once to each source, publishes approvals and unsubscribes on destroy', async () => {
    const published: PublishFeedEntryRequest[] = [];
    const publisher: PublishFeedEntryUseCase = {
      execute: async (request: PublishFeedEntryRequest) => {
        published.push(request);
        return { entryId: 'entry-1', created: true, deliveredFeedIds: [] };
      },
    } as never;
    const unsubscribed: string[] = [];
    const approvalListeners: ApprovalEventListener[] = [];
    let escalationListener: EscalationEventListener | null = null;
    let frameListener: EvalFrameListener | null = null;
    let changeListener: EvalChangeListener | null = null;
    let hostsListener: ((orgId: string) => void) | null = null;
    let fleetListener: ((orgId: string) => void) | null = null;

    const approvalEvents: ApprovalEventsPort = {
      subscribe: (listener: ApprovalEventListener) => {
        approvalListeners.push(listener);
        return () => unsubscribed.push('approval');
      },
    } as never;
    const escalationEvents: EscalationEventsPort = {
      subscribe: (listener: EscalationEventListener) => {
        escalationListener = listener;
        return () => unsubscribed.push('escalation');
      },
    } as never;
    const evalHub: EvalEventHubPort = {
      subscribeAllFrames: (listener: EvalFrameListener) => {
        frameListener = listener;
        return () => unsubscribed.push('eval-frames');
      },
      subscribeAllChanges: (listener: EvalChangeListener) => {
        changeListener = listener;
        return () => unsubscribed.push('eval-changes');
      },
    } as never;
    const hostEvents: HostEventsPort = {
      subscribeHosts: (listener: (orgId: string) => void) => {
        hostsListener = listener;
        return () => unsubscribed.push('hosts');
      },
    } as never;
    const fleetEvents: FleetEventsPort = {
      subscribe: (listener: (orgId: string) => void) => {
        fleetListener = listener;
        return () => unsubscribed.push('fleet');
      },
    } as never;
    const issueEvents: IssueEventsPort = {
      subscribe: () => () => unsubscribed.push('issues'),
    } as never;
    const workflowEvents: WorkflowRuntimeEventsPort = {
      subscribe: () => () => unsubscribed.push('workflows'),
    } as never;
    const emptyRepository = {} as never;

    const bridge = new FeedEventsBridge(
      publisher,
      issueEvents,
      emptyRepository as IssueRepositoryPort,
      workflowEvents,
      approvalEvents,
      escalationEvents,
      emptyRepository as ApprovalStorePort,
      evalHub,
      emptyRepository as EvalRepositoryPort,
      hostEvents,
      emptyRepository as HostConnectionRepositoryPort,
      fleetEvents,
      emptyRepository as NodeRepository,
      { list: () => [] } as never,
      new TestLogger(),
    );

    bridge.onModuleInit();
    expect(approvalListeners).toHaveLength(1);
    expect(escalationListener).not.toBeNull();
    expect(frameListener).not.toBeNull();
    expect(changeListener).not.toBeNull();
    expect(hostsListener).not.toBeNull();
    expect(fleetListener).not.toBeNull();

    approvalListeners[0]?.('org-1', { type: 'requested', approval: approval() });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(published.map((request) => request.eventType)).toEqual(['approval.requested']);

    bridge.onModuleDestroy();
    expect(unsubscribed.sort()).toEqual(
      [
        'approval',
        'escalation',
        'eval-changes',
        'eval-frames',
        'fleet',
        'hosts',
        'issues',
        'workflows',
      ].sort(),
    );
  });
});
