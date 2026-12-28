import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { AssignIssueUseCase } from './assign-issue.use-case.ts';
import { stubActingActors, stubAssignments, stubPublics } from './assignment.test-fakes.ts';
import {
  MemoryAgents,
  MemoryBoards,
  MemoryIssues,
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
import { IssueAssignmentDispatchService } from './dispatch-assigned-agent.ts';
import {
  issueRecord,
  NOW,
  RecordingEvents,
  SilentLogger,
} from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';

const ORG = 'org-1';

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
    maxRunsPerStatus: 2,
    statuses: [{ key: 'todo', label: 'Todo', category: 'started', order: 0, isEntry: true }],
    rules: [],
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

describe('AssignIssueUseCase permissions', () => {
  test('a viewer cannot assign', async () => {
    let assigned = false;
    const useCase = new AssignIssueUseCase(
      {
        assign: async () => {
          assigned = true;
          throw new Error('must not be called');
        },
      } as never,
      {} as never,
      stubPublics(),
      stubActingActors(),
      {} as never,
    );
    await expect(
      useCase.execute({
        orgId: 'org-1',
        issueId: 'issue-1',
        principal: {
          kind: 'user',
          userId: 'user-1',
          orgId: 'org-1',
          capabilities: ['desk.read'],
          isHostAdmin: false,
        },
        body: { target: { kind: 'actor', actorId: 'actor-user-1' } },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(assigned).toBe(false);
  });

  test('a manual assign is explicit: the run cap is lifted once', async () => {
    const issues = new MemoryIssues();
    issues.rows.set(
      'issue-1',
      issueRecord({
        statusKey: 'todo',
        sourceId: null,
        branch: null,
        blockedReason: 'run cap reached: 2 runs in todo',
      }),
    );
    const fire = new StubIssueFire();
    const journal = new MemoryIssueExecutionJournal([
      executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
    ]);
    const dispatch = new IssueAssignmentDispatchService(
      issues,
      new MemoryBoards(board()),
      new MemoryAgents({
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
      }),
      new StubProfiles(),
      new MemoryIssueExecutions(),
      fire,
      new RecordingEvents(),
      new MemorySources(null),
      createMaterializations(),
      createWorktrees(),
      new StubMachineConfig(),
      createDriver(),
      new StubCreateIssueWorktree(),
      new SilentLogger(),
      journal,
    );
    const useCase = new AssignIssueUseCase(
      stubAssignments(issues),
      dispatch,
      stubPublics(),
      stubActingActors(),
      issues,
    );
    await useCase.execute({
      orgId: ORG,
      issueId: 'issue-1',
      body: { target: { kind: 'actor', actorId: 'actor-agent-1' } },
    });
    expect(fire.requests).toHaveLength(1);
    expect(fire.requests[0]?.agentId).toBe('agent-1');
    expect(issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });
});
