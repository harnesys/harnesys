import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { ImmediateTransactions } from './assignment.service.fixture.ts';
import { stubAssignments, stubRuleDirectory } from './assignment.test-fakes.ts';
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
  issueRecord,
  MemoryIssueExecutions,
  RecordingEvents,
  StubIssueFire,
  StubMachineConfig,
  stubCreateIssueWorktree,
} from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import { ReconcileIssueUseCase } from './reconcile-issue.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

function board(): IssueBoardRecord {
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
    statuses: BOARD_TEMPLATES.dev.statuses.map((status) => ({ ...status })),
    rules: [],
  } as IssueBoardRecord;
}

function agent(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG,
    name: 'Coder',
    role: 'dev',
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

describe('ReconcileIssueUseCase human assignment', () => {
  test('never replaces a human assignee with a rule agent', async () => {
    const issues = new MemoryIssues();
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    issues.rows.set(
      'issue-1',
      issueRecord({
        statusKey: 'todo',
        assigneeAgentId: null,
        assigneeActorId: 'actor-user-1',
        assignee: {
          id: 'actor-user-1',
          kind: 'user',
          displayName: 'Ada',
          handle: null,
          avatar: null,
          color: null,
          status: 'active',
        },
      }),
    );
    const useCase = new ReconcileIssueUseCase(
      issues,
      new MemoryBoards(board()),
      new MemoryAgents(agent()),
      new MemoryLabels(),
      {
        listAll: async () => [],
      } as never,
      new StubProfiles(),
      executions,
      fire,
      new RecordingEvents(),
      createWorktrees(null),
      new StubMachineConfig(),
      createDriver(null),
      {} as never,
      new MemorySources(null),
      createMaterializations(),
      stubAssignments(issues),
      stubRuleDirectory(),
      stubCreateIssueWorktree(),
      new ImmediateTransactions(),
      new SilentLogger(),
      new MemoryIssueExecutionJournal([]),
    );
    await useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    const current = await issues.findById(ORG, 'issue-1');
    expect(current?.assigneeActorId).toBe('actor-user-1');
    expect(current?.assigneeAgentId).toBeNull();
    expect(fire.requests).toHaveLength(0);
    expect(executions.single()).toBeNull();
  });
});
