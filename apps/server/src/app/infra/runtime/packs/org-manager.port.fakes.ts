import type { OrgSettings, OrgSettingsPatch } from '@harnesys/contracts';
import { OrgSettingsSchema } from '@harnesys/contracts';
import type { ApprovalListFilter, ApprovalRecord } from '../../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../../domain/approval/approval-store.port.ts';
import type { IssueBoardRecord } from '../../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../../domain/issue/board-repository.port.ts';
import {
  type IssueBoardWindowQuery,
  type IssueInsert,
  type IssueRecord,
  issueBoardWindowPage,
} from '../../../domain/issue/issue.ts';
import { IssueRepositoryPort } from '../../../domain/issue/issue-repository.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import type {
  NewUsageRecord,
  UsageIssuesReport,
  UsageReport,
  UsageRepriceRequest,
  UsageRepriceResult,
  UsageRunCost,
  UsageRunsReport,
  UsageRunsTotals,
  UsageSummary,
  UsageTotals,
} from '../../../domain/usage/usage-port.ts';
import { UsagePort } from '../../../domain/usage/usage-port.ts';
import { OrgManagerPort } from './org-manager.port.ts';
import { FakeTail } from './org-manager.tail.fake.ts';
import {
  MemoryActorStore,
  MemoryAgents,
  MemoryThreadMembers,
  MemoryThreads,
  notImplemented,
} from './wire-org-packs.fakes.ts';

export class FakeUsage extends UsagePort {
  spendByAgent = new Map<string, number>();
  reportResult: UsageReport = emptyReport();
  dayRanges: Array<{ agentId: string; fromIso: string; toIso: string }> = [];

  async report(_orgId: string, _request: { groupBy?: string }): Promise<UsageReport> {
    return this.reportResult;
  }
  async summary(): Promise<UsageSummary> {
    return { inputTokens: 0, outputTokens: 0, costUsd: 0, byModel: [] };
  }
  async record(_orgId: string, _record: NewUsageRecord): Promise<void> {}
  async sumRunTokens(_orgId: string, _runId: string): Promise<number> {
    return 0;
  }
  async sumCostUsdByRunIds(_orgId: string, _runIds: string[]): Promise<number> {
    return 0;
  }
  async runCostsByRunIds(_orgId: string, _runIds: string[]): Promise<UsageRunCost[]> {
    return [];
  }
  async sumAgentDayCostUsd(
    _orgId: string,
    agentId: string,
    fromIso: string,
    toIso: string,
  ): Promise<number> {
    this.dayRanges.push({ agentId, fromIso, toIso });
    return this.spendByAgent.get(agentId) ?? 0;
  }
  async runsReport(): Promise<UsageRunsReport> {
    return { rows: [], totals: emptyRunsTotals(), rowsTotal: 0 };
  }
  async issuesReport(): Promise<UsageIssuesReport> {
    return { rows: [], totals: emptyRunsTotals(), rowsTotal: 0 };
  }
  async reprice(_orgId: string, _request: UsageRepriceRequest): Promise<UsageRepriceResult> {
    return {
      dryRun: true,
      scanned: 0,
      updated: 0,
      skipped: 0,
      totalCostUsd: 0,
      byModel: [],
    };
  }
  async getPriceOverride(): Promise<null> {
    return null;
  }
  async listPriceOverrides(): Promise<[]> {
    return [];
  }
  async setPriceOverride(): Promise<void> {}
  async deletePriceOverride(): Promise<boolean> {
    return false;
  }
  async markBudgetMark(): Promise<boolean> {
    return false;
  }
}

export function emptyReport(): UsageReport {
  return {
    rows: [],
    totals: emptyTotals(),
    byMember: [],
    byModel: [],
    pricing: { providerCalls: 0, manualCalls: 0, catalogCalls: 0, noneCalls: 0 },
    range: {
      from: new Date(0).toISOString(),
      to: new Date(0).toISOString(),
      timezone: 'UTC',
      groupBy: 'day',
    },
  };
}

function emptyTotals(): UsageTotals {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    uncachedInputTokens: 0,
    cachedInputTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    calls: 0,
    runs: 0,
    unpricedCalls: 0,
    zeroPricedCalls: 0,
  };
}

function emptyRunsTotals(): UsageRunsTotals {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    uncachedInputTokens: 0,
    cachedInputTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    calls: 0,
    runs: 0,
  };
}

export class FakeApprovals extends ApprovalStorePort {
  pendingCount = 0;

  async list(_orgId: string, filter?: ApprovalListFilter): Promise<ApprovalRecord[]> {
    if (filter?.status === 'pending') {
      return Array.from({ length: this.pendingCount }, () => ({}) as ApprovalRecord);
    }
    return [];
  }
  async request(): Promise<{ id: string; created: boolean }> {
    return { id: 'a', created: true };
  }
  async decide(): Promise<{
    winner: boolean;
    status: 'denied' | 'pending' | 'approved' | 'cancelled' | 'superseded';
  }> {
    throw new Error('not implemented');
  }
  async get(): Promise<null> {
    return null;
  }
  async getByRunInterrupt(): Promise<null> {
    return null;
  }
  async markRunCancelled(): Promise<[]> {
    return [];
  }

  async listResumable(): Promise<[]> {
    return [];
  }

  async markResumeApplied(): Promise<null> {
    return null;
  }

  async markResumeCancelled(): Promise<null> {
    return null;
  }
  setArchived = async (): Promise<null> => null;
}

export class FakeIssues extends IssueRepositoryPort {
  rows: IssueRecord[] = [];

  async listByOrg(_orgId: string): Promise<IssueRecord[]> {
    return this.rows;
  }
  async listByBoardWindow(orgId: string, input: IssueBoardWindowQuery) {
    return issueBoardWindowPage(this.rows, orgId, input);
  }
  async findById(): Promise<undefined> {
    return undefined;
  }
  async listChildren(): Promise<IssueRecord[]> {
    return [];
  }
  async findByBoardAndClientKey(
    _orgId: string,
    boardId: string,
    clientKey: string,
  ): Promise<IssueRecord | undefined> {
    return this.rows.find((row) => row.boardId === boardId && row.clientKey === clientKey);
  }
  async insert(rec: IssueInsert): Promise<IssueRecord> {
    const row: IssueRecord = {
      ...rec,
      assigneeAgentId: null,
      assigneeActorId: null,
      assignee: null,
      assignedByActorId: null,
      assignedBy: null,
      assignedAt: null,
      createdBy: null,
      blockedReason: rec.blockedReason ?? null,
      retryAt: rec.retryAt ?? null,
      statusEnteredAt: rec.createdAt,
      clientKey: rec.clientKey ?? null,
    };
    this.rows.push(row);
    return row;
  }
  update(_orgId: string, _id: string, patch: Partial<IssueRecord>): never {
    throw new Error(`not implemented: ${JSON.stringify(patch)}`);
  }
  async delete(): Promise<void> {}
  async clearLabelFromAll(): Promise<void> {}
}

export class FakeBoards extends IssueBoardRepositoryPort {
  rows: IssueBoardRecord[] = [];

  async listByOrg(_orgId: string): Promise<IssueBoardRecord[]> {
    return this.rows;
  }
  async findById(): Promise<IssueBoardRecord | undefined> {
    return undefined;
  }
  async insert(rec: IssueBoardRecord): Promise<IssueBoardRecord> {
    this.rows.push(rec);
    return rec;
  }
  update(): never {
    throw new Error('not implemented');
  }
  async delete(): Promise<void> {}
  addStatus(): never {
    throw new Error('not implemented');
  }
  updateStatus(): never {
    throw new Error('not implemented');
  }
  async removeStatus(): Promise<void> {}
  async reorderStatuses(): Promise<void> {}
  saveRule = notImplemented;
  removeRule = notImplemented;
  reorderRules = notImplemented;
}

export { FakeTail };

export class FakeOrgSettings extends OrgSettingsPort {
  timezone = 'UTC';

  get(): OrgSettings {
    return OrgSettingsSchema.parse({ timezone: this.timezone });
  }

  load(): Promise<OrgSettings> {
    return Promise.resolve(this.get());
  }

  set(_orgId: string, patch: OrgSettingsPatch): Promise<OrgSettings> {
    return Promise.resolve(OrgSettingsSchema.parse(patch));
  }

  evict(): void {}
}

export function managerPort(parts?: {
  agents?: MemoryAgents;
  threads?: MemoryThreads;
  threadMembers?: MemoryThreadMembers;
  actors?: MemoryActorStore;
  usage?: FakeUsage;
  approvals?: FakeApprovals;
  issues?: FakeIssues;
  boards?: FakeBoards;
  tail?: FakeTail;
  orgSettings?: FakeOrgSettings;
}): {
  port: OrgManagerPort;
  agents: MemoryAgents;
  threads: MemoryThreads;
  threadMembers: MemoryThreadMembers;
  actors: MemoryActorStore;
  usage: FakeUsage;
  approvals: FakeApprovals;
  issues: FakeIssues;
  boards: FakeBoards;
  tail: FakeTail;
  orgSettings: FakeOrgSettings;
} {
  const agents = parts?.agents ?? new MemoryAgents();
  const threads = parts?.threads ?? new MemoryThreads();
  const threadMembers = parts?.threadMembers ?? new MemoryThreadMembers();
  const actors = parts?.actors ?? new MemoryActorStore();
  const usage = parts?.usage ?? new FakeUsage();
  const approvals = parts?.approvals ?? new FakeApprovals();
  const issues = parts?.issues ?? new FakeIssues();
  const boards = parts?.boards ?? new FakeBoards();
  const tail = parts?.tail ?? new FakeTail();
  const orgSettings = parts?.orgSettings ?? new FakeOrgSettings();
  const port = new OrgManagerPort({
    agents,
    threads,
    threadMembers,
    actors,
    usage,
    approvals,
    issues,
    boards,
    tail,
    orgSettings,
    exportIssues: {
      execute: () => Promise.reject(new Error('exportIssues not stubbed in manager port fixture')),
    },
  });
  return {
    port,
    agents,
    threads,
    threadMembers,
    actors,
    usage,
    approvals,
    issues,
    boards,
    tail,
    orgSettings,
  };
}
