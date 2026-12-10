import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import type { IssueDomainEvent, IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  IssueExecutionJournalPort,
  type SettleIssueExecutionInput,
} from '../../domain/issue/issue-execution-journal.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { observeRunTerminal } from './observe-run-terminal.ts';

function event(type: string): SessionEvent {
  return { type, runId: 'run-1', seq: 1 } as SessionEvent;
}

describe('observeRunTerminal', () => {
  function stubExecutions(released: string[]): IssueExecutionPort {
    const port: Pick<IssueExecutionPort, 'releaseByRunId'> = {
      releaseByRunId: async (_orgId: string, runId: string): Promise<IssueExecution | null> => {
        released.push(runId);
        return null;
      },
    };
    return port as IssueExecutionPort;
  }

  function stubWorktrees(cleared: string[]): RepositoryWorktreePort {
    const port: Pick<RepositoryWorktreePort, 'clearActiveRun'> = {
      clearActiveRun: async (_orgId: string, runId: string): Promise<void> => {
        cleared.push(runId);
      },
    };
    return port as RepositoryWorktreePort;
  }

  test('releases execution and worktree active-run on terminal event', async () => {
    const released: string[] = [];
    const cleared: string[] = [];
    await observeRunTerminal(
      {
        orgId: 'org-1',
        issueExecutions: stubExecutions(released),
        worktrees: stubWorktrees(cleared),
      },
      'run-1',
      [event('run.completed')],
    );
    expect(released).toEqual(['run-1']);
    expect(cleared).toEqual(['run-1']);
  });

  test('keeps reservation on non-terminal events', async () => {
    const released: string[] = [];
    await observeRunTerminal(
      { orgId: 'org-1', issueExecutions: stubExecutions(released) },
      'run-1',
      [event('tool'), event('text-delta')],
    );
    expect(released).toEqual([]);
  });

  test('release failure is logged, not thrown', async () => {
    const warnings: unknown[][] = [];
    const failing = stubFailingExecutions();
    const logger = {
      debug: () => undefined,
      info: () => undefined,
      warn: (message: string, extra: unknown) => warnings.push([message, extra]),
      error: () => undefined,
    };
    await observeRunTerminal({ orgId: 'org-1', issueExecutions: failing, logger }, 'run-1', [
      event('run.completed'),
    ]);
    expect(warnings).toHaveLength(1);
  });

  test('settles journal before emit with stopReason, emits once on redelivery', async () => {
    const execution = executionOf();
    let releaseCalls = 0;
    const executions = stubExecutionsReturning(execution, () => {
      releaseCalls += 1;
      return releaseCalls === 1;
    });
    const settles: SettleIssueExecutionInput[] = [];
    const emitted: IssueDomainEvent[] = [];
    const deps = {
      orgId: 'org-1',
      issueExecutions: executions,
      journal: stubJournal(settles),
      events: stubEvents(emitted),
    };
    await observeRunTerminal(deps, 'run-1', [
      { type: 'run.cancelled', runId: 'run-1', reason: 'issue closed', seq: 1 } as SessionEvent,
    ]);
    await observeRunTerminal(deps, 'run-1', [
      { type: 'run.cancelled', runId: 'run-1', reason: 'issue closed', seq: 1 } as SessionEvent,
    ]);
    const first = settles[0];
    const second = settles[1];
    if (!first || !second) {
      throw new Error('expected two settlements');
    }
    expect(settles).toEqual([
      { outcome: 'cancelled', stopReason: 'issue closed', settledAt: first.settledAt },
      { outcome: 'cancelled', stopReason: 'issue closed', settledAt: second.settledAt },
    ]);
    expect(emitted).toHaveLength(1);
    const settledEvent = emitted[0];
    if (settledEvent?.type !== 'issue-execution-settled') {
      throw new Error('expected issue-execution-settled event');
    }
    expect(settledEvent.stopReason).toBe('issue closed');
    expect(settledEvent.outcome).toBe('cancelled');
  });
});

function executionOf(): IssueExecution {
  return {
    id: 'exec-1',
    orgId: 'org-1',
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId: 'issue:issue-1:doing:agent-1',
    leaseEpoch: 1,
    state: 'active',
    requestedStatus: 'doing',
    ruleId: null,
    profileId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:01:00.000Z',
  };
}

function stubExecutionsReturning(
  execution: IssueExecution,
  released: () => boolean,
): IssueExecutionPort {
  const port: Pick<IssueExecutionPort, 'releaseByRunId'> = {
    releaseByRunId: async (): Promise<IssueExecution | null> => (released() ? execution : null),
  };
  return port as IssueExecutionPort;
}

function stubJournal(settles: SettleIssueExecutionInput[]): IssueExecutionJournalPort {
  const port: Pick<IssueExecutionJournalPort, 'settleByRunId' | 'listByIssue'> = {
    listByIssue: async () => [],
    settleByRunId: async (
      _orgId: string,
      _runId: string,
      input: SettleIssueExecutionInput,
    ): Promise<IssueExecution | null> => {
      settles.push(input);
      return null;
    },
  };
  return port as IssueExecutionJournalPort;
}

function stubEvents(emitted: IssueDomainEvent[]): IssueEventsPort {
  const port: Pick<IssueEventsPort, 'emit'> = {
    emit: (_orgId: string, event: IssueDomainEvent): void => {
      emitted.push(event);
    },
  };
  return port as IssueEventsPort;
}

function stubFailingExecutions(): IssueExecutionPort {
  const port: Pick<IssueExecutionPort, 'releaseByRunId'> = {
    releaseByRunId: async (): Promise<never> => {
      throw new Error('SQLITE_BUSY');
    },
  };
  return port as IssueExecutionPort;
}
