import { describe, expect, test } from 'bun:test';
import type { UpdateIssueBody } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import type { IssueLabelRecord } from '../../domain/issue/label.ts';
import { ThreadWorkspaceService } from '../threads/thread-workspace.service.ts';
import {
  stubActingActors,
  stubActorDirectory,
  stubAssignments,
  stubPublics,
} from './assignment.test-fakes.ts';
import {
  MemoryAgents,
  MemoryBoards,
  MemoryIssues,
  MemoryLabels,
  MemorySources,
  StubOrgSettings,
  StubProfiles,
} from './create-issue.use-case.fakes.ts';
import {
  createDriver,
  createMaterializations,
  createWorktrees,
  MemoryIssueExecutions,
  StubCreateIssueWorktree,
  StubEvents,
  StubIssueFire,
  StubMachineConfig,
} from './create-issue.use-case.work-fakes.ts';
import { SilentLogger } from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import { UpdateIssueUseCase } from './update-issue.use-case.ts';

const NOW = new Date(0).toISOString();
const ORG_ID = 'org-1';

function boardRecord(): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG_ID,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [
      { key: 'backlog', label: 'Backlog', category: 'backlog', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    rules: [],
  };
}

function agentRecord(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG_ID,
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
    acl: [],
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
  } as AgentRecord;
}

function labelRecord(partial: Partial<IssueLabelRecord>): IssueLabelRecord {
  return {
    id: 'label-1',
    orgId: ORG_ID,
    title: 'backend',
    color: '#33aa33',
    createdAt: NOW,
    updatedAt: NOW,
    ...partial,
  };
}

function issueRecord(parts: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG_ID,
    boardId: 'board-1',
    title: 'Fix the loop',
    description: '',
    statusKey: 'backlog',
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
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

function updateBody(partial: Partial<UpdateIssueBody>): UpdateIssueBody {
  return { ...partial };
}

function startedBoardRecord(): IssueBoardRecord {
  return {
    ...boardRecord(),
    maxRunsPerStatus: 2,
    statuses: [
      { key: 'backlog', label: 'Backlog', category: 'backlog', order: 0, isEntry: true },
      { key: 'in_progress', label: 'In Progress', category: 'started', order: 1, isEntry: false },
      { key: 'done', label: 'Done', category: 'finished', order: 2, isEntry: false },
    ],
  };
}

function executionRow(parts: Partial<IssueExecution> & { id: string }): IssueExecution {
  return {
    orgId: ORG_ID,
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

async function buildHarness(
  labels: MemoryLabels,
  board: IssueBoardRecord = boardRecord(),
  journal = new MemoryIssueExecutionJournal([]),
  issue: IssueRecord = issueRecord(),
  scripts?: unknown,
): Promise<{
  useCase: UpdateIssueUseCase;
  issues: MemoryIssues;
  fire: StubIssueFire;
}> {
  const issues = new MemoryIssues();
  await issues.insert(issue);
  const fire = new StubIssueFire();
  const useCase = new UpdateIssueUseCase(
    issues,
    new MemoryBoards(board),
    new MemoryAgents(agentRecord()),
    labels,
    new MemoryIssueExecutions(),
    fire,
    new StubEvents(),
    new MemorySources(null),
    createWorktrees(),
    new StubMachineConfig(),
    new StubProfiles(),
    createMaterializations(),
    createDriver(),
    stubAssignments(issues),
    stubActorDirectory(),
    stubActingActors(),
    stubPublics(),
    new StubRunControl(),
    journal,
    new StubCreateIssueWorktree(),
    stubWorkspaceService(),
    new StubOrgSettings(),
    new SilentLogger(),
    undefined,
    scripts as never,
  );
  return { useCase, issues, fire };
}

function stubWorkspaceService(): ThreadWorkspaceService {
  return Object.assign(Object.create(ThreadWorkspaceService.prototype), {
    issueLocationPatch: async () => ({}),
  }) as ThreadWorkspaceService;
}

class StubRunControl extends IssueRunControlPort {
  async stopActiveRun(): Promise<boolean> {
    return true;
  }
}
describe('UpdateIssueUseCase label resolution', () => {
  test('label title resolves to the label id on the stored record', async () => {
    const { useCase, issues } = await buildHarness(new MemoryLabels([labelRecord({})]));

    const issue = await useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: updateBody({ labels: ['backend'] }),
    });

    expect(issue.labels).toEqual(['label-1']);
    expect(issues.rows.get('issue-1')?.labels).toEqual(['label-1']);
  });
  test('label id keeps working', async () => {
    const { useCase } = await buildHarness(new MemoryLabels([labelRecord({})]));

    const issue = await useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: updateBody({ labels: ['label-1'] }),
    });

    expect(issue.labels).toEqual(['label-1']);
  });
  test('unknown label fails with guidance to create it first', async () => {
    const { useCase } = await buildHarness(new MemoryLabels([labelRecord({})]));

    await expect(
      useCase.execute({
        orgId: ORG_ID,
        issueId: 'issue-1',
        body: updateBody({ labels: ['nope'] }),
      }),
    ).rejects.toThrow(
      'unknown label: nope (no label with this id or title; create it first with label action "create")',
    );
  });
});
describe('UpdateIssueUseCase parent hierarchy', () => {
  test('re-parents an issue under its grandparent epic and stores the new parent', async () => {
    const { useCase, issues } = await buildHarness(new MemoryLabels());
    await issues.insert(issueRecord({ id: 'epic-1' }));
    await issues.insert(issueRecord({ id: 'story-1', parentIssueId: 'epic-1' }));
    await issues.update(ORG_ID, 'issue-1', { parentIssueId: 'story-1' });

    const issue = await useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: updateBody({ parentIssueId: 'epic-1' }),
    });

    expect(issue.parentIssueId).toBe('epic-1');
    expect(issues.rows.get('issue-1')?.parentIssueId).toBe('epic-1');
  });
  test('a self or descendant parent is rejected as a cycle', async () => {
    const { useCase, issues } = await buildHarness(new MemoryLabels());
    await issues.insert(issueRecord({ id: 'issue-child', parentIssueId: 'issue-1' }));

    await expect(
      useCase.execute({
        orgId: ORG_ID,
        issueId: 'issue-1',
        body: updateBody({ parentIssueId: 'issue-1' }),
      }),
    ).rejects.toThrow('Issue parent would create a hierarchy cycle');
    await expect(
      useCase.execute({
        orgId: ORG_ID,
        issueId: 'issue-1',
        body: updateBody({ parentIssueId: 'issue-child' }),
      }),
    ).rejects.toThrow('Issue parent would create a hierarchy cycle');
  });
});
describe('UpdateIssueUseCase manual reassign dispatch', () => {
  test('a manual reassign is explicit: the run cap is lifted once and the run starts', async () => {
    const journal = new MemoryIssueExecutionJournal([
      executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
    ]);
    const { useCase, fire } = await buildHarness(
      new MemoryLabels(),
      startedBoardRecord(),
      journal,
      issueRecord({ statusKey: 'in_progress' }),
    );

    const result = await useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: updateBody({ assigneeAgentId: 'agent-1' }),
    });

    expect(fire.requests).toHaveLength(1);
    expect(fire.requests[0]?.agentId).toBe('agent-1');
    expect(fire.requests[0]?.reason).toBe('override');
    expect(result.blockedReason).toBeNull();
    expect(result.assigneeActorId).not.toBeNull();
  });

  test('a manual reassign is blocked by a running gate and records blockedReason', async () => {
    const reason = 'script gate validate is still running in in_progress; wait for it to settle';
    const { useCase, fire, issues } = await buildHarness(
      new MemoryLabels(),
      startedBoardRecord(),
      new MemoryIssueExecutionJournal([]),
      issueRecord({ statusKey: 'in_progress' }),
      { gateBlockReason: async () => reason },
    );

    const result = await useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      body: updateBody({ assigneeAgentId: 'agent-1' }),
    });

    expect(fire.requests).toHaveLength(0);
    expect(result.blockedReason).toBe(reason);
    expect(issues.rows.get('issue-1')?.blockedReason).toBe(reason);
  });
});
