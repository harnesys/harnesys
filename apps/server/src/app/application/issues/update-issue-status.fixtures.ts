import type { UpdateIssueStatusBody } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { StubRunControl } from './assignment.service.fixture.ts';
import { AssignmentService } from './assignment.service.ts';
import {
  stubActingActors,
  stubActorDirectory,
  stubPublics,
  stubRuleNotifier,
} from './assignment.test-fakes.ts';
import {
  type AssignmentNotificationCalls,
  actorKindOf,
  actorRefOf,
  SnapshotTransactions,
} from './assignment-persist.fakes.ts';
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
  StubCreateIssueWorktree,
  StubEvents,
  StubIssueFire,
  StubMachineConfig,
  StubWake,
} from './create-issue.use-case.work-fakes.ts';
import { MemoryIssueExecutions, SilentLogger } from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import type { RuleDirectoryService } from './rule-directory.service.ts';
import {
  IssueAndExecutionTransactions,
  RejectingAssignments,
} from './update-issue-status.transactions.fakes.ts';
import { UpdateIssueStatusUseCase } from './update-issue-status.use-case.ts';

export const NOW = new Date(0).toISOString();
export const ORG_ID = 'org-1';
export const RUN_ID = 'run-1';

function boardRecord(rules: BoardRuleRecord[] = [], maxRunsPerStatus?: number): IssueBoardRecord {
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
    ...(maxRunsPerStatus === undefined ? {} : { maxRunsPerStatus }),
    statuses: [
      { key: 'backlog', label: 'Backlog', category: 'backlog', order: 0, isEntry: true },
      { key: 'todo', label: 'Todo', category: 'started', order: 1, isEntry: false },
      { key: 'in_progress', label: 'In Progress', category: 'started', order: 2, isEntry: false },
      { key: 'done', label: 'Done', category: 'finished', order: 3, isEntry: false },
    ],
    rules,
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

function issueRecord(id: string, title: string, statusKey: string): IssueRecord {
  return {
    id,
    orgId: ORG_ID,
    boardId: 'board-1',
    title,
    description: '',
    statusKey,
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
  };
}

class MemoryDependencyRows extends IssueDependencyRepositoryPort {
  constructor(private readonly rows: IssueDependencyRecord[]) {
    super();
  }

  async listByIssue(): Promise<[]> {
    return [];
  }

  async listDependents(): Promise<[]> {
    return [];
  }

  async listAll(): Promise<IssueDependencyRecord[]> {
    return this.rows;
  }

  insert(): never {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}
}

export interface UpdateIssueStatusHarness {
  useCase: UpdateIssueStatusUseCase;
  fire: StubIssueFire;
  issues: MemoryIssues;
  executions: MemoryIssueExecutions;
  assignments: RejectingAssignments;
  notifications: AssignmentNotificationCalls;
  transactions: SnapshotTransactions;
}

export async function buildHarness(parts: {
  issues: IssueRecord[];
  dependencies: IssueDependencyRecord[];
  rules?: BoardRuleRecord[];
  journal?: MemoryIssueExecutionJournal;
  maxRunsPerStatus?: number;
  scripts?: unknown;
  workflows?: unknown;
  events?: unknown;
}): Promise<UpdateIssueStatusHarness> {
  const issues = new MemoryIssues();
  for (const record of parts.issues) {
    await issues.insert(record);
    issues.rows.set(record.id, { ...record, statusEnteredAt: record.statusEnteredAt ?? NOW });
  }
  const fire = new StubIssueFire();
  const executions = new MemoryIssueExecutions();
  const journal = parts.journal ?? new MemoryIssueExecutionJournal([]);
  const transactions = new IssueAndExecutionTransactions(issues, executions);
  const contentProxy: FleetContentProxyPort = {
    requestProxy: () => Promise.reject(new Error('not used')),
  };
  const assignments = new RejectingAssignments(issues);
  const notifications: AssignmentNotificationCalls = {
    humanAssigned: [],
    failing: false,
  };
  const actorDirectory = stubActorDirectory();
  const assignmentService = new AssignmentService(
    issues,
    assignments,
    executions,
    new StubRunControl(),
    actorDirectory,
    {
      findById: async (_orgId: string, id: string) =>
        id === 'agent-1' || id === 'agent-2'
          ? ({ id, orgId: ORG_ID, status: 'active' } as never)
          : undefined,
      list: async () => [],
    } as never,
    { findById: async () => undefined, list: async () => [] } as never,
    { listByActor: async () => [], listByDepartment: async () => [] } as never,
    new StubEvents(),
    {
      humanAssigned: async (...args: unknown[]) => {
        if (notifications.failing) {
          throw new Error('notification transport down');
        }
        notifications.humanAssigned.push(args);
      },
      departed: async () => {},
    } as never,
    transactions,
  );
  const useCase = new UpdateIssueStatusUseCase(
    issues,
    new MemoryBoards(boardRecord(parts.rules ?? [], parts.maxRunsPerStatus)),
    new MemoryAgents(agentRecord()),
    new StubProfiles(),
    new MemoryDependencyRows(parts.dependencies),
    new MemoryLabels(),
    executions,
    fire,
    (parts.events ?? new StubEvents()) as never,
    new StubWake(),
    createWorktrees(),
    new StubMachineConfig(),
    createDriver(),
    contentProxy,
    new StubCreateIssueWorktree(),
    new MemorySources(null),
    createMaterializations(),
    assignmentService,
    transactions,
    actorDirectory,
    stubActingActors(),
    stubPublics(),
    ruleDirectory(),
    stubRuleNotifier(),
    new StubRunControl(),
    journal,
    new SilentLogger(),
    parts.scripts as never,
    parts.workflows as never,
  );
  return { useCase, fire, issues, executions, assignments, notifications, transactions };
}

export function blockerDependency(): IssueDependencyRecord {
  return {
    orgId: ORG_ID,
    issueId: 'issue-1',
    dependsOnIssueId: 'issue-2',
    type: 'blocks',
    createdAt: NOW,
  };
}

export function openIssues(): IssueRecord[] {
  return [
    issueRecord('issue-1', 'Fix the loop', 'backlog'),
    issueRecord('issue-2', 'Wait for API', 'backlog'),
  ];
}

export function assignedIssue(statusKey: string, agentId: string): IssueRecord {
  const actorId = `actor-${agentId}`;
  return {
    ...issueRecord('issue-1', 'Fix the loop', statusKey),
    assigneeAgentId: agentId,
    assigneeActorId: actorId,
    assignee: actorRefOf(actorId),
    assignedAt: NOW,
  };
}

export async function seedActiveRun(
  h: UpdateIssueStatusHarness,
  parts: { agentId: string; statusKey: string; runId?: string },
): Promise<void> {
  const reserved = await h.executions.reserve({
    id: 'exec-active',
    orgId: ORG_ID,
    issueId: 'issue-1',
    agentId: parts.agentId,
    correlationId: `issue:issue-1:${parts.statusKey}:${parts.agentId}`,
    requestedStatus: parts.statusKey,
    createdAt: NOW,
    updatedAt: NOW,
  });
  await h.executions.activate(ORG_ID, reserved.id, parts.runId ?? RUN_ID, NOW);
}

export function moveBody(partial: Partial<UpdateIssueStatusBody>): UpdateIssueStatusBody {
  return { statusKey: 'in_progress', ...partial };
}

function actorRecord(actorId: string): Record<string, unknown> {
  const kind = actorKindOf(actorId);
  return {
    id: actorId,
    orgId: ORG_ID,
    kind,
    refId: kind === 'agent' ? actorId.slice('actor-'.length) : actorId.slice('actor-user-'.length),
    displayName: actorId,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
  };
}

function ruleDirectory(): RuleDirectoryService {
  return {
    snapshot: async () => ({
      actors: [
        actorRecord('actor-agent-1'),
        actorRecord('actor-agent-2'),
        actorRecord('actor-user-1'),
      ],
      agents: [
        { id: 'agent-1', status: 'active' },
        { id: 'agent-2', status: 'active' },
      ],
      departments: [],
      memberships: [],
      orgRoleActorIds: { owner: ['actor-user-1'], admin: [] },
    }),
  } as never;
}
