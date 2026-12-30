import { z } from 'zod';

const IsoDateSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'expected an ISO date');

export const USAGE_KINDS = [
  'chat',
  'decision',
  'embed',
  'speech',
  'transcription',
  'image',
] as const;
export const UsageKindSchema = z.enum(USAGE_KINDS);
export type UsageKind = z.infer<typeof UsageKindSchema>;

export const USAGE_PURPOSES = [
  'run.chat',
  'run.compact',
  'graph.route',
  'tool.decide',
  'tool.auto_mode',
  'workflow.decision',
  'workflow.llm',
  'guard.tool_output',
  'guard.external_event',
  'guard.trigger_event',
  'guard.memory_fact',
  'guard.skill',
  'memory.triage',
  'memory.consolidate',
  'memory.reflect',
  'memory.embed',
  'knowledge.embed',
  'speech.synthesize',
  'speech.transcribe',
  'image.generate',
  'model.probe',
  'source.commit_message',
  'prompt.enhance',
  'hook.prompt',
  'eval.judge',
] as const;
export const UsagePurposeSchema = z.enum(USAGE_PURPOSES);
export type UsagePurpose = z.infer<typeof UsagePurposeSchema>;

export const USAGE_STATUSES = ['ok', 'error'] as const;
export const UsageStatusSchema = z.enum(USAGE_STATUSES);
export type UsageStatus = z.infer<typeof UsageStatusSchema>;

export function isMemoryUsagePurpose(purpose: UsagePurpose | undefined): boolean {
  return purpose?.startsWith('memory.') === true;
}

export function isUsageKind(value: unknown): value is UsageKind {
  return typeof value === 'string' && (USAGE_KINDS as readonly string[]).includes(value);
}

export function isUsagePurpose(value: unknown): value is UsagePurpose {
  return typeof value === 'string' && (USAGE_PURPOSES as readonly string[]).includes(value);
}

export const UsageGroupBySchema = z.enum([
  'day',
  'hour',
  'minute',
  'agent',
  'model',
  'thread',
  'issue',
  'workflow',
  'run',
  'purpose',
  'kind',
]);
export type UsageGroupBy = z.infer<typeof UsageGroupBySchema>;

export const UsageQuerySchema = z.object({
  groupBy: UsageGroupBySchema.optional(),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  agents: z.string().optional(),
  models: z.string().optional(),
});
export type UsageQuery = z.infer<typeof UsageQuerySchema>;

export const UsageRunsQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  limit: z.coerce.number().int().optional(),
  offset: z.coerce.number().int().optional(),
  agents: z.string().optional(),
  models: z.string().optional(),
  q: z.string().optional(),
});
export type UsageRunsQuery = z.infer<typeof UsageRunsQuerySchema>;

export const UsageIssuesQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  limit: z.coerce.number().int().optional(),
  offset: z.coerce.number().int().optional(),
  agents: z.string().optional(),
  models: z.string().optional(),
  q: z.string().optional(),
});
export type UsageIssuesQuery = z.infer<typeof UsageIssuesQuerySchema>;

export const UsageGroupRowSchema = z.object({
  key: z.string().nullable(),
  label: z.string().nullable(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  reasoningTokens: z.number(),
  uncachedInputTokens: z.number(),
  cachedInputTokens: z.number(),
  totalTokens: z.number(),
  costUsd: z.number(),
  unpriced: z.number(),
  zeroPriced: z.number(),
  calls: z.number(),
  runs: z.number(),
  statusKey: z.string().nullable().optional(),
  nodeId: z.string().nullable().optional(),
  outcome: z.string().nullable().optional(),
  stopReason: z.string().nullable().optional(),
});
export type UsageGroupRow = z.infer<typeof UsageGroupRowSchema>;

export const UsagePricingCoverageSchema = z.object({
  providerCalls: z.number(),
  manualCalls: z.number(),
  catalogCalls: z.number(),
  noneCalls: z.number(),
});
export type UsagePricingCoverage = z.infer<typeof UsagePricingCoverageSchema>;

export const UsageTotalsSchema = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  reasoningTokens: z.number(),
  uncachedInputTokens: z.number(),
  cachedInputTokens: z.number(),
  totalTokens: z.number(),
  costUsd: z.number(),
  calls: z.number(),
  runs: z.number(),
  unpricedCalls: z.number(),
  zeroPricedCalls: z.number(),
});
export type UsageTotals = z.infer<typeof UsageTotalsSchema>;

export const UsageMemberRowSchema = z.object({
  userId: z.string().nullable(),
  name: z.string().nullable(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  reasoningTokens: z.number(),
  uncachedInputTokens: z.number(),
  cachedInputTokens: z.number(),
  totalTokens: z.number(),
  costUsd: z.number(),
  calls: z.number(),
  runs: z.number(),
});
export type UsageMemberRow = z.infer<typeof UsageMemberRowSchema>;

export const UsageRangeSchema = z.object({
  from: z.string(),
  to: z.string(),
  timezone: z.string(),
  groupBy: UsageGroupBySchema,
});
export type UsageRange = z.infer<typeof UsageRangeSchema>;

export const UsageReportSchema = z.object({
  rows: z.array(UsageGroupRowSchema),
  totals: UsageTotalsSchema,
  byMember: z.array(UsageMemberRowSchema),
  byModel: z.array(UsageGroupRowSchema),
  byPurpose: z.array(UsageGroupRowSchema),
  byKind: z.array(UsageGroupRowSchema),
  pricing: UsagePricingCoverageSchema,
  range: UsageRangeSchema,
});
export type UsageReport = z.infer<typeof UsageReportSchema>;

export const UsagePricingSourceSchema = z.enum(['provider', 'manual', 'catalog', 'none', 'mixed']);
export type UsagePricingSource = z.infer<typeof UsagePricingSourceSchema>;

export const UsageRunRowSchema = z.object({
  runId: z.string(),
  threadId: z.string().nullable(),
  workflowId: z.string().nullable().default(null),
  workflowName: z.string().nullable().default(null),
  agentId: z.string().nullable(),
  model: z.string(),
  modelId: z.string().nullable(),
  purpose: z.string().nullable(),
  durationMs: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  reasoningTokens: z.number(),
  uncachedInputTokens: z.number(),
  cachedInputTokens: z.number(),
  totalTokens: z.number(),
  costUsd: z.number(),
  pricingSource: UsagePricingSourceSchema,
  calls: z.number(),
  status: z.string().nullable(),
  statusKey: z.string().nullable(),
  nodeId: z.string().nullable(),
  outcome: z.string().nullable(),
  stopReason: z.string().nullable(),
  ts: z.string(),
});
export type UsageRunRow = z.infer<typeof UsageRunRowSchema>;

export const UsageRunsTotalsSchema = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  reasoningTokens: z.number(),
  uncachedInputTokens: z.number(),
  cachedInputTokens: z.number(),
  totalTokens: z.number(),
  costUsd: z.number(),
  calls: z.number(),
  runs: z.number(),
});
export type UsageRunsTotals = z.infer<typeof UsageRunsTotalsSchema>;

export const UsageRunsReportSchema = z.object({
  rows: z.array(UsageRunRowSchema),
  totals: UsageRunsTotalsSchema,
  rowsTotal: z.number(),
});
export type UsageRunsReport = z.infer<typeof UsageRunsReportSchema>;

export const UsageIssueRowSchema = z.object({
  issueId: z.string(),
  boardId: z.string().nullable(),
  title: z.string(),
  statusKey: z.string(),
  agents: z.array(z.string()),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  reasoningTokens: z.number(),
  uncachedInputTokens: z.number(),
  cachedInputTokens: z.number(),
  totalTokens: z.number(),
  costUsd: z.number(),
  unpriced: z.number(),
  zeroPriced: z.number(),
  calls: z.number(),
  runs: z.number(),
  lastTs: z.string(),
});
export type UsageIssueRow = z.infer<typeof UsageIssueRowSchema>;

export const UsageIssuesReportSchema = z.object({
  rows: z.array(UsageIssueRowSchema),
  totals: UsageRunsTotalsSchema,
  rowsTotal: z.number(),
});
export type UsageIssuesReport = z.infer<typeof UsageIssuesReportSchema>;

export const UsageRepriceQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  modelId: z.string().optional(),
  dryRun: z.boolean().optional(),
});
export type UsageRepriceQuery = z.infer<typeof UsageRepriceQuerySchema>;

export const UsageRepriceModelSchema = z.object({
  modelId: z.string(),
  calls: z.number(),
  costUsd: z.number(),
  pricingSource: UsagePricingSourceSchema,
});
export type UsageRepriceModel = z.infer<typeof UsageRepriceModelSchema>;

export const UsageRepriceResultSchema = z.object({
  dryRun: z.boolean(),
  scanned: z.number(),
  updated: z.number(),
  skipped: z.number(),
  totalCostUsd: z.number(),
  byModel: z.array(UsageRepriceModelSchema),
});
export type UsageRepriceResult = z.infer<typeof UsageRepriceResultSchema>;
