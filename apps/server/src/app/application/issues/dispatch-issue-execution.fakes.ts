import { Logger } from '@harnesys/brix';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { type IssueDomainEvent, IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { ReserveIssueExecutionInput } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  IssueFirePort,
  type IssueFireRequest,
  type IssueFireResult,
} from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { type HostConfig, MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { StubCreateIssueWorktree } from './create-issue.use-case.work-fakes.ts';
import type { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';

export const NOW = new Date(0).toISOString();

export class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

export function stubCreateIssueWorktree(): CreateIssueWorktreeUseCase {
  return new StubCreateIssueWorktree();
}

export class MemoryIssueExecutions extends IssueExecutionPort {
  readonly rows = new Map<string, IssueExecution>();

  single(): IssueExecution | null {
    const row = this.rows.values().next().value;
    return row ? { ...row } : null;
  }

  findById(): never {
    throw new Error('not used');
  }

  async findActiveByIssue(orgId: string, issueId: string): Promise<IssueExecution | null> {
    for (const row of this.rows.values()) {
      if (row.orgId === orgId && row.issueId === issueId && row.state !== 'released') {
        return { ...row };
      }
    }
    return null;
  }

  findByCorrelationId(): never {
    throw new Error('not used');
  }

  findByRunId(): never {
    throw new Error('not used');
  }

  async findLatestByIssue(orgId: string, issueId: string): Promise<IssueExecution | null> {
    let latest: IssueExecution | null = null;
    for (const row of this.rows.values()) {
      if (row.orgId === orgId && row.issueId === issueId) {
        latest = { ...row };
      }
    }
    return latest;
  }

  listActive(): never {
    throw new Error('not used');
  }

  async reserve(input: ReserveIssueExecutionInput): Promise<IssueExecution> {
    const row: IssueExecution = {
      id: input.id,
      orgId: input.orgId,
      issueId: input.issueId,
      runId: null,
      agentId: input.agentId,
      worktreeId: input.worktreeId ?? null,
      correlationId: input.correlationId,
      leaseEpoch: 0,
      state: 'reserved',
      requestedStatus: input.requestedStatus,
      ruleId: input.ruleId ?? null,
      profileId: input.profileId ?? null,
      createdAt: input.createdAt,
      updatedAt: input.updatedAt,
    };
    this.rows.set(row.id, row);
    return { ...row };
  }

  async setWorktree(
    orgId: string,
    id: string,
    worktreeId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      return null;
    }
    row.worktreeId = worktreeId;
    row.updatedAt = updatedAt;
    return { ...row };
  }

  async activate(
    orgId: string,
    id: string,
    runId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      return null;
    }
    row.runId = runId;
    row.state = 'active';
    row.updatedAt = updatedAt;
    return { ...row };
  }

  setState(): never {
    throw new Error('not used');
  }

  async release(orgId: string, id: string, updatedAt: string): Promise<IssueExecution | null> {
    const row = this.rows.get(id);
    if (!row || row.orgId !== orgId) {
      return null;
    }
    row.state = 'released';
    row.updatedAt = updatedAt;
    return { ...row };
  }

  releaseByRunId(): never {
    throw new Error('not used');
  }
}

export class StubIssueFire extends IssueFirePort {
  readonly requests: IssueFireRequest[] = [];
  readonly cancelledRuns: string[] = [];
  result: IssueFireResult = { outcome: 'fired', runId: 'run-1' };

  async fire(request: IssueFireRequest): Promise<IssueFireResult> {
    this.requests.push(request);
    return this.result;
  }

  async cancelRun(_orgId: string, runId: string): Promise<void> {
    this.cancelledRuns.push(runId);
  }
}

export class RecordingEvents extends IssueEventsPort {
  readonly notifications: string[] = [];
  readonly issueChanges: IssueRecord[] = [];

  emit(_orgId: string, event: IssueDomainEvent): void {
    if (event.type === 'issue') {
      this.issueChanges.push(event.issue);
    }
    if (event.type === 'rule-notification') {
      this.notifications.push(event.text);
    }
  }

  subscribe(): () => void {
    return () => undefined;
  }
}

export class StubMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: 'host-1', name: 'local', listen: '127.0.0.1:0', token: 't' };
  }

  set(): void {}
}

export function createDriver(checkoutBranch: string | null): SourceDriverPort {
  const driver: Pick<SourceDriverPort, 'kind' | 'observeWorktree'> = {
    kind: 'git',
    observeWorktree: () =>
      Promise.resolve({ dirty: false, unpushed: false, branch: checkoutBranch, head: null }),
  };
  return driver as SourceDriverPort;
}

export function sourceRecord(id: string): SourceRecord {
  return {
    id,
    orgId: 'org-1',
    name: id,
    description: null,
    distribution: { kind: 'host-bound', hostId: 'host-1' },
    uiVisibility: 'org',
    isDefault: true,
    vcs: null,
    availability: { hostIds: [] },
    lspJson: null,
    fingerprintJson: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function createSources(byId: SourceRecord | null): SourceRegistryPort {
  const port: Pick<SourceRegistryPort, 'findById' | 'findDefaultSource'> = {
    findById: async (_orgId, sourceId) => (byId?.id === sourceId ? byId : null),
    findDefaultSource: async () => null,
  };
  return port as SourceRegistryPort;
}

export function createMaterializations(): SourceMaterializationPort {
  const ready = {
    orgId: 'org-1',
    sourceId: 'src-1',
    hostId: 'host-1',
    origin: 'managed' as const,
    localPath: '/org/wt/checkout',
    pathKey: '/org/wt/checkout',
    layoutVersion: 2 as const,
    operationId: 'op-1',
    state: 'ready' as const,
    revision: 1,
    updatedAt: NOW,
    lastError: null,
    lastConflictPaths: [],
    refreshRequired: false,
  };
  const port: Pick<
    SourceMaterializationPort,
    'find' | 'findProjection' | 'listForSource' | 'listProjectionsForSource'
  > = {
    find: async () => ready,
    findProjection: async () => null,
    listForSource: async () => [ready],
    listProjectionsForSource: async () => [],
  };
  return port as SourceMaterializationPort;
}

export function primaryWorktreeRecord(): RepositoryWorktree {
  return {
    ...worktreeRecord(),
    id: 'wt-primary',
    path: '/org/src',
    pathKey: '/org/src',
    isPrimary: true,
    issueId: null,
  };
}

export function createWorktrees(active: RepositoryWorktree | null): RepositoryWorktreePort {
  const port: Pick<RepositoryWorktreePort, 'findPrimary' | 'findActiveByBranch' | 'listForHost'> = {
    findPrimary: async () => primaryWorktreeRecord(),
    findActiveByBranch: async () => active,
    listForHost: async () => [],
  };
  return port as RepositoryWorktreePort;
}

export function createIssues(rows: IssueRecord[]): IssueRepositoryPort {
  const port: Pick<IssueRepositoryPort, 'listByOrg'> = {
    listByOrg: () => Promise.resolve(rows),
  };
  return port as IssueRepositoryPort;
}

export function issueRecord(parts: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id: 'issue-1',
    orgId: 'org-1',
    boardId: 'board-1',
    title: 'Fix dispatch',
    description: '',
    statusKey: 'todo',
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
    ...parts,
  };
}

export function worktreeRecord(): RepositoryWorktree {
  return {
    id: 'wt-1',
    orgId: 'org-1',
    sourceId: 'src-1',
    hostId: 'host-1',
    branch: 'main',
    path: '/org/wt/checkout',
    pathKey: '/org/wt/checkout',
    isPrimary: false,
    layoutVersion: 2,
    baseCommit: null,
    state: 'ready',
    activeRunId: null,
    operationId: 'op-1',
    issueId: 'issue-1',
    lastErrorCode: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}
