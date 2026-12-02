import type {
  UsageGroupRow,
  UsageIssuesReport,
  UsageMemberRow,
  UsagePricingSource,
  UsageReport,
  UsageRunRow,
  UsageRunsReport,
  UsageRunsTotals,
  UsageTotals,
} from '@harnesys/contracts';

export type {
  UsageGroupRow,
  UsageIssuesReport,
  UsageMemberRow,
  UsagePricingSource,
  UsageReport,
  UsageRunRow,
  UsageRunsReport,
  UsageRunsTotals,
  UsageTotals,
};

export interface UsageRecord {
  id: string;
  ts: string;
  projectId: string | null;
  agentId: string | null;
  runId: string;
  model: string;
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
  images: number | null;
  costUsd: number;
  pricingSource: string;
}

export interface NewUsageRecord {
  id: string;
  ts: string;
  projectId?: string | null;
  agentId?: string | null;
  runId: string;
  model: string;
  modelId?: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number | null;
  cacheWriteTokens?: number | null;
  reasoningTokens?: number | null;
  images?: number | null;
  costUsd?: number;
  pricingSource?: string;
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

export type UsageGroupBy = 'day' | 'agent';

export interface UsageMemberAggregateRow {
  startedByUserId: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  costUsd: number;
  runs: number;
}

export interface UsageMemberNameRow {
  userId: string;
  name: string;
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
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      cacheReadTokens: row.cacheReadTokens,
      cacheWriteTokens: row.cacheWriteTokens,
      reasoningTokens: row.reasoningTokens,
      costUsd: row.costUsd,
      runs: row.runs,
    }))
    .sort((a, b) => b.costUsd - a.costUsd);
}

export interface UsageReportRequest {
  orgId: string;
  groupBy?: string;
  from?: string;
  to?: string;
  agents?: string[];
  timezone?: string;
}

export interface UsageRunsReportRequest {
  orgId: string;
  from?: string;
  to?: string;
  limit?: number;
}

export interface UsageIssuesReportRequest {
  orgId: string;
  from?: string;
  to?: string;
  limit?: number;
}

export const USAGE_RUNS_LIMIT_DEFAULT = 50;
export const USAGE_RUNS_LIMIT_MAX = 200;

export function clampRunsLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return USAGE_RUNS_LIMIT_DEFAULT;
  }
  return Math.min(Math.max(Math.trunc(limit), 1), USAGE_RUNS_LIMIT_MAX);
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

export abstract class UsagePort {
  abstract report(orgId: string, request: UsageReportRequest): Promise<UsageReport>;
  abstract summary(orgId: string, request: UsageSummaryRequest): Promise<UsageSummary>;
  abstract record(orgId: string, record: NewUsageRecord): Promise<void>;
  abstract sumRunTokens(orgId: string, runId: string): Promise<number>;
  abstract sumCostUsdByRunIds(orgId: string, runIds: string[]): Promise<number>;
  abstract sumAgentDayCostUsd(
    orgId: string,
    agentId: string,
    fromIso: string,
    toIso: string,
  ): Promise<number>;
  abstract runsReport(orgId: string, request: UsageRunsReportRequest): Promise<UsageRunsReport>;
  abstract issuesReport(
    orgId: string,
    request: UsageIssuesReportRequest,
  ): Promise<UsageIssuesReport>;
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
