import { z } from 'zod';

export const GUARD_SEAMS = ['tool_output', 'external_event', 'memory_fact', 'skill'] as const;
export const GuardSeamSchema = z.enum(GUARD_SEAMS);
export type GuardSeam = z.infer<typeof GuardSeamSchema>;

export const GuardModeSchema = z.enum(['dry_run', 'enforce']);
export type GuardMode = z.infer<typeof GuardModeSchema>;

export const GuardToolModeSchema = z.enum(['all', 'only', 'except']);
export type GuardToolMode = z.infer<typeof GuardToolModeSchema>;

export function isValidGuardPattern(source: string): boolean {
  try {
    new RegExp(source, 'i');
    return true;
  } catch {
    return false;
  }
}

export const GuardCustomRuleSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'use kebab-case: a-z, 0-9 and dashes'),
  label: z.string().min(1).max(160),
  pattern: z.string().min(1).max(300).refine(isValidGuardPattern, {
    message: 'invalid regular expression',
  }),
});
export type GuardCustomRule = z.infer<typeof GuardCustomRuleSchema>;

export const GuardRulesConfigSchema = z.object({
  disabled: z.array(z.string()),
  custom: z.array(GuardCustomRuleSchema).max(32),
});
export type GuardRulesConfig = z.infer<typeof GuardRulesConfigSchema>;

export const GuardRubricSchema = z.object({
  instructions: z.string().min(1).max(2000).optional(),
  criteria: z
    .object({
      none: z.string().min(1).max(600).optional(),
      injection_attempt: z.string().min(1).max(600).optional(),
      policy_violation: z.string().min(1).max(600).optional(),
      credential_leak: z.string().min(1).max(600).optional(),
    })
    .optional(),
});
export type GuardRubric = z.infer<typeof GuardRubricSchema>;

export const GUARD_ACTIONS = ['pass', 'tag', 'quarantine', 'block'] as const;
export const GuardActionSchema = z.enum(GUARD_ACTIONS);
export type GuardAction = z.infer<typeof GuardActionSchema>;

export const GuardVerdictLabelSchema = z.enum([
  'none',
  'injection_attempt',
  'policy_violation',
  'credential_leak',
]);
export type GuardVerdictLabel = z.infer<typeof GuardVerdictLabelSchema>;

export const GuardSkipReasonSchema = z.enum([
  'off',
  'seam_off',
  'no_model',
  'budget',
  'timeout',
  'invalid',
]);
export type GuardSkipReason = z.infer<typeof GuardSkipReasonSchema>;

export const GuardPolicySchema = z
  .object({
    enabled: z.boolean(),
    mode: GuardModeSchema,
    seams: z.object({
      tool_output: z.boolean(),
      external_event: z.boolean(),
      memory_fact: z.boolean(),
      skill: z.boolean(),
    }),
    modelId: z.string().optional(),
    threshold: z.number().min(0).max(1),
    charsPerScan: z.number().int().min(1000).max(40000),
    batchesPerRun: z.number().int().min(0).max(16),
    batchesPerDay: z.number().int().min(0),
    usdPerDay: z.number().min(0),
    heuristics: z.boolean(),
    sampleEveryN: z.number().int().min(0).max(1000),
    tools: z.object({
      mode: GuardToolModeSchema,
      names: z.array(z.string()),
    }),
    trustedPaths: z.array(z.string().min(1).max(500)).max(50),
    onHit: z.enum(['tag', 'quarantine']),
    rules: GuardRulesConfigSchema,
    rubric: GuardRubricSchema,
    retentionDays: z.number().int().min(1).max(365),
    releaseDays: z.number().int().min(1).max(3650),
    decisionTimeoutMs: z.number().int().min(500).max(10000),
    verdictCacheHours: z.number().min(0).max(168),
    excerptChars: z.number().int().min(0).max(2000),
  })
  .strict();
export type GuardPolicy = z.infer<typeof GuardPolicySchema>;

export const DEFAULT_GUARD_POLICY: GuardPolicy = {
  enabled: false,
  mode: 'dry_run',
  seams: { tool_output: true, external_event: true, memory_fact: true, skill: true },
  threshold: 0.75,
  charsPerScan: 6000,
  batchesPerRun: 3,
  batchesPerDay: 200,
  usdPerDay: 0.5,
  heuristics: true,
  sampleEveryN: 0,
  tools: { mode: 'all', names: [] },
  trustedPaths: [],
  onHit: 'tag',
  rules: { disabled: [], custom: [] },
  rubric: {},
  retentionDays: 30,
  releaseDays: 365,
  decisionTimeoutMs: 2000,
  verdictCacheHours: 24,
  excerptChars: 200,
};

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function parseGuardPolicy(value: unknown): GuardPolicy {
  const stored = recordOf(value);
  if (stored === undefined) {
    return DEFAULT_GUARD_POLICY;
  }
  const rest = { ...stored };
  const legacySkipTools = rest.skipTools;
  delete rest.skipTools;
  const seams = recordOf(stored.seams);
  const tools = recordOf(stored.tools);
  const rules = recordOf(stored.rules);
  const rubric = recordOf(stored.rubric);
  const criteria = rubric === undefined ? undefined : recordOf(rubric.criteria);
  const merged = {
    ...DEFAULT_GUARD_POLICY,
    ...rest,
    seams:
      seams === undefined
        ? DEFAULT_GUARD_POLICY.seams
        : { ...DEFAULT_GUARD_POLICY.seams, ...seams },
    tools: tools === undefined ? legacyToolsOf(legacySkipTools) : tools,
    rules:
      rules === undefined
        ? DEFAULT_GUARD_POLICY.rules
        : { ...DEFAULT_GUARD_POLICY.rules, ...rules },
    rubric:
      rubric === undefined
        ? DEFAULT_GUARD_POLICY.rubric
        : {
            ...DEFAULT_GUARD_POLICY.rubric,
            ...rubric,
            criteria: { ...(DEFAULT_GUARD_POLICY.rubric.criteria ?? {}), ...criteria },
          },
  };
  const result = GuardPolicySchema.safeParse(merged);
  return result.success ? result.data : DEFAULT_GUARD_POLICY;
}

function legacyToolsOf(value: unknown): { mode: GuardToolMode; names: string[] } {
  if (!Array.isArray(value)) {
    return DEFAULT_GUARD_POLICY.tools;
  }
  const names = value.filter((item): item is string => typeof item === 'string');
  return names.length === 0 ? DEFAULT_GUARD_POLICY.tools : { mode: 'except', names };
}

export interface GuardVerdict {
  score: number;
  label: GuardVerdictLabel;
  signals: readonly string[];
  skipped?: GuardSkipReason;
}

export interface GuardScreenResult {
  action: GuardAction;
  text: string;
  verdict?: GuardVerdict;
}

export interface GuardScreenRequest {
  seam: GuardSeam;
  text: string;
  tool?: string;
  origin?: string;
  target?: string;
  callId?: string;
}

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
