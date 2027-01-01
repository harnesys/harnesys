import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueExecutionActiveException } from '../../domain/issue/issue.error.ts';
import {
  createDriver,
  createIssues,
  createMaterializations,
  createSources,
  createWorktrees,
  MemoryIssueExecutions,
  issueRecord as makeIssue,
  NOW,
  RecordingEvents,
  SilentLogger,
  StubIssueFire,
  StubMachineConfig,
  sourceRecord,
  stubCreateIssueWorktree,
  worktreeRecord,
} from './dispatch-issue-execution.fakes.ts';
import {
  type DispatchIssueExecutionInput,
  dispatchIssueExecution,
} from './dispatch-issue-execution.ts';

function buildInput(parts: {
  issue: ReturnType<typeof makeIssue>;
  worktrees?: ReturnType<typeof createWorktrees>;
  driver?: ReturnType<typeof createDriver>;
  fire: StubIssueFire;
  executions: MemoryIssueExecutions;
  events: RecordingEvents;
  siblings?: ReturnType<typeof makeIssue>[];
  onReserved?: () => void;
  actorAgentId?: string | null;
}): DispatchIssueExecutionInput {
  return {
    orgId: 'org-1',
    issue: parts.issue,
    board: boardRecord(),
    statusKey: 'in_progress',
    agentId: 'agent-1',
    ...(parts.actorAgentId === undefined ? {} : { actorAgentId: parts.actorAgentId }),
    reason: 'rule',
    matchedLabelId: null,
    executions: parts.executions,
    fire: parts.fire,
    issues: createIssues(parts.siblings ?? []),
    sources: createSources(sourceRecord('src-1')),
    materializations: createMaterializations(),
    events: parts.events,
    worktrees: parts.worktrees ?? createWorktrees(null),
    machineConfig: new StubMachineConfig(),
    driver: parts.driver ?? createDriver('main'),
    createIssueWorktree: stubCreateIssueWorktree(),
    logger: new SilentLogger(),
    ...(parts.onReserved ? { onReserved: parts.onReserved } : {}),
  };
}

function boardRecord(): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: 'org-1',
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: '1970-01-01T00:00:00.000Z',
    updatedAt: '1970-01-01T00:00:00.000Z',
    statuses: [
      { key: 'todo', label: 'Todo', category: 'started', order: 0, isEntry: true },
      { key: 'in_progress', label: 'In Progress', category: 'started', order: 1, isEntry: false },
      { key: 'done', label: 'Done', category: 'finished', order: 2, isEntry: false },
    ],
    rules: [],
  };
}

describe('dispatchIssueExecution', () => {
  test('a blocking script gate suppresses dispatch without reserving an execution', async () => {
    const executions = new MemoryIssueExecutions();
    const fire = new StubIssueFire();
    const result = await dispatchIssueExecution({
      ...buildInput({
        issue: makeIssue({}),
        worktrees: createWorktrees(worktreeRecord()),
        fire,
        executions,
        events: new RecordingEvents(),
      }),
      scripts: { gateBlockReason: async () => 'script gate validate is still running' } as never,
    });
    expect(result).toEqual({
      kind: 'blocked',
      notification: 'script gate validate is still running',
      blockedBy: 'script',
    });
    expect(fire.requests).toHaveLength(0);
    expect(executions.single()).toBeNull();
  });

  test('worktree plan → fire receives sourceId and worktreeId, execution bound and active', async () => {
    const executions = new MemoryIssueExecutions();
    const fire = new StubIssueFire();
    const events = new RecordingEvents();
    const result = await dispatchIssueExecution(
      buildInput({
        issue: makeIssue({}),
        worktrees: createWorktrees(worktreeRecord()),
        fire,
        executions,
        events,
      }),
    );
    expect(result).toEqual({ kind: 'dispatched', runId: 'run-1', outcome: 'fired' });
    expect(fire.requests[0]?.sourceId).toBe('src-1');
    expect(fire.requests[0]?.worktreeId).toBe('wt-1');
    expect(executions.single()?.worktreeId).toBe('wt-1');
    expect(executions.single()?.state).toBe('active');
    expect(events.notifications).toEqual([]);
  });

  test('checkout plan → fire carries the primary worktree row', async () => {
    const executions = new MemoryIssueExecutions();
    const fire = new StubIssueFire();
    const events = new RecordingEvents();
    const result = await dispatchIssueExecution(
      buildInput({
        issue: makeIssue({}),
        fire,
        executions,
        events,
        driver: createDriver('main'),
      }),
    );
    expect(result).toEqual({ kind: 'dispatched', runId: 'run-1', outcome: 'fired' });
    expect(fire.requests[0]?.sourceId).toBe('src-1');
    expect(fire.requests[0]?.worktreeId).toBe('wt-primary');
    expect(executions.single()?.worktreeId).toBe('wt-primary');
  });

  test('blocked plan → no fire, rule-notification emitted, nothing reserved', async () => {
    const executions = new MemoryIssueExecutions();
    const fire = new StubIssueFire();
    const events = new RecordingEvents();
    const result = await dispatchIssueExecution(
      buildInput({
        issue: makeIssue({}),
        fire,
        executions,
        events,
        driver: createDriver('develop'),
      }),
    );
    expect(result).toEqual({
      kind: 'blocked',
      notification:
        'issue needs a worktree for branch main — create it on the issue (Create worktree / auto on status)',
    });
    expect(fire.requests).toHaveLength(0);
    expect(executions.single()).toBeNull();
    expect(events.notifications).toEqual([
      'issue needs a worktree for branch main — create it on the issue (Create worktree / auto on status)',
    ]);
  });

  test('checkout plan with an open sibling on the branch → run still fires, warning names the sibling', async () => {
    const executions = new MemoryIssueExecutions();
    const fire = new StubIssueFire();
    const events = new RecordingEvents();
    const result = await dispatchIssueExecution(
      buildInput({
        issue: makeIssue({}),
        fire,
        executions,
        events,
        siblings: [makeIssue({ id: 'issue-2', title: 'Sibling' })],
      }),
    );
    expect(result).toEqual({ kind: 'dispatched', runId: 'run-1', outcome: 'fired' });
    expect(events.notifications).toEqual([
      'open issue "Sibling" (issue-2) also uses branch main — the checkout is shared, run them sequentially or give this issue its own worktree',
    ]);
  });

  test('fire outcome thread-busy → execution released, onReserved persisted once', async () => {
    const executions = new MemoryIssueExecutions();
    const fire = new StubIssueFire();
    fire.result = { outcome: 'thread-busy' };
    const events = new RecordingEvents();
    let reservedCalls = 0;
    const result = await dispatchIssueExecution(
      buildInput({
        issue: makeIssue({}),
        fire,
        executions,
        events,
        onReserved: () => {
          reservedCalls += 1;
        },
      }),
    );
    expect(result).toEqual({ kind: 'dispatched', runId: null, outcome: 'thread-busy' });
    expect(reservedCalls).toBe(1);
    expect(executions.single()?.state).toBe('released');
  });

  test('fire outcome queued → reservation activated with the run id and kept', async () => {
    const executions = new MemoryIssueExecutions();
    const fire = new StubIssueFire();
    fire.result = {
      outcome: 'queued',
      runId: 'run-q',
      reason: 'queued: 1 of 1 runs busy in organization org-1, position 1',
    };
    const events = new RecordingEvents();
    const result = await dispatchIssueExecution(
      buildInput({ issue: makeIssue({}), fire, executions, events }),
    );
    expect(result).toEqual({
      kind: 'queued',
      runId: 'run-q',
      reason: 'queued: 1 of 1 runs busy in organization org-1, position 1',
    });
    expect(fire.cancelledRuns).toEqual([]);
    expect(executions.single()?.state).toBe('active');
    expect(executions.single()?.runId).toBe('run-q');
    expect(await executions.findActiveByIssue('org-1', 'issue-1')).not.toBeNull();
  });
});

async function seedActiveExecution(
  executions: MemoryIssueExecutions,
  parts: { agentId: string; statusKey: string; runId: string },
): Promise<void> {
  const reserved = await executions.reserve({
    id: 'exec-active',
    orgId: 'org-1',
    issueId: 'issue-1',
    agentId: parts.agentId,
    correlationId: `issue:issue-1:${parts.statusKey}:${parts.agentId}`,
    requestedStatus: parts.statusKey,
    createdAt: NOW,
    updatedAt: NOW,
  });
  await executions.activate('org-1', reserved.id, parts.runId, NOW);
}

describe('dispatchIssueExecution with active execution', () => {
  test('own active execution + actor match → execution marked handoff, nothing fires', async () => {
    const executions = new MemoryIssueExecutions();
    await seedActiveExecution(executions, {
      agentId: 'agent-1',
      statusKey: 'todo',
      runId: 'run-old',
    });
    const fire = new StubIssueFire();
    const events = new RecordingEvents();
    const result = await dispatchIssueExecution(
      buildInput({
        issue: makeIssue({}),
        fire,
        executions,
        events,
        actorAgentId: 'agent-1',
      }),
    );
    expect(result).toEqual({ kind: 'handoff-pending' });
    expect(fire.requests).toHaveLength(0);
    expect(executions.rows.get('exec-active')?.state).toBe('handoff');
    expect(executions.rows.get('exec-active')?.runId).toBe('run-old');
    expect(executions.rows.size).toBe(1);
  });

  test("other agent's active execution → conflict, nothing fires", async () => {
    const executions = new MemoryIssueExecutions();
    await seedActiveExecution(executions, {
      agentId: 'agent-2',
      statusKey: 'todo',
      runId: 'run-old',
    });
    const fire = new StubIssueFire();
    const events = new RecordingEvents();
    const failure = await dispatchIssueExecution(
      buildInput({
        issue: makeIssue({}),
        fire,
        executions,
        events,
        actorAgentId: 'agent-1',
      }),
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(IssueExecutionActiveException);
    expect(failure).toMatchObject({
      message: expect.stringMatching(/\(run run-old\).*finished or cancelled column/),
    });
    expect(fire.requests).toHaveLength(0);
  });

  test('a failing onReserved releases the reservation and leaves no active execution', async () => {
    const executions = new MemoryIssueExecutions();
    const fire = new StubIssueFire();
    const events = new RecordingEvents();
    await expect(
      dispatchIssueExecution(
        buildInput({
          issue: makeIssue({}),
          fire,
          executions,
          events,
          onReserved: () => {
            throw new Error('assignment rejected');
          },
        }),
      ),
    ).rejects.toThrow('assignment rejected');
    expect(fire.requests).toHaveLength(0);
    expect(executions.single()?.state).toBe('released');
    const active = await executions.findActiveByIssue('org-1', 'issue-1');
    expect(active).toBeNull();
  });
});
