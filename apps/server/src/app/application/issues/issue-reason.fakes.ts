import type { RuleAction, RuleGuard, RuleTrigger } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type {
  BoardRuleRecord,
  BoardStatusRecord,
  IssueBoardRecord,
} from '../../domain/issue/board.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';

export const NOW = '2026-01-01T00:00:00.000Z';
export const ANCHOR = '2025-12-31T00:00:00.000Z';
export const AGENT_ACTOR_ID = 'actor-agent-1';
export const USER_ACTOR_ID = 'actor-user-1';
export const STATUS_IN_PROGRESS = 'in-progress';

const actorSeed: ActorRecord = {
  id: AGENT_ACTOR_ID,
  orgId: 'org-1',
  kind: 'agent',
  refId: 'agent-1',
  displayName: 'Agent 1',
  handle: null,
  avatar: null,
  color: null,
  status: 'active',
  listed: true,
  createdAt: NOW,
  updatedAt: NOW,
};

function actorRecord(kind: 'agent' | 'user', id: string, refId: string): ActorRecord {
  return { ...actorSeed, id, kind, refId, displayName: id };
}

const DEFAULT_STATUSES: BoardStatusRecord[] = [
  { key: 'triage', label: 'Triage', category: 'backlog', order: 0, isEntry: true },
  { key: STATUS_IN_PROGRESS, label: 'In progress', category: 'started', order: 1, isEntry: false },
  { key: 'shipped', label: 'Shipped', category: 'finished', order: 2, isEntry: false },
];

export function record(parts: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id: 'issue-1',
    orgId: 'org-1',
    boardId: 'board-1',
    title: 'Issue',
    description: '',
    statusKey: STATUS_IN_PROGRESS,
    priority: 2,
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
    statusEnteredAt: ANCHOR,
    clientKey: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

export function board(parts: Partial<IssueBoardRecord> = {}): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: 'org-1',
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'board',
    status: 'active',
    departmentId: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: DEFAULT_STATUSES.map((status) => ({ ...status })),
    rules: [],
    maxRunsPerStatus: 10,
    ...parts,
  };
}

export function boardStatusWithMaxRuns(max: number): BoardStatusRecord[] {
  return DEFAULT_STATUSES.map((status) =>
    status.key === STATUS_IN_PROGRESS ? { ...status, maxRunsPerStatus: max } : status,
  );
}

export function rule(parts: {
  trigger: RuleTrigger;
  actions?: RuleAction[];
  guards?: RuleGuard[];
  enabled?: boolean;
}): BoardRuleRecord {
  return {
    id: `rule-${parts.trigger.type}-${parts.trigger.type === 'status_entered' ? parts.trigger.statusKey : 'x'}`,
    trigger: parts.trigger,
    conditions: [],
    guards: parts.guards ?? [],
    actions: parts.actions ?? [],
    position: 0,
    enabled: parts.enabled ?? true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

export function execution(parts: Partial<IssueExecution> = {}): IssueExecution {
  return {
    id: 'exec-1',
    orgId: 'org-1',
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId: 'corr-1',
    leaseEpoch: 1,
    state: 'released',
    requestedStatus: STATUS_IN_PROGRESS,
    ruleId: null,
    profileId: null,
    outcome: 'completed',
    stopReason: null,
    settledAt: ANCHOR,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

export function dependency(parts: Partial<IssueDependencyRecord> = {}): IssueDependencyRecord {
  return {
    orgId: 'org-1',
    issueId: 'issue-1',
    dependsOnIssueId: 'issue-2',
    type: 'blocks',
    createdAt: NOW,
    ...parts,
  };
}

export class MemoryJournal extends IssueExecutionJournalPort {
  constructor(
    private readonly rows: IssueExecution[],
    private readonly statusAttempts: number,
  ) {
    super();
  }

  async settleByRunId(): Promise<IssueExecution | null> {
    return null;
  }

  async listByIssue(): Promise<IssueExecution[]> {
    return [...this.rows];
  }

  async listByIssues(_orgId: string, issueIds: readonly string[]): Promise<IssueExecution[]> {
    return this.rows.filter((row) => issueIds.includes(row.issueId));
  }

  async findLatestSettled(): Promise<IssueExecution | null> {
    const settled = this.rows.filter((row) => row.outcome != null && row.settledAt != null);
    return settled[settled.length - 1] ?? null;
  }

  async getAttemptsSnapshot() {
    return { status: this.statusAttempts, assignee: 0, byRule: {} };
  }

  async listBoardStatusAttempts() {
    return [];
  }
}

class MemoryLabels extends IssueLabelRepositoryPort {
  constructor(private readonly known: Set<string>) {
    super();
  }

  async listByOrg(): Promise<never[]> {
    return [];
  }

  async findById(orgId: string, id: string) {
    return this.known.has(id)
      ? { id, orgId, title: id, color: '#000000', createdAt: NOW, updatedAt: NOW }
      : undefined;
  }

  async insert(): Promise<never> {
    throw new Error('not used');
  }

  async update(): Promise<never> {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}
}

const agentSeed: AgentRecord = {
  id: 'agent-1',
  orgId: 'org-1',
  name: 'Agent 1',
  role: 'worker',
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
  defaultRunDirectory: null,
  config: {},
  hooks: [],
  createdAt: NOW,
  updatedAt: NOW,
};

function createSnapshot(): RuleDirectorySnapshot {
  return {
    actors: [{ ...actorSeed }, actorRecord('user', USER_ACTOR_ID, 'user-1')],
    departments: [],
    memberships: [],
    agents: [{ ...agentSeed }],
    orgRoleActorIds: { owner: [], admin: [] },
  };
}

export function directorySnapshot(): RuleDirectorySnapshot {
  return createSnapshot();
}

export function deps(journal: IssueExecutionJournalPort, knownLabels: Set<string> = new Set()) {
  return {
    journal,
    labels: new MemoryLabels(knownLabels),
    directory: { snapshot: async () => createSnapshot() },
  };
}
