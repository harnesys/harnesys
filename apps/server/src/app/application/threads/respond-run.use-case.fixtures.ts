import type {
  RunEventStore,
  RunLifecycleStore,
  RunRecord,
  SessionEvent,
  SessionHandle,
  TruncateThreadResult,
} from 'harnesys';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';

export class StubRunEventStore implements RunEventStore {
  constructor(private readonly runEvents: SessionEvent[]) {}
  next(): number {
    return 1;
  }
  async append(): Promise<SessionEvent[]> {
    return [];
  }
  async tail(): Promise<SessionEvent[]> {
    return [];
  }
  async latestSeq(): Promise<number> {
    return this.runEvents.length;
  }
  async listByRun(): Promise<SessionEvent[]> {
    return [...this.runEvents];
  }
  async listByThread(): Promise<SessionEvent[]> {
    return [...this.runEvents];
  }
  async eventAt(): Promise<SessionEvent | null> {
    return null;
  }
  async hasRun(): Promise<boolean> {
    return this.runEvents.length > 0;
  }
  appendForThread(): SessionEvent[] {
    return [];
  }
  truncateThreadFrom(): Promise<TruncateThreadResult> {
    throw new Error('not used');
  }
  removeEvent(): Promise<SessionEvent | null> {
    throw new Error('not used');
  }
  removeEventRange(): Promise<SessionEvent | null> {
    throw new Error('not used');
  }
}

export class StubOrgTransactions extends OrgTransactionPort {
  readonly calls: string[] = [];

  async runInTransaction<T>(_orgId: string, work: () => Promise<T>, label?: string): Promise<T> {
    this.calls.push(label ?? 'tx');
    return await work();
  }

  afterCommit(_orgId: string, fn: () => void | Promise<void>): void {
    void fn();
  }
}

export const ORG = 'org-1';
export const THREAD_ID = 'thread-1';
export const RUN_ID = 'run-1';
export const ASK_ID = 'ask/1/0';
export const APPROVAL_ID = 'approval-1';

export function makeThread(): ThreadRecord {
  return {
    id: THREAD_ID,
    orgId: ORG,
    title: 'test',
    kind: 'chat',
    visibility: 'org',
    dmKey: null,
    autoReplyAgentId: null,
    policy: { version: 1 },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    workspaceRef: null,
    archivedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function makeApproval(overrides: Partial<ApprovalRecord> = {}): ApprovalRecord {
  return {
    id: APPROVAL_ID,
    runId: RUN_ID,
    agentId: 'agent-1',
    threadId: THREAD_ID,
    interruptId: ASK_ID,
    kind: 'tool',
    question: 'allow?',
    options: ['approve', 'approve_once', 'deny'],
    context: { source: 'permission', ops: ['tool:write_file'] },
    status: 'pending',
    targetActorId: 'actor-1',
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: new Date().toISOString(),
    ...overrides,
    archivedAt: overrides.archivedAt ?? null,
  };
}

export class StubLifecycle implements RunLifecycleStore {
  async get(id: string): Promise<RunRecord | null> {
    return id === RUN_ID ? makeRunRecord() : null;
  }
  create(): Promise<RunRecord> {
    return Promise.resolve(makeRunRecord());
  }
  activeByThread(): Promise<RunRecord | null> {
    return Promise.resolve(null);
  }
  listActiveByAgent(): Promise<RunRecord[]> {
    return Promise.resolve([]);
  }
  listActiveByThreads(): Promise<RunRecord[]> {
    return Promise.resolve([]);
  }
  childrenByParent(): Promise<RunRecord[]> {
    return Promise.resolve([]);
  }
  claim(): Promise<RunRecord | null> {
    return Promise.resolve(null);
  }
  transition(): Promise<RunRecord> {
    return Promise.resolve(makeRunRecord());
  }
  renewLease(): Promise<boolean> {
    return Promise.resolve(false);
  }
  listClaimable(): Promise<RunRecord[]> {
    return Promise.resolve([]);
  }
  listDueTimers(): Promise<RunRecord[]> {
    return Promise.resolve([]);
  }
  listWaitingAwait(): Promise<RunRecord[]> {
    return Promise.resolve([]);
  }
  listStaleRunning(): Promise<RunRecord[]> {
    return Promise.resolve([]);
  }
}

export class StubSession implements SessionHandle {
  constructor(
    private readonly onRespond?: () => Promise<void> | void,
    private readonly onReject?: () => Promise<void> | void,
  ) {}
  send(): Promise<{ runId: string }> {
    return Promise.resolve({ runId: RUN_ID });
  }
  async respond(): Promise<void> {
    await this.onRespond?.();
  }
  async reject(): Promise<void> {
    await this.onReject?.();
  }
  async cancel(): Promise<void> {}
  subscribe(): AsyncIterable<SessionEvent> {
    return (async function* () {})();
  }
  runOf(): Promise<RunRecord | null> {
    return Promise.resolve(null);
  }
  activeRun(): Promise<RunRecord | null> {
    return Promise.resolve(null);
  }
}

export function makeRunRecord(): RunRecord {
  return {
    runId: RUN_ID,
    threadId: THREAD_ID,
    agentId: 'agent-1',
    status: 'needs_input' as const,
    leaseEpoch: 0,
    attempt: 0,
    lastSeq: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
