import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { HostEventSubscription } from '../../domain/events/event-bus.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import { hostEventDefinition } from '../../domain/events/host-event-catalog.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type {
  IssueDomainEvent,
  IssueDomainEventListener,
} from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsBridge } from './issue-events-bridge.ts';

const ORG = 'org-1';

class SilentLogger extends Logger {
  override child(): Logger {
    return this;
  }

  override info(): void {}

  override debug(): void {}

  override warn(): void {}

  override error(): void {}
}

class FakeIssueEvents extends IssueEventsPort {
  readonly listeners: IssueDomainEventListener[] = [];

  override subscribe(listener: IssueDomainEventListener): () => void {
    this.listeners.push(listener);
    return () => {
      const index = this.listeners.indexOf(listener);
      if (index >= 0) {
        this.listeners.splice(index, 1);
      }
    };
  }

  override emit(orgId: string, event: IssueDomainEvent): void {
    for (const listener of [...this.listeners]) {
      listener(orgId, event);
    }
  }
}

interface PublishedCall {
  orgId: string;
  name: string;
  payload: unknown;
}

class RecordingBus extends EventBusPort {
  readonly published: PublishedCall[] = [];
  throwOnPublish = false;

  override publish(orgId: string, name: string, payload: unknown): void {
    if (this.throwOnPublish) {
      throw new Error('bus down');
    }
    this.published.push({ orgId, name, payload });
  }

  override subscribe(): HostEventSubscription {
    return { close(): void {} };
  }

  last(): PublishedCall {
    const call = this.published[this.published.length - 1];
    if (!call) {
      throw new Error('nothing published');
    }
    return call;
  }
}

function issueRecord(patch: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG,
    boardId: 'board-1',
    title: 'Fix the loop',
    description: '',
    statusKey: 'in_progress',
    priority: 3,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assignee: null,
    assignedByActorId: null,
    assignedBy: null,
    assignedAt: null,
    createdByActorId: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...patch,
  };
}

function harness(): { events: FakeIssueEvents; bus: RecordingBus; bridge: IssueEventsBridge } {
  const events = new FakeIssueEvents();
  const bus = new RecordingBus();
  const bridge = new IssueEventsBridge(events, bus, new SilentLogger());
  bridge.onModuleInit();
  return { events, bus, bridge };
}

function assertMatchesCatalog(name: string, payload: unknown): void {
  const definition = hostEventDefinition(name);
  expect(definition).toBeDefined();
  const parsed = definition?.payload.safeParse(payload);
  expect(parsed?.success).toBe(true);
}

describe('IssueEventsBridge', () => {
  test('issue events map to platform:issues:changed with change defaulting to updated', () => {
    const { events, bus } = harness();
    const issue = issueRecord();
    events.emit(ORG, { type: 'issue', issue });
    const call = bus.last();
    expect(call.name).toBe('platform:issues:changed');
    expect(call.payload).toEqual({
      orgId: ORG,
      issueId: 'issue-1',
      boardId: 'board-1',
      change: 'updated',
      issue: {
        id: 'issue-1',
        title: 'Fix the loop',
        statusKey: 'in_progress',
        priority: 3,
        assigneeAgentId: null,
        assigneeActorId: null,
        assigneeKind: 'none',
        labels: [],
        closedAt: null,
        updatedAt: '2026-01-02T00:00:00.000Z',
        sourceId: null,
      },
      comment: null,
    });
    assertMatchesCatalog('platform:issues:changed', call.payload);
  });

  test('keeps the derived assigneeAgentId and adds actor and kind', () => {
    const { events, bus } = harness();
    events.emit(ORG, {
      type: 'issue',
      issue: issueRecord({
        assigneeAgentId: 'agent-1',
        assigneeActorId: 'actor-1',
        assignee: {
          id: 'actor-1',
          kind: 'agent',
          displayName: 'Coder',
          handle: null,
          avatar: null,
          color: null,
          status: 'active',
        },
      }),
    });
    const issue = (bus.last().payload as { issue: Record<string, unknown> }).issue;
    expect(issue.assigneeAgentId).toBe('agent-1');
    expect(issue.assigneeActorId).toBe('actor-1');
    expect(issue.assigneeKind).toBe('agent');
    assertMatchesCatalog('platform:issues:changed', bus.last().payload);
  });

  test('declared change kinds pass through unchanged', () => {
    const { events, bus } = harness();
    for (const change of ['created', 'status', 'closed', 'assignment'] as const) {
      events.emit(ORG, { type: 'issue', issue: issueRecord(), change });
      const call = bus.last();
      expect((call.payload as { change: string }).change).toBe(change);
      assertMatchesCatalog('platform:issues:changed', call.payload);
    }
  });

  test('comment payload is mapped to id and text only', () => {
    const { events, bus } = harness();
    events.emit(ORG, {
      type: 'issue',
      issue: issueRecord(),
      change: 'comment',
      comment: { id: 'c1', text: 'looks good', authorAgentId: 'agent-1' },
    });
    const call = bus.last();
    expect((call.payload as { comment: unknown }).comment).toEqual({
      id: 'c1',
      text: 'looks good',
    });
    assertMatchesCatalog('platform:issues:changed', call.payload);
  });

  test('issue-deleted maps to platform:issues:deleted', () => {
    const { events, bus } = harness();
    events.emit(ORG, { type: 'issue-deleted', issueId: 'issue-1', boardId: 'board-1' });
    const call = bus.last();
    expect(call.name).toBe('platform:issues:deleted');
    expect(call.payload).toEqual({ orgId: ORG, issueId: 'issue-1', boardId: 'board-1' });
    assertMatchesCatalog('platform:issues:deleted', call.payload);
  });

  test('issue-execution-settled maps to platform:issues:execution-settled with nullable exhaustion', () => {
    const { events, bus } = harness();
    events.emit(ORG, {
      type: 'issue-execution-settled',
      issueId: 'i1',
      runId: 'r1',
      agentId: 'a1',
      outcome: 'completed',
      startedAt: '2026-01-01T00:00:00.000Z',
      settledAt: '2026-01-01T00:01:00.000Z',
    });
    const plain = bus.last();
    expect(plain.name).toBe('platform:issues:execution-settled');
    expect(plain.payload).toEqual({
      orgId: ORG,
      issueId: 'i1',
      runId: 'r1',
      agentId: 'a1',
      outcome: 'completed',
      verdict: null,
      message: null,
      code: null,
      report: null,
      startedAt: '2026-01-01T00:00:00.000Z',
      settledAt: '2026-01-01T00:01:00.000Z',
      budgetExhaustion: null,
    });
    assertMatchesCatalog('platform:issues:execution-settled', plain.payload);
    events.emit(ORG, {
      type: 'issue-execution-settled',
      issueId: 'i1',
      runId: 'r3',
      agentId: 'a1',
      outcome: 'completed',
      verdict: 'approved',
      startedAt: '2026-01-01T00:00:00.000Z',
      settledAt: '2026-01-01T00:01:00.000Z',
    });
    const withVerdict = bus.last();
    expect(withVerdict.payload).toMatchObject({ runId: 'r3', verdict: 'approved' });
    assertMatchesCatalog('platform:issues:execution-settled', withVerdict.payload);
    events.emit(ORG, {
      type: 'issue-execution-settled',
      issueId: 'i1',
      runId: 'r2',
      agentId: 'a1',
      outcome: 'budget-exhausted',
      message: 'daily budget reached',
      code: 'budget_exceeded',
      startedAt: '2026-01-01T00:00:00.000Z',
      settledAt: '2026-01-01T00:01:00.000Z',
      budgetExhaustion: { message: 'daily budget reached' },
    });
    const withBudget = bus.last();
    expect(withBudget.payload).toMatchObject({
      outcome: 'budget-exhausted',
      message: 'daily budget reached',
      code: 'budget_exceeded',
      budgetExhaustion: { message: 'daily budget reached' },
    });
    assertMatchesCatalog('platform:issues:execution-settled', withBudget.payload);
  });

  test('board, label and rule-notification events are not bridged', () => {
    const { events, bus } = harness();
    events.emit(ORG, { type: 'rule-notification', boardId: 'b1', issueId: 'i1', text: 'hi' });
    events.emit(ORG, { type: 'board-deleted', boardId: 'b1' });
    events.emit(ORG, { type: 'label-deleted', labelId: 'l1' });
    expect(bus.published).toHaveLength(0);
  });

  test('a throwing bus never propagates into the issue events port', () => {
    const { events, bus } = harness();
    bus.throwOnPublish = true;
    expect(() => {
      events.emit(ORG, { type: 'issue', issue: issueRecord() });
    }).not.toThrow();
  });
});
