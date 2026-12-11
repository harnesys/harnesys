import type { RepositoryWorktree } from '@harnesys/contracts';
import { SignalWakePort } from 'harnesys';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { ReserveIssueExecutionInput } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  IssueFirePort,
  type IssueFireRequest,
  type IssueFireResult,
} from '../../domain/issue/issue-fire.port.ts';
import { type HostConfig, MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree as WorktreeRecord } from '../../domain/source/repository-worktree.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type {
  CreateIssueWorktreeRequest,
  StartIssueWorktreeResult,
} from './create-issue-worktree.use-case.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';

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

  findLatestByIssue(): never {
    throw new Error('not used');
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

export class StubEvents extends IssueEventsPort {
  readonly emitted: string[] = [];

  subscribe(): () => void {
    throw new Error('not used');
  }

  emit(orgId: string): void {
    this.emitted.push(orgId);
  }
}

export class StubWake extends SignalWakePort {
  readonly calls: Array<{ orgId: string; wakeKey: string; agentId?: string }> = [];

  wake(orgId: string, wakeKey: string, agentId?: string): Promise<number> {
    this.calls.push({ orgId, wakeKey, ...(agentId !== undefined ? { agentId } : {}) });
    return Promise.resolve(0);
  }
}

export class StubMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: 'host-1', name: 'local', listen: '127.0.0.1:0', token: 't' };
  }

  set(): void {}
}

export class StubCreateIssueWorktree extends CreateIssueWorktreeUseCase {
  readonly calls: Array<{ orgId: string; issueId: string }> = [];
  result: { id: string } | null = { id: 'wt-new' };

  constructor() {
    super(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
  }

  override async execute(request: CreateIssueWorktreeRequest): Promise<RepositoryWorktree> {
    this.calls.push({ orgId: request.orgId, issueId: request.issueId });
    if (!this.result) {
      throw new Error('no ready host');
    }
    return { id: this.result.id } as RepositoryWorktree;
  }

  override async start(request: CreateIssueWorktreeRequest): Promise<StartIssueWorktreeResult> {
    this.calls.push({ orgId: request.orgId, issueId: request.issueId });
    if (!this.result) {
      throw new Error('no ready host');
    }
    const row: WorktreeRecord = {
      id: this.result.id,
      orgId: request.orgId,
      sourceId: 'src-1',
      hostId: 'host-1',
      branch: 'main',
      path: '/org/wt/main',
      pathKey: '/org/wt/main',
      isPrimary: false,
      layoutVersion: 2,
      baseCommit: null,
      state: 'creating',
      activeRunId: null,
      operationId: 'op-new',
      issueId: request.issueId,
      lastErrorCode: null,
      createdAt: '1970-01-01T00:00:00.000Z',
      updatedAt: '1970-01-01T00:00:00.000Z',
    };
    return { reserved: row, settled: Promise.resolve(row) };
  }
}

export function createDriver(): SourceDriverPort {
  const driver: Pick<SourceDriverPort, 'kind' | 'observeWorktree'> = {
    kind: 'git',
    observeWorktree: () =>
      Promise.resolve({ dirty: false, unpushed: false, branch: 'issue/1', head: null }),
  };
  return driver as SourceDriverPort;
}

export function createWorktrees(): RepositoryWorktreePort {
  const port: Pick<
    RepositoryWorktreePort,
    'listForIssue' | 'findPrimary' | 'findActiveByBranch' | 'listForHost'
  > = {
    listForIssue: async () => [],
    findPrimary: async () => null,
    findActiveByBranch: async () => null,
    listForHost: async () => [],
  };
  return port as RepositoryWorktreePort;
}

export function createMaterializations(): SourceMaterializationPort {
  const port: Pick<
    SourceMaterializationPort,
    'find' | 'findProjection' | 'listForSource' | 'listProjectionsForSource'
  > = {
    find: async () => null,
    findProjection: async () => null,
    listForSource: async () => [],
    listProjectionsForSource: async () => [],
  };
  return port as SourceMaterializationPort;
}
