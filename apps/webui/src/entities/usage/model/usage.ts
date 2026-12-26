export type UsageGroupBy =
  | 'day'
  | 'hour'
  | 'minute'
  | 'agent'
  | 'model'
  | 'thread'
  | 'issue'
  | 'workflow'
  | 'run'
  | 'purpose'
  | 'kind';

export interface UsageGroupRow {
  key: string | null;
  label: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  costUsd: number;
  unpriced: number;
  zeroPriced: number;
  calls: number;
  runs: number;
}

export interface UsagePricingCoverage {
  providerCalls: number;
  manualCalls: number;
  catalogCalls: number;
  noneCalls: number;
}

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  costUsd: number;
  calls: number;
  runs: number;
  unpricedCalls: number;
  zeroPricedCalls: number;
}

export interface UsageMemberRow {
  userId: string | null;
  name: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  costUsd: number;
  calls: number;
  runs: number;
}

export interface UsageRange {
  from: string;
  to: string;
  timezone: string;
  groupBy: UsageGroupBy;
}

export interface UsageReport {
  rows: UsageGroupRow[];
  totals: UsageTotals;
  byMember: UsageMemberRow[];
  byModel: UsageGroupRow[];
  byPurpose: UsageGroupRow[];
  byKind: UsageGroupRow[];
  pricing: UsagePricingCoverage;
  range: UsageRange;
}

export type UsagePricingSource = 'provider' | 'manual' | 'catalog' | 'none' | 'mixed';

export interface UsageRunRow {
  runId: string;
  threadId: string | null;
  workflowId: string | null;
  workflowName: string | null;
  agentId: string | null;
  model: string;
  modelId: string | null;
  purpose: string | null;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  costUsd: number;
  pricingSource: UsagePricingSource;
  calls: number;
  status: string | null;
  statusKey: string | null;
  nodeId: string | null;
  outcome: string | null;
  stopReason: string | null;
  ts: string;
}

export interface UsageRunsTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  costUsd: number;
  calls: number;
  runs: number;
}

export interface UsageRunsReport {
  rows: UsageRunRow[];
  totals: UsageRunsTotals;
  rowsTotal: number;
}

export interface UsageIssueRow {
  issueId: string;
  boardId: string | null;
  title: string;
  statusKey: string;
  agents: string[];
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  costUsd: number;
  unpriced: number;
  zeroPriced: number;
  calls: number;
  runs: number;
  lastTs: string;
}

export interface UsageIssuesReport {
  rows: UsageIssueRow[];
  totals: UsageRunsTotals;
  rowsTotal: number;
}

export interface PriceOverride {
  modelId: string;
  inputPer1M: number;
  outputPer1M: number;
}

export interface PriceOverridesResponse {
  overrides: PriceOverride[];
}

export interface UsageRepriceModel {
  modelId: string;
  calls: number;
  costUsd: number;
  pricingSource: UsagePricingSource;
}

export interface UsageRepriceResult {
  dryRun: boolean;
  scanned: number;
  updated: number;
  skipped: number;
  totalCostUsd: number;
  byModel: UsageRepriceModel[];
}
