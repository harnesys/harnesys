import { describe, expect, test } from 'bun:test';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  type IssueAttemptsSnapshot,
  type IssueBoardStatusAttemptsRow,
  IssueExecutionJournalPort,
  type SettleIssueExecutionInput,
} from '../../domain/issue/issue-execution-journal.port.ts';
import { releaseIssueExecution } from './release-issue-execution.ts';

const ORG = 'org-1';
const AT = '2026-12-03T00:00:00.000Z';

function execution(parts: Partial<IssueExecution> = {}): IssueExecution {
  return {
    id: 'exec-1',
    orgId: ORG,
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId: 'corr-1',
    leaseEpoch: 1,
    state: 'active',
    requestedStatus: 'doing',
    ruleId: null,
    profileId: null,
    outcome: null,
    stopReason: null,
    settledAt: null,
    createdAt: AT,
    updatedAt: AT,
    ...parts,
  };
}

class RecordingEvents extends IssueEventsPort {
  readonly emitted: IssueDomainEvent[] = [];

  subscribe(): () => void {
    return () => {};
  }

  emit(_orgId: string, event: IssueDomainEvent): void {
    this.emitted.push(event);
  }
}

class FakeJournal extends IssueExecutionJournalPort {
  settled: SettleIssueExecutionInput | null = null;

  constructor(
    private readonly settleResult: IssueExecution | null,
    private readonly rows: IssueExecution[] = [],
  ) {
    super();
  }

  async settleByRunId(
    _orgId: string,
    _runId: string,
    input: SettleIssueExecutionInput,
  ): Promise<IssueExecution | null> {
    this.settled = input;
    return this.settleResult;
  }

  async listByIssue(_orgId: string, _issueId: string): Promise<IssueExecution[]> {
    return this.rows;
  }

  listByIssues(_orgId: string, _issueIds: readonly string[]): Promise<IssueExecution[]> {
    throw new Error('not used');
  }

  findLatestSettled(_orgId: string, _issueId: string): Promise<IssueExecution | null> {
    throw new Error('not used');
  }

  getAttemptsSnapshot(
    _orgId: string,
    _issueId: string,
    _statusKey: string,
    _assigneeAgentId: string | null,
  ): Promise<IssueAttemptsSnapshot> {
    throw new Error('not used');
  }

  listBoardStatusAttempts(_orgId: string): Promise<IssueBoardStatusAttemptsRow[]> {
    throw new Error('not used');
  }
}

function executionsPort(row: IssueExecution | null): IssueExecutionPort {
  return {
    releaseByRunId: async () => row,
  } as never;
}

function settledEventOf(events: RecordingEvents) {
  const event = events.emitted.find((row) => row.type === 'issue-execution-settled');
  if (event === undefined || event.type !== 'issue-execution-settled') {
    throw new Error('no settled event emitted');
  }
  return event;
}

describe('releaseIssueExecution settled outcome', () => {
  test('emits the outcome the journal just settled', async () => {
    const events = new RecordingEvents();
    const journal = new FakeJournal(
      execution({ outcome: 'cancelled', stopReason: 'stopped by owner', settledAt: AT }),
    );
    await releaseIssueExecution(
      { orgId: ORG, issueExecutions: executionsPort(execution()), journal, events },
      'run-1',
      AT,
      { kind: 'cancelled', message: 'stopped by owner' },
    );
    const settled = settledEventOf(events);
    expect(settled.outcome).toBe('cancelled');
    expect(settled.stopReason).toBe('stopped by owner');
  });

  test('emits the verdict of the journal row that settled the run', async () => {
    const events = new RecordingEvents();
    const journal = new FakeJournal(
      execution({ outcome: 'completed', verdict: 'approved', settledAt: AT }),
    );
    await releaseIssueExecution(
      {
        orgId: ORG,
        issueExecutions: executionsPort(execution({ verdict: 'rejected' })),
        journal,
        events,
      },
      'run-1',
      AT,
      { kind: 'completed' },
    );
    const settled = settledEventOf(events);
    expect(settled.verdict).toBe('approved');
  });

  test('falls back to the released row verdict when the journal has no row', async () => {
    const events = new RecordingEvents();
    await releaseIssueExecution(
      {
        orgId: ORG,
        issueExecutions: executionsPort(execution({ verdict: 'rejected' })),
        events,
      },
      'run-1',
      AT,
      { kind: 'completed' },
    );
    const settled = settledEventOf(events);
    expect(settled.verdict).toBe('rejected');
  });

  test('an already settled run reports the journal outcome, not the caller value', async () => {
    const events = new RecordingEvents();
    const journal = new FakeJournal(null, [
      execution({
        runId: 'run-1',
        outcome: 'cancelled',
        stopReason: 'card cancelled by owner',
        settledAt: AT,
      }),
    ]);
    await releaseIssueExecution(
      { orgId: ORG, issueExecutions: executionsPort(execution()), journal, events },
      'run-1',
      AT,
      { kind: 'completed' },
    );
    const settled = settledEventOf(events);
    expect(settled.outcome).toBe('cancelled');
    expect(settled.stopReason).toBe('card cancelled by owner');
  });
});
