import { Logger } from '@harnesys/brix';
import type { CreateIssueBody } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueLabelRecord } from '../../domain/issue/label.ts';
import { type SourceRecord } from '../../domain/source/source-registry.port.ts';
import { ImmediateTransactions } from './assignment.service.fixture.ts';
import {
  stubActingActors,
  stubActorDirectory,
  stubAssignments,
  stubPublics,
  stubRuleDirectory,
  stubRuleNotifier,
} from './assignment.test-fakes.ts';
import {
  MemoryAgents,
  MemoryBoards,
  MemoryDependencies,
  MemoryIssues,
  MemoryLabels,
  MemorySources,
  StubOrgSettings,
  StubProfiles,
} from './create-issue.use-case.fakes.ts';
import { CreateIssueUseCase } from './create-issue.use-case.ts';
import {
  createDriver,
  createMaterializations,
  createWorktrees,
  MemoryIssueExecutions,
  StubCreateIssueWorktree,
  StubEvents,
  StubIssueFire,
  StubMachineConfig,
  StubWake,
} from './create-issue.use-case.work-fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';

export const NOW = new Date(0).toISOString();
export const ORG_ID = 'org-1';
export const SOURCE_ID = 'src-1';

export function boardRecord(): IssueBoardRecord {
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
      { key: 'todo', label: 'Todo', category: 'started', order: 1, isEntry: false },
      { key: 'in_progress', label: 'In Progress', category: 'started', order: 2, isEntry: false },
      { key: 'done', label: 'Done', category: 'finished', order: 3, isEntry: false },
    ],
    rules: [],
  };
}

export function agentRecord(): AgentRecord {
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

export function sourceRecord(): SourceRecord {
  return {
    id: SOURCE_ID,
    orgId: ORG_ID,
    name: 'Workspace',
    description: null,
    distribution: { kind: 'host-bound', hostId: 'host-1' },
    uiVisibility: 'host',
    isDefault: true,
    vcs: null,
    availability: { hostIds: [] },
    lspJson: null,
    fingerprintJson: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function labelRecord(partial: Partial<IssueLabelRecord>): IssueLabelRecord {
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

export class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

export function buildUseCase(parts: {
  fire: StubIssueFire;
  executions: MemoryIssueExecutions;
  source: SourceRecord | null;
  labels?: MemoryLabels;
  issues?: MemoryIssues;
  events?: StubEvents;
  boards?: MemoryBoards;
  journal?: MemoryIssueExecutionJournal;
}): CreateIssueUseCase {
  const issues = parts.issues ?? new MemoryIssues();
  return new CreateIssueUseCase(
    issues,
    parts.boards ?? new MemoryBoards(boardRecord()),
    new MemoryDependencies(),
    new MemoryAgents(agentRecord()),
    parts.labels ?? new MemoryLabels(),
    parts.executions,
    parts.journal ?? new MemoryIssueExecutionJournal([]),
    parts.fire,
    parts.events ?? new StubEvents(),
    new StubWake(),
    new MemorySources(parts.source),
    new StubProfiles(),
    createWorktrees(),
    new StubMachineConfig(),
    createDriver(),
    createMaterializations(),
    stubAssignments(issues),
    stubActorDirectory(),
    stubActingActors(),
    stubPublics(),
    stubRuleDirectory(),
    stubRuleNotifier(),
    new StubCreateIssueWorktree(),
    new StubOrgSettings(),
    new ImmediateTransactions(),
    new SilentLogger(),
  );
}

export function createBody(partial: Partial<CreateIssueBody>): CreateIssueBody {
  return {
    boardId: 'board-1',
    title: 'Fix the loop',
    statusKey: 'in_progress',
    assigneeAgentId: 'agent-1',
    sourceId: SOURCE_ID,
    ...partial,
  };
}
