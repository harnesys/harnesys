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

export const GuardRuleOverrideSchema = z.object({
  label: z.string().min(1).max(160).optional(),
  pattern: z
    .string()
    .min(1)
    .max(300)
    .refine(isValidGuardPattern, { message: 'invalid regular expression' })
    .optional(),
});
export type GuardRuleOverride = z.infer<typeof GuardRuleOverrideSchema>;

export const GuardRulesConfigSchema = z.object({
  disabled: z.array(z.string()),
  removed: z.array(z.string()).default([]),
  overrides: z.record(z.string(), GuardRuleOverrideSchema).default({}),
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
    trustedPathsInitialized: z.boolean().default(false),
    signalFloors: z.record(z.string(), z.number().min(0).max(1)).default({}),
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

export const DEFAULT_GUARD_SKIP_TOOLS = [
  'glob',
  'list_dir',
  'org_directory',
  'org_chart',
  'manager_pulse',
  'usage_report',
  'issue_board_list',
  'label_list',
  'source_list',
  'sources_list',
  'agents_list',
  'modes_list',
  'tools_catalog',
  'plan_get',
  'plan_save',
  'plan_delete',
  'plan_item_update',
  'board_archive',
  'board_create',
  'board_delete',
  'board_flow_get',
  'board_rule_delete',
  'board_rule_save',
  'board_status_add',
  'board_status_remove',
  'board_status_reorder',
  'board_status_update',
  'board_unit_set',
  'board_update',
  'board_watchdog_set',
  'automation_list',
  'automation_get',
  'automation_fires',
  'automation_kind_list',
  'automation_events',
  'mcp_list',
  'mcp_check',
  'pin_list',
  'write_file',
  'edit_file',
  'delete_file',
  'move_file',
  'attach_file',
  'issue_attachment_add',
  'write_docx',
  'write_xlsx',
  'create_skill',
  'delete_skill',
] as const;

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
  tools: { mode: 'except', names: [...DEFAULT_GUARD_SKIP_TOOLS] },
  trustedPaths: [],
  trustedPathsInitialized: false,
  signalFloors: { 'transcript-directive': 0.5 },
  onHit: 'tag',
  rules: { disabled: [], removed: [], overrides: {}, custom: [] },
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
