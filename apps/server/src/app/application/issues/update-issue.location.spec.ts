import { describe, expect, test } from 'bun:test';
import type { UpdateIssueBody } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueHasActiveRunException } from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { IssueWorkspaceService } from '../threads/issue-workspace.service.ts';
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

function issueRecord(): IssueRecord {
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
    sourceId: 'src-1',
    workspaceSubpath: null,
    branch: 'main',
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function sourceRecord(): SourceRecord {
  return {
    id: 'src-1',
    orgId: ORG_ID,
    name: 'workspace',
    description: null,
    distribution: { kind: 'host-bound', hostId: 'host-1' },
    uiVisibility: 'org',
    isDefault: true,
    vcs: null,
    availability: { hostIds: ['host-1'] },
    lspJson: null,
    fingerprintJson: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function activeExecution(agentId: string): IssueExecution {
  return {
    id: 'exec-1',
    orgId: ORG_ID,
    issueId: 'issue-1',
    runId: 'run-1',
    agentId,
    worktreeId: null,
    correlationId: `issue:issue-1:backlog:${agentId}`,
    leaseEpoch: 1,
    state: 'active',
    requestedStatus: 'backlog',
    ruleId: null,
    profileId: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

class StubRunControl extends IssueRunControlPort {
  async stopActiveRun(): Promise<boolean> {
    return true;
  }
}

async function buildHarness(activeAgentId: string) {
  const issues = new MemoryIssues();
  await issues.insert(issueRecord());
  const executions = new MemoryIssueExecutions();
  executions.rows.set('exec-1', activeExecution(activeAgentId));
  const sources = new MemorySources(sourceRecord());
  const issueWorkspace = new IssueWorkspaceService(
    issues,
    executions,
    sources,
    createWorktrees(),
    new StubMachineConfig(),
  );
  const workspace = new ThreadWorkspaceService(
    null as never,
    issueWorkspace,
    null as never,
    null as never,
    null as never,
    new StubMachineConfig(),
  );
  const useCase = new UpdateIssueUseCase(
    issues,
    new MemoryBoards(boardRecord()),
    new MemoryAgents(agentRecord()),
    new MemoryLabels(),
    executions,
    new StubIssueFire(),
    new StubEvents(),
    sources,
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
    new MemoryIssueExecutionJournal([]),
    new StubCreateIssueWorktree(),
    workspace,
    new StubOrgSettings(),
    new SilentLogger(),
  );
  return { useCase, issues };
}

function updateBody(partial: Partial<UpdateIssueBody>): UpdateIssueBody {
  return { ...partial };
}

describe('UpdateIssueUseCase location with an active run', () => {
  test("the card's own active run can update its location", async () => {
    const { useCase, issues } = await buildHarness('agent-1');

    const issue = await useCase.execute({
      orgId: ORG_ID,
      issueId: 'issue-1',
      actorAgentId: 'agent-1',
      body: updateBody({ branch: 'feature/own' }),
    });

    expect(issue.branch).toBe('feature/own');
    expect(issues.rows.get('issue-1')?.branch).toBe('feature/own');
  });

  test("another agent's active run rejects the location update", async () => {
    const { useCase, issues } = await buildHarness('agent-1');

    await expect(
      useCase.execute({
        orgId: ORG_ID,
        issueId: 'issue-1',
        actorAgentId: 'agent-2',
        body: updateBody({ branch: 'feature/other' }),
      }),
    ).rejects.toBeInstanceOf(IssueHasActiveRunException);
    expect(issues.rows.get('issue-1')?.branch).toBe('main');
  });

  test('a non-agent update conflicts while another run is active', async () => {
    const { useCase, issues } = await buildHarness('agent-1');

    await expect(
      useCase.execute({
        orgId: ORG_ID,
        issueId: 'issue-1',
        body: updateBody({ branch: 'feature/web' }),
      }),
    ).rejects.toBeInstanceOf(IssueHasActiveRunException);
    expect(issues.rows.get('issue-1')?.branch).toBe('main');
  });
});
