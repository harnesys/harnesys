import { describe, expect, test } from 'bun:test';
import type { IssueFireTrailEntry } from '../../domain/issue/issue.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { MemoryThreads, memoryThread } from '../threads/thread.fakes.ts';
import { MemoryIssues } from './create-issue.use-case.fakes.ts';
import { issueRecord, RecordingEvents } from './dispatch-issue-execution.fakes.ts';
import { recordIssueRunStarted } from './issue-run-start-trail.ts';

const ORG = 'org-1';
const ISSUE = 'issue-1';
const THREAD = 'thread-1';
const RUN = 'run-1';
const NOW = '2026-01-01T00:00:00.000Z';

class PassthroughTransactions extends OrgTransactionPort {
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    void work();
  }
}

function fixture(fireTrail: IssueFireTrailEntry[]) {
  const issues = new MemoryIssues();
  issues.rows.set(
    ISSUE,
    issueRecord({
      id: ISSUE,
      fireTrail,
      blockedReason: 'queued: 1 of 1 runs busy in organization Acme, position 1',
    }),
  );
  const threads = new MemoryThreads();
  threads.seed(memoryThread({ id: THREAD, orgId: ORG, kind: 'issue', issueId: ISSUE }));
  const events = new RecordingEvents();
  return {
    ports: {
      issues,
      threads,
      events,
      transactions: new PassthroughTransactions(),
    },
    issues,
    events,
  };
}

function queuedEntry() {
  return {
    agentId: 'agent-1',
    statusKey: 'todo',
    ruleId: 'rule-1',
    runId: RUN,
    reason: 'rule' as const,
    outcome: 'queued' as const,
    reasonCode: 'capacity' as const,
    error: 'queued: 1 of 1 runs busy in organization Acme, position 1',
    at: NOW,
  };
}

describe('recordIssueRunStarted', () => {
  test('appends the fired entry with the run id once and clears the block', async () => {
    const parts = fixture([queuedEntry()]);

    await recordIssueRunStarted(parts.ports, { orgId: ORG, threadId: THREAD, runId: RUN });
    const stored = await parts.issues.findById(ORG, ISSUE);
    expect(stored?.fireTrail).toHaveLength(2);
    expect(stored?.fireTrail.at(-1)).toMatchObject({
      agentId: 'agent-1',
      statusKey: 'todo',
      ruleId: 'rule-1',
      runId: RUN,
      reason: 'rule',
      outcome: 'fired',
    });
    expect(stored?.blockedReason).toBeNull();
    expect(parts.events.issueChanges).toHaveLength(1);

    await recordIssueRunStarted(parts.ports, { orgId: ORG, threadId: THREAD, runId: RUN });
    expect((await parts.issues.findById(ORG, ISSUE))?.fireTrail).toHaveLength(2);
    expect(parts.events.issueChanges).toHaveLength(1);
  });

  test('two concurrent starts for one run leave exactly one fired entry', async () => {
    const parts = fixture([queuedEntry()]);

    await Promise.all([
      recordIssueRunStarted(parts.ports, { orgId: ORG, threadId: THREAD, runId: RUN }),
      recordIssueRunStarted(parts.ports, { orgId: ORG, threadId: THREAD, runId: RUN }),
    ]);

    const trail = (await parts.issues.findById(ORG, ISSUE))?.fireTrail ?? [];
    expect(trail.filter((entry) => entry.outcome === 'fired')).toHaveLength(1);
    expect(trail).toHaveLength(2);
  });

  test('a run that was never queued writes nothing', async () => {
    const parts = fixture([
      {
        agentId: 'agent-1',
        statusKey: 'todo',
        runId: RUN,
        reason: 'rule',
        outcome: 'fired',
        at: NOW,
      },
    ]);
    await recordIssueRunStarted(parts.ports, { orgId: ORG, threadId: THREAD, runId: RUN });
    expect((await parts.issues.findById(ORG, ISSUE))?.fireTrail).toHaveLength(1);
    expect(parts.events.issueChanges).toEqual([]);
  });
});
