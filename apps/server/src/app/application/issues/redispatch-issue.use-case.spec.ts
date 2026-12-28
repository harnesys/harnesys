import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { IssueFireResult } from '../../domain/issue/issue-fire.port.ts';
import {
  stubActingActors,
  stubAssignments,
  stubPublics,
  stubRuleDirectory,
} from './assignment.test-fakes.ts';
import {
  MemoryAgents,
  MemoryBoards,
  MemoryIssues,
  MemoryLabels,
  MemorySources,
  StubProfiles,
} from './create-issue.use-case.fakes.ts';
import {
  createDriver,
  createMaterializations,
  createWorktrees,
  MemoryIssueExecutions,
  StubCreateIssueWorktree,
  StubIssueFire,
  StubMachineConfig,
} from './create-issue.use-case.work-fakes.ts';
import { issueRecord, NOW, RecordingEvents } from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import { RedispatchIssueUseCase } from './redispatch-issue.use-case.ts';

const ORG = 'org-1';

function agent(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG,
    name: 'Coder',
    role: 'coder',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function board(rules: BoardRuleRecord[] = []): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    maxRunsPerStatus: 2,
    statuses: [{ key: 'todo', label: 'Todo', category: 'started', order: 0, isEntry: true }],
    rules,
  };
}

function executionRow(parts: Partial<IssueExecution> & { id: string }): IssueExecution {
  return {
    orgId: ORG,
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId: 'issue:issue-1:todo:agent-1',
    leaseEpoch: 1,
    state: 'released',
    requestedStatus: 'todo',
    ruleId: null,
    profileId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

interface Harness {
  useCase: RedispatchIssueUseCase;
  issues: MemoryIssues;
  fire: StubIssueFire;
}

function harness(
  journal: MemoryIssueExecutionJournal,
  rules: BoardRuleRecord[] = [],
  scripts?: unknown,
): Harness {
  const issues = new MemoryIssues();
  const fire = new StubIssueFire();
  const useCase = new RedispatchIssueUseCase(
    issues,
    new MemoryBoards(board(rules)),
    new MemoryAgents(agent()),
    new MemoryLabels(),
    new StubProfiles(),
    new MemoryIssueExecutions(),
    journal,
    fire,
    new RecordingEvents(),
    createWorktrees(),
    new StubMachineConfig(),
    createDriver(),
    { requestProxy: async () => new Response('') } as never,
    new MemorySources(null),
    createMaterializations(),
    { reconcileIssue: async () => {} } as never,
    stubAssignments(issues),
    stubActingActors(),
    stubPublics(),
    stubRuleDirectory(),
    new StubCreateIssueWorktree(),
    new SilentLogger(),
    scripts as never,
  );
  return { useCase, issues, fire };
}

function seedIssue(h: Harness, overrides: Partial<ReturnType<typeof issueRecord>> = {}): void {
  h.issues.rows.set(
    'issue-1',
    issueRecord({
      statusKey: 'todo',
      sourceId: null,
      branch: null,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
      ...overrides,
    }),
  );
}

describe('RedispatchIssueUseCase run cap', () => {
  test('a manual redispatch is explicit: the run cap is lifted once', async () => {
    const h = harness(
      new MemoryIssueExecutionJournal([
        executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
        executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
      ]),
    );
    seedIssue(h);
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1', body: {} });
    expect(result.outcome).toBe('fired');
    expect(result.retryAt).toBeNull();
    expect(result.message).toBeNull();
    expect(h.fire.requests).toHaveLength(1);
    expect(h.fire.requests[0]?.agentId).toBe('agent-1');
    expect(h.fire.requests[0]?.reason).toBe('override');
  });

  function assignedHarness(result?: IssueFireResult): Harness {
    const h = harness(new MemoryIssueExecutionJournal([]));
    if (result !== undefined) {
      h.fire.result = result;
    }
    seedIssue(h);
    return h;
  }

  test('thread-busy from the fire is surfaced as a deferred outcome', async () => {
    const h = assignedHarness({ outcome: 'thread-busy' });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1', body: {} });
    expect(result.outcome).toBe('thread-busy');
    expect(result.message).toContain('the issue thread is busy');
    expect(result.message).toContain('do not redispatch again');
    expect(h.fire.requests).toHaveLength(1);
  });

  test('failed from the fire is surfaced as failed with the launch error', async () => {
    const h = assignedHarness({ outcome: 'failed', error: 'launch failed' });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1', body: {} });
    expect(result.outcome).toBe('failed');
    expect(result.retryAt).toBeNull();
    expect(result.message).toBe('launch failed');
    expect(h.fire.requests).toHaveLength(1);
  });

  test('queued from the fire is surfaced as queued with the capacity reason', async () => {
    const h = assignedHarness({
      outcome: 'queued',
      runId: 'run-q',
      reason: 'queued: 3 of 3 runs busy in organization Acme, position 2',
    });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1', body: {} });
    expect(result.outcome).toBe('queued');
    expect(result.message).toContain('queued: 3 of 3 runs busy in organization Acme, position 2');
    expect(result.message).toContain('do not redispatch again');
    expect(h.fire.requests).toHaveLength(1);
  });
});

describe('RedispatchIssueUseCase fallback attempts context', () => {
  function attemptsRule(): BoardRuleRecord {
    return {
      id: 'rule-attempts',
      trigger: { type: 'status_entered', statusKey: 'todo' },
      conditions: [{ type: 'attempts', scope: 'status', op: 'gte', value: 1 }],
      guards: [],
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } }],
      position: 0,
      enabled: true,
      createdByUserId: null,
      createdByActorId: null,
      createdAt: NOW,
    };
  }

  function unassignedHarness(journal: MemoryIssueExecutionJournal): Harness {
    const h = harness(journal, [attemptsRule()]);
    seedIssue(h, { assigneeAgentId: null, assigneeActorId: null });
    return h;
  }

  test('an attempts-gated rule is picked as the fallback target when the journal satisfies it', async () => {
    const h = unassignedHarness(
      new MemoryIssueExecutionJournal([
        executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      ]),
    );

    await h.useCase.execute({ orgId: ORG, issueId: 'issue-1', body: {} });

    expect(h.fire.requests).toHaveLength(1);
    expect(h.fire.requests[0]?.agentId).toBe('agent-1');
    expect(h.fire.requests[0]?.ruleId).toBe('rule-attempts');
  });

  test('without enough attempts in the journal the gated rule never matches as a fallback', async () => {
    const h = unassignedHarness(new MemoryIssueExecutionJournal([]));

    await expect(h.useCase.execute({ orgId: ORG, issueId: 'issue-1', body: {} })).rejects.toThrow(
      'no assignee or rule to resolve redispatch target',
    );
    expect(h.fire.requests).toHaveLength(0);
  });
});

describe('RedispatchIssueUseCase script gate', () => {
  test('a running script gate blocks redispatch even without an assignee', async () => {
    const reason = 'script gate validate is still running in todo; wait for it to settle';
    const h = harness(new MemoryIssueExecutionJournal([]), [], {
      gateBlockReason: async (
        _orgId: string,
        _issue: unknown,
        options?: { allowSettledFailure?: boolean },
      ) => (options?.allowSettledFailure === true ? reason : reason),
    });
    seedIssue(h, { assigneeAgentId: null, assigneeActorId: null });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1', body: {} });
    expect(result.outcome).toBe('failed');
    expect(result.retryAt).toBeNull();
    expect(result.message).toBe(reason);
    expect(result.issue.blockedReason).toBe(reason);
    expect(h.fire.requests).toHaveLength(0);
  });

  test('a blocked dispatch result still records blockedReason and surfaces failed', async () => {
    const reason = 'script gate validate is still running in todo; wait for it to settle';
    let calls = 0;
    const h = harness(new MemoryIssueExecutionJournal([]), [], {
      gateBlockReason: async () => {
        calls += 1;
        return calls === 1 ? null : reason;
      },
    });
    seedIssue(h);
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1', body: {} });
    expect(result.outcome).toBe('failed');
    expect(result.message).toBe(reason);
    expect(result.issue.blockedReason).toBe(reason);
    expect(h.fire.requests).toHaveLength(0);
  });

  test('a settled failed script gate is bypassed by explicit redispatch', async () => {
    const failed =
      'script gate validate failed has no matching script_settled branch; fix the rule or move the card';
    const h = harness(new MemoryIssueExecutionJournal([]), [], {
      gateBlockReason: async (
        _orgId: string,
        _issue: unknown,
        options?: { allowSettledFailure?: boolean },
      ) => (options?.allowSettledFailure === true ? null : failed),
    });
    seedIssue(h, { blockedReason: failed });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1', body: {} });
    expect(result.outcome).toBe('fired');
    expect(h.fire.requests).toHaveLength(1);
    expect(h.issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });
});
