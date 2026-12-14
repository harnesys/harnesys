import { z } from 'zod';
import {
  GuardActionSchema,
  GuardPolicySchema,
  GuardSeamSchema,
  GuardSkipReasonSchema,
  GuardVerdictLabelSchema,
} from './content-guard.ts';

export const GUARD_FINDING_ACTIONS = ['pass', 'tag', 'quarantine', 'block', 'skipped'] as const;
export const GuardFindingActionSchema = z.enum(GUARD_FINDING_ACTIONS);
export type GuardFindingAction = z.infer<typeof GuardFindingActionSchema>;

export const GuardFindingHitSchema = z.object({
  id: z.string(),
  label: z.string(),
  line: z.number().int(),
  match: z.string(),
});
export type GuardFindingHit = z.infer<typeof GuardFindingHitSchema>;

export const GuardFindingSchema = z.object({
  id: z.string(),
  ts: z.string(),
  seam: GuardSeamSchema,
  action: GuardFindingActionSchema,
  plannedAction: GuardActionSchema.nullable(),
  dryRun: z.boolean(),
  released: z.boolean(),
  agentId: z.string().nullable(),
  threadId: z.string().nullable(),
  runId: z.string().nullable(),
  tool: z.string().nullable(),
  origin: z.string().nullable(),
  label: GuardVerdictLabelSchema.nullable(),
  score: z.number().nullable(),
  skipped: GuardSkipReasonSchema.nullable(),
  signals: z.array(z.string()),
  hits: z.array(GuardFindingHitSchema),
  line: z.number().int().nullable(),
  excerpt: z.string().nullable(),
  model: z.string().nullable(),
  modelId: z.string().nullable(),
  rubricHash: z.string().nullable(),
});
export type GuardFinding = z.infer<typeof GuardFindingSchema>;

export const GuardFindingsCountsSchema = z.object({
  total: z.number(),
  flagged: z.number(),
  quarantined: z.number(),
  released: z.number(),
  skipped: z.number(),
  last24h: z.number(),
  last7d: z.number(),
});
export type GuardFindingsCounts = z.infer<typeof GuardFindingsCountsSchema>;

export const ListGuardFindingsResponseSchema = z.object({
  findings: z.array(GuardFindingSchema),
  counts: GuardFindingsCountsSchema,
});
export type ListGuardFindingsResponse = z.infer<typeof ListGuardFindingsResponseSchema>;

export const GuardFindingsQuerySchema = z.object({
  seam: GuardSeamSchema.optional(),
  action: GuardFindingActionSchema.optional(),
  label: GuardVerdictLabelSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type GuardFindingsQuery = z.infer<typeof GuardFindingsQuerySchema>;

export const ClearGuardFindingsResponseSchema = z.object({
  deleted: z.number(),
});
export type ClearGuardFindingsResponse = z.infer<typeof ClearGuardFindingsResponseSchema>;

export const ReleaseGuardFindingResponseSchema = z.object({
  finding: GuardFindingSchema,
});
export type ReleaseGuardFindingResponse = z.infer<typeof ReleaseGuardFindingResponseSchema>;

export const GuardRuleInfoSchema = z.object({
  id: z.string(),
  label: z.string(),
  pattern: z.string(),
});
export type GuardRuleInfo = z.infer<typeof GuardRuleInfoSchema>;

export const GuardCriterionSchema = z.object({
  label: GuardVerdictLabelSchema,
  description: z.string(),
});
export type GuardCriterion = z.infer<typeof GuardCriterionSchema>;

export const GuardChecksSchema = z.object({
  instructions: z.string(),
  rules: z.array(GuardRuleInfoSchema),
  criteria: z.array(GuardCriterionSchema),
});
export type GuardChecks = z.infer<typeof GuardChecksSchema>;

export const GuardScanBodySchema = z.object({
  text: z.string().min(1).max(40000),
  tool: z.string().min(1).max(120).optional(),
  target: z.string().min(1).max(2000).optional(),
});
export type GuardScanBody = z.infer<typeof GuardScanBodySchema>;

export const GuardInspectionSchema = z.object({
  hits: z.array(GuardFindingHitSchema),
  threshold: z.number(),
  flagged: z.boolean(),
  verdict: z
    .object({
      score: z.number(),
      label: GuardVerdictLabelSchema,
      signals: z.array(z.string()),
      skipped: GuardSkipReasonSchema.optional(),
    })
    .optional(),
});
export type GuardInspection = z.infer<typeof GuardInspectionSchema>;

export const GuardTrustedPathBodySchema = z.object({
  path: z.string().min(1).max(1000),
});
export type GuardTrustedPathBody = z.infer<typeof GuardTrustedPathBodySchema>;

export const GuardReleaseSchema = z.object({
  contentHash: z.string(),
  releasedAt: z.string(),
  releasedBy: z.string().nullable(),
  findingId: z.string().nullable(),
  seam: GuardSeamSchema.nullable(),
  label: GuardVerdictLabelSchema.nullable(),
  score: z.number().nullable(),
  tool: z.string().nullable(),
});
export type GuardRelease = z.infer<typeof GuardReleaseSchema>;

export const ListGuardReleasesResponseSchema = z.object({
  releases: z.array(GuardReleaseSchema),
});
export type ListGuardReleasesResponse = z.infer<typeof ListGuardReleasesResponseSchema>;

export const RevokeGuardReleaseResponseSchema = z.object({
  revoked: z.boolean(),
});
export type RevokeGuardReleaseResponse = z.infer<typeof RevokeGuardReleaseResponseSchema>;

export const ContentGuardModelRefSchema = z.object({
  provider: z.string(),
  model: z.string(),
});
export type ContentGuardModelRef = z.infer<typeof ContentGuardModelRefSchema>;

export const ContentGuardSpendSchema = z.object({
  calls: z.number(),
  usd: z.number(),
});
export type ContentGuardSpend = z.infer<typeof ContentGuardSpendSchema>;

export const ContentGuardStatusSchema = z.object({
  policy: GuardPolicySchema,
  decisionModel: ContentGuardModelRefSchema.nullable(),
  spendToday: ContentGuardSpendSchema,
  checks: GuardChecksSchema,
});
export type ContentGuardStatus = z.infer<typeof ContentGuardStatusSchema>;

export const UpdateContentGuardBodySchema = GuardPolicySchema;
export type UpdateContentGuardBody = z.infer<typeof UpdateContentGuardBodySchema>;
