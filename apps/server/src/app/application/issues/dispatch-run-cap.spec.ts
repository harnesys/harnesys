import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { MemoryIssues } from './create-issue.use-case.fakes.ts';
import {
  createDriver,
  createMaterializations,
  createSources,
  createWorktrees,
  issueRecord,
  MemoryIssueExecutions,
  NOW,
  RecordingEvents,
  SilentLogger,
  StubIssueFire,
  StubMachineConfig,
  sourceRecord,
  stubCreateIssueWorktree,
} from './dispatch-issue-execution.fakes.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import {
  DEFAULT_MAX_RUNS_PER_STATUS,
  effectiveMaxRunsPerStatus,
  runCapReachedText,
} from './dispatch-run-cap.ts';

const ORG = 'org-1';

function board(parts: {
  maxRunsPerStatus?: number;
  statusOverride?: number | null;
}): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: 'org-1',
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [
      {
        key: 'in_progress',
        label: 'In Progress',
        category: 'started',
        order: 0,
        isEntry: false,
        maxRunsPerStatus: parts.statusOverride,
      },
    ],
    rules: [],
    ...(parts.maxRunsPerStatus === undefined ? {} : { maxRunsPerStatus: parts.maxRunsPerStatus }),
  };
}

describe('effective max runs per status', () => {
  test('status override beats the board default', () => {
    expect(
      effectiveMaxRunsPerStatus(board({ maxRunsPerStatus: 5, statusOverride: 3 }), 'in_progress'),
    ).toBe(3);
  });

  test('a null status override falls back to the board default', () => {
    expect(
      effectiveMaxRunsPerStatus(
        board({ maxRunsPerStatus: 5, statusOverride: null }),
        'in_progress',
      ),
    ).toBe(5);
  });

  test('without any configuration the platform default applies', () => {
    expect(effectiveMaxRunsPerStatus(board({}), 'in_progress')).toBe(DEFAULT_MAX_RUNS_PER_STATUS);
    expect(DEFAULT_MAX_RUNS_PER_STATUS).toBe(10);
  });

  test('a status without an override uses the board default while others keep theirs', () => {
    const record = board({ maxRunsPerStatus: 7, statusOverride: 2 });
    record.statuses.push({
      key: 'review',
      label: 'Review',
      category: 'started',
      order: 1,
      isEntry: false,
    });
    expect(effectiveMaxRunsPerStatus(record, 'in_progress')).toBe(2);
    expect(effectiveMaxRunsPerStatus(record, 'review')).toBe(7);
  });
});

describe('run cap reached text', () => {
  test('names the attempt count and the status', () => {
    expect(runCapReachedText(10, 'in_progress')).toBe('run cap reached: 10 runs in in_progress');
  });
});

function executionRow(parts: Partial<IssueExecution> & { id: string }): IssueExecution {
  return {
    orgId: ORG,
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId: 'issue:issue-1:in_progress:agent-1',
    leaseEpoch: 1,
    state: 'released',
    requestedStatus: 'in_progress',
    ruleId: null,
    profileId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

function capDispatchInput(parts: {
  issue: ReturnType<typeof issueRecord>;
  issues: MemoryIssues;
  fire: StubIssueFire;
  executions: MemoryIssueExecutions;
  events: RecordingEvents;
  journal: MemoryIssueExecutionJournal;
  explicit?: boolean;
  capGraceRuns?: number;
}): Parameters<typeof dispatchIssueExecution>[0] {
  return {
    orgId: ORG,
    issue: parts.issue,
    board: board({ statusOverride: 2 }),
    statusKey: 'in_progress',
    agentId: 'agent-1',
    reason: 'rule',
    matchedLabelId: null,
    ...(parts.explicit === true ? { explicit: true } : {}),
    ...(parts.capGraceRuns === undefined ? {} : { capGraceRuns: parts.capGraceRuns }),
    journal: parts.journal,
    executions: parts.executions,
    fire: parts.fire,
    issues: parts.issues,
    sources: createSources(sourceRecord('src-1')),
    materializations: createMaterializations(),
    events: parts.events,
    worktrees: createWorktrees(null),
    machineConfig: new StubMachineConfig(),
    driver: createDriver('main'),
    createIssueWorktree: stubCreateIssueWorktree(),
    logger: new SilentLogger(),
  };
}

function capFixture() {
  const issues = new MemoryIssues();
  const issue = issueRecord({ statusKey: 'todo' });
  issues.rows.set('issue-1', issue);
  return {
    issue,
    issues,
    executions: new MemoryIssueExecutions(),
    fire: new StubIssueFire(),
    events: new RecordingEvents(),
    journal: new MemoryIssueExecutionJournal([
      executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
    ]),
  };
}

describe('dispatchIssueExecution run cap', () => {
  test('automatic dispatch at the status cap is suppressed with blockedReason and a trail entry', async () => {
    const parts = capFixture();
    const result = await dispatchIssueExecution(capDispatchInput(parts));
    expect(result).toEqual({
      kind: 'cap-blocked',
      notification: 'run cap reached: 2 runs in in_progress',
    });
    expect(parts.fire.requests).toHaveLength(0);
    expect(parts.executions.single()).toBeNull();
    const stored = parts.issues.rows.get('issue-1');
    expect(stored?.blockedReason).toBe('run cap reached: 2 runs in in_progress');
    expect(stored?.fireTrail.at(-1)?.outcome).toBe('suppressed');
    expect(stored?.fireTrail.at(-1)?.reasonCode).toBe('cap-reached');
    expect(stored?.fireTrail.at(-1)?.error).toBe('run cap reached: 2 runs in in_progress');
    expect(parts.events.issueChanges).toHaveLength(1);
  });

  test('an explicit dispatch bypasses the cap once', async () => {
    const parts = capFixture();
    const result = await dispatchIssueExecution(capDispatchInput({ ...parts, explicit: true }));
    expect(result).toEqual({ kind: 'dispatched', runId: 'run-1', outcome: 'fired' });
    expect(parts.fire.requests).toHaveLength(1);
    expect(parts.issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });

  test('capGraceRuns allows one extra dispatch at cap and blocks the next automatic attempt', async () => {
    const atCap = capFixture();
    const first = await dispatchIssueExecution(capDispatchInput({ ...atCap, capGraceRuns: 1 }));
    expect(first).toEqual({ kind: 'dispatched', runId: 'run-1', outcome: 'fired' });

    const pastGrace = capFixture();
    pastGrace.journal = new MemoryIssueExecutionJournal([
      executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
      executionRow({ id: 'exec-3', outcome: 'completed', settledAt: NOW, runId: 'run-3' }),
    ]);
    const second = await dispatchIssueExecution(
      capDispatchInput({ ...pastGrace, capGraceRuns: 1 }),
    );
    expect(second).toEqual({
      kind: 'cap-blocked',
      notification: 'run cap reached: 3 runs in in_progress',
    });
    expect(pastGrace.fire.requests).toHaveLength(0);
  });
});
