import type {
  UsageGroupBy,
  UsageGroupRow,
  UsageIssuesReport,
  UsageKind,
  UsageMemberRow,
  UsagePricingCoverage,
  UsagePricingSource,
  UsagePurpose,
  UsageReport,
  UsageRepriceResult,
  UsageRunRow,
  UsageRunsReport,
  UsageRunsTotals,
  UsageStatus,
  UsageTotals,
} from '@harnesys/contracts';

export type {
  UsageGroupBy,
  UsageGroupRow,
  UsageIssuesReport,
  UsageKind,
  UsageMemberRow,
  UsagePricingCoverage,
  UsagePricingSource,
  UsagePurpose,
  UsageReport,
  UsageRepriceResult,
  UsageRunRow,
  UsageRunsReport,
  UsageRunsTotals,
  UsageStatus,
  UsageTotals,
};

export interface UsagePriceSnapshot {
  inputPer1M: number | null;
  outputPer1M: number | null;
  cacheReadPer1M: number | null;
  cacheWritePer1M: number | null;
  perImageUsd: number | null;
  perRequestUsd: number | null;
}

export interface UsageRecord {
  id: string;
  ts: string;
  threadId: string | null;
  projectId: string | null;
  userId: string | null;
  agentId: string | null;
  runId: string | null;
  model: string;
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
  images: number | null;
  durationMs: number | null;
  kind: UsageKind;
  purpose: UsagePurpose;
  status: UsageStatus;
  costUsd: number;
  pricingSource: string;
  providerCostUsd: number | null;
  prices: UsagePriceSnapshot | null;
  idempotencyKey: string | null;
}

export interface NewUsageRecord {
  id: string;
  ts: string;
  threadId?: string | null;
  projectId?: string | null;
  userId?: string | null;
  agentId?: string | null;
  runId?: string | null;
  model: string;
  modelId?: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number | null;
  cacheWriteTokens?: number | null;
  reasoningTokens?: number | null;
  images?: number | null;
  durationMs?: number | null;
  kind?: UsageKind;
  purpose?: UsagePurpose;
  status?: UsageStatus;
  costUsd?: number;
  pricingSource?: string;
  providerCostUsd?: number | null;
  prices?: UsagePriceSnapshot | null;
  idempotencyKey?: string | null;
}

export interface BudgetMark {
  entityId: string;
  scope: string;
  percent: number;
  markedAt: string;
}

export interface PriceOverride {
  modelId: string;
  inputPer1M: number;
  outputPer1M: number;
}

export interface ManualPrice {
  inputPer1M: number;
  outputPer1M: number;
}

export interface UsageMemberAggregateRow {
  startedByUserId: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  costUsd: number;
  calls: number;
  runs: number;
}

export interface UsageMemberNameRow {
  userId: string;
  name: string;
}

export interface TokenBreakdown {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
}

/** Settled outcome of a run: the issue journal's outcome, or the run lifecycle status. */
export function runOutcomeOf(
  status: string | null,
  executionOutcome: string | null,
): string | null {
  if (executionOutcome !== null && executionOutcome !== '') {
    return executionOutcome;
  }
  switch (status) {
    case 'completed':
      return 'completed';
    case 'failed':
    case 'dead_lettered':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    default:
      return null;
  }
}

export function tokenBreakdownOf(input: {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
}): TokenBreakdown {
  const inputTokens = Number(input.inputTokens ?? 0);
  const outputTokens = Number(input.outputTokens ?? 0);
  const cacheReadTokens = Number(input.cacheReadTokens ?? 0);
  const cacheWriteTokens = Number(input.cacheWriteTokens ?? 0);
  const reasoningTokens = Number(input.reasoningTokens ?? 0);
  const cachedInputTokens = cacheReadTokens + cacheWriteTokens;
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens,
    uncachedInputTokens: Math.max(inputTokens - cachedInputTokens, 0),
    cachedInputTokens,
    totalTokens: inputTokens + outputTokens,
  };
}

export function byMemberOf(
  rows: UsageMemberAggregateRow[],
  names: UsageMemberNameRow[],
): UsageMemberRow[] {
  const nameByUserId = new Map(names.map((row) => [row.userId, row.name] as const));
  return rows
    .map((row) => ({
      userId: row.startedByUserId,
      name: row.startedByUserId === null ? null : (nameByUserId.get(row.startedByUserId) ?? null),
      ...tokenBreakdownOf(row),
      costUsd: row.costUsd,
      calls: row.calls,
      runs: row.runs,
    }))
    .sort((a, b) => b.costUsd - a.costUsd);
}

export interface UsageReportRequest {
  orgId: string;
  groupBy?: UsageGroupBy;
  from?: string;
  to?: string;
  agents?: string[];
  models?: string[];
  timezone?: string;
}

export interface UsageRunsReportRequest {
  orgId: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
  agents?: string[];
  models?: string[];
  q?: string;
}

export interface UsageIssuesReportRequest {
  orgId: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
  agents?: string[];
  models?: string[];
  q?: string;
}

export interface UsageRepriceRequest {
  orgId: string;
  from?: string;
  to?: string;
  modelId?: string;
  dryRun?: boolean;
}

export const USAGE_RUNS_LIMIT_DEFAULT = 50;
export const USAGE_RUNS_LIMIT_MAX = 500;

export function clampRunsLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return USAGE_RUNS_LIMIT_DEFAULT;
  }
  return Math.min(Math.max(Math.trunc(limit), 1), USAGE_RUNS_LIMIT_MAX);
}

export function clampRunsOffset(offset: number | undefined): number {
  if (offset === undefined || !Number.isFinite(offset)) {
    return 0;
  }
  return Math.max(Math.trunc(offset), 0);
}

export interface UsageSummaryRequest {
  threadId?: string;
  since?: string;
}

export interface UsageSummaryModelRow {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface UsageSummary {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  byModel: UsageSummaryModelRow[];
}

export interface UsageRunCost {
  runId: string;
  costUsd: number;
}

export abstract class UsagePort {
  abstract report(orgId: string, request: UsageReportRequest): Promise<UsageReport>;
  abstract summary(orgId: string, request: UsageSummaryRequest): Promise<UsageSummary>;
  abstract record(orgId: string, record: NewUsageRecord): Promise<void>;
  abstract sumRunTokens(orgId: string, runId: string): Promise<number>;
  abstract sumCostUsdByRunIds(orgId: string, runIds: string[]): Promise<number>;
  abstract runCostsByRunIds(orgId: string, runIds: string[]): Promise<UsageRunCost[]>;
  abstract sumAgentDayCostUsd(
    orgId: string,
    agentId: string,
    fromIso: string,
    toIso: string,
  ): Promise<number>;
  async sumOrgDayCostUsd(orgId: string, fromIso: string, toIso: string): Promise<number> {
    const report = await this.report(orgId, { orgId, from: fromIso, to: toIso });
    return report.totals.costUsd;
  }
  abstract runsReport(orgId: string, request: UsageRunsReportRequest): Promise<UsageRunsReport>;
  abstract issuesReport(
    orgId: string,
    request: UsageIssuesReportRequest,
  ): Promise<UsageIssuesReport>;
  abstract reprice(orgId: string, request: UsageRepriceRequest): Promise<UsageRepriceResult>;
  abstract getPriceOverride(orgId: string, modelId: string): Promise<PriceOverride | null>;
  abstract listPriceOverrides(orgId: string): Promise<PriceOverride[]>;
  abstract setPriceOverride(orgId: string, modelId: string, price: ManualPrice): Promise<void>;
  abstract deletePriceOverride(orgId: string, modelId: string): Promise<boolean>;
  abstract markBudgetMark(
    orgId: string,
    entityId: string,
    scope: string,
    percent: number,
    markedAt: string,
  ): Promise<boolean>;
}
