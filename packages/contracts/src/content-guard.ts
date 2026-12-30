// biome-ignore-all lint/style/noExcessiveLinesPerFile: guard policy contract and scope resolver live together
import { z } from 'zod';

export const GUARD_SEAMS = [
  'tool_output',
  'external_event',
  'trigger_event',
  'memory_fact',
  'skill',
] as const;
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
  'seam_off',
  'no_model',
  'budget',
  'timeout',
  'invalid',
]);
export type GuardSkipReason = z.infer<typeof GuardSkipReasonSchema>;

export const GuardSeamsSchema = z
  .object({
    tool_output: z.boolean(),
    external_event: z.boolean(),
    trigger_event: z.boolean(),
    memory_fact: z.boolean(),
    skill: z.boolean(),
  })
  .strict();
export type GuardSeams = z.infer<typeof GuardSeamsSchema>;

export const GuardSeamsPatchSchema = z
  .object({
    tool_output: z.boolean().optional(),
    external_event: z.boolean().optional(),
    trigger_event: z.boolean().optional(),
    memory_fact: z.boolean().optional(),
    skill: z.boolean().optional(),
  })
  .strict();
export type GuardSeamsPatch = z.infer<typeof GuardSeamsPatchSchema>;

export const GuardToolsConfigSchema = z
  .object({
    mode: GuardToolModeSchema,
    names: z.array(z.string()),
  })
  .strict();
export type GuardToolsConfig = z.infer<typeof GuardToolsConfigSchema>;

export const GuardScopeTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('agent'), agentId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('trigger'), triggerId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('thread'), threadId: z.string().min(1) }).strict(),
]);
export type GuardScopeTarget = z.infer<typeof GuardScopeTargetSchema>;
export type GuardScopeKind = 'agent' | 'trigger' | 'thread';

export const GuardScopeContextSchema = z
  .object({
    agentId: z.string().min(1).optional(),
    triggerId: z.string().min(1).optional(),
    threadId: z.string().min(1).optional(),
  })
  .strict();
export type GuardScopeContext = z.infer<typeof GuardScopeContextSchema>;

export const GuardPolicyPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    mode: GuardModeSchema.optional(),
    seams: GuardSeamsPatchSchema.optional(),
    modelId: z.string().optional(),
    threshold: z.number().min(0).max(1).optional(),
    charsPerScan: z.number().int().min(1000).max(40000).optional(),
    batchesPerRun: z.number().int().min(0).max(16).optional(),
    heuristics: z.boolean().optional(),
    sampleEveryN: z.number().int().min(0).max(1000).optional(),
    tools: GuardToolsConfigSchema.optional(),
    trustedPaths: z.array(z.string().min(1).max(500)).max(50).optional(),
    signalFloors: z.record(z.string(), z.number().min(0).max(1)).optional(),
    onHit: z.enum(['tag', 'quarantine']).optional(),
    decisionTimeoutMs: z.number().int().min(500).max(10000).optional(),
  })
  .strict();
export type GuardPolicyPatch = z.infer<typeof GuardPolicyPatchSchema>;

export const GuardPolicyOverrideSchema = z
  .object({
    id: z.string().min(1).max(120),
    target: GuardScopeTargetSchema,
    patch: GuardPolicyPatchSchema,
  })
  .strict();
export type GuardPolicyOverride = z.infer<typeof GuardPolicyOverrideSchema>;

export const GuardPolicySchema = z
  .object({
    enabled: z.boolean(),
    mode: GuardModeSchema,
    seams: GuardSeamsSchema,
    modelId: z.string().optional(),
    threshold: z.number().min(0).max(1),
    charsPerScan: z.number().int().min(1000).max(40000),
    batchesPerRun: z.number().int().min(0).max(16),
    batchesPerDay: z.number().int().min(0),
    usdPerDay: z.number().min(0),
    heuristics: z.boolean(),
    sampleEveryN: z.number().int().min(0).max(1000),
    tools: GuardToolsConfigSchema,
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
    overrides: z.array(GuardPolicyOverrideSchema).max(100).default([]),
  })
  .strict();
export type GuardPolicy = z.infer<typeof GuardPolicySchema>;

export const DEFAULT_GUARD_SKIP_TOOLS = [
  'glob',
  'list_dir',
  'org_directory',
  'manager_pulse',
  'usage_report',
  'issue_board_list',
  'label',
  'source_list',
  'sources',
  'agents_list',
  'modes_list',
  'tools_catalog',
  'plan',
  'board',
  'board_flow_get',
  'board_rule_delete',
  'board_rule_save',
  'board_status',
  'board_watchdog_set',
  'automation_list',
  'automation_get',
  'automation_logs',
  'automation_kind_list',
  'mcp',
  'write_file',
  'edit_file',
  'delete_file',
  'move_file',
  'attach_file',
  'issue_attachment_add',
] as const;

export const DEFAULT_GUARD_POLICY: GuardPolicy = {
  enabled: false,
  mode: 'dry_run',
  seams: {
    tool_output: true,
    external_event: true,
    trigger_event: true,
    memory_fact: true,
    skill: true,
  },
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
  overrides: [],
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

export interface ResolvedGuardPolicy {
  policy: GuardPolicy;
  appliedOverrideIds: string[];
}

const GUARD_SCOPE_ORDER: readonly GuardScopeKind[] = ['agent', 'trigger', 'thread'];

export function guardScopeTargetKey(target: GuardScopeTarget): string {
  if (target.kind === 'agent') {
    return `agent:${target.agentId}`;
  }
  if (target.kind === 'trigger') {
    return `trigger:${target.triggerId}`;
  }
  return `thread:${target.threadId}`;
}

function overrideMatches(target: GuardScopeTarget, context: GuardScopeContext): boolean {
  if (target.kind === 'agent') {
    return context.agentId !== undefined && target.agentId === context.agentId;
  }
  if (target.kind === 'trigger') {
    return context.triggerId !== undefined && target.triggerId === context.triggerId;
  }
  return context.threadId !== undefined && target.threadId === context.threadId;
}

function applyGuardPatch(base: GuardPolicy, patch: GuardPolicyPatch): GuardPolicy {
  const next: GuardPolicy = { ...base };
  if (patch.enabled !== undefined) {
    next.enabled = patch.enabled;
  }
  if (patch.mode !== undefined) {
    next.mode = patch.mode;
  }
  if (patch.seams !== undefined) {
    next.seams = { ...base.seams, ...patch.seams };
  }
  if (patch.modelId !== undefined) {
    next.modelId = patch.modelId;
  }
  if (patch.threshold !== undefined) {
    next.threshold = patch.threshold;
  }
  if (patch.charsPerScan !== undefined) {
    next.charsPerScan = patch.charsPerScan;
  }
  if (patch.batchesPerRun !== undefined) {
    next.batchesPerRun = patch.batchesPerRun;
  }
  if (patch.heuristics !== undefined) {
    next.heuristics = patch.heuristics;
  }
  if (patch.sampleEveryN !== undefined) {
    next.sampleEveryN = patch.sampleEveryN;
  }
  if (patch.tools !== undefined) {
    next.tools = patch.tools;
  }
  if (patch.trustedPaths !== undefined) {
    next.trustedPaths = patch.trustedPaths;
  }
  if (patch.signalFloors !== undefined) {
    next.signalFloors = patch.signalFloors;
  }
  if (patch.onHit !== undefined) {
    next.onHit = patch.onHit;
  }
  if (patch.decisionTimeoutMs !== undefined) {
    next.decisionTimeoutMs = patch.decisionTimeoutMs;
  }
  return next;
}

export const GuardPolicyUpdatePatchSchema = GuardPolicyPatchSchema.extend({
  overrides: z.array(GuardPolicyOverrideSchema).max(100).optional(),
});
export type GuardPolicyUpdatePatch = z.infer<typeof GuardPolicyUpdatePatchSchema>;

export function applyGuardPolicyUpdatePatch(
  base: GuardPolicy,
  patch: GuardPolicyUpdatePatch,
): GuardPolicy {
  const next = applyGuardPatch(base, patch);
  return patch.overrides === undefined ? next : { ...next, overrides: patch.overrides };
}

/**
 * Resolve the effective guard policy for one screening context:
 * organization defaults, then agent, trigger instance, and thread overrides.
 */
export function resolveGuardPolicy(
  policy: GuardPolicy,
  context: GuardScopeContext,
): ResolvedGuardPolicy {
  let resolved = policy;
  const applied: string[] = [];
  for (const kind of GUARD_SCOPE_ORDER) {
    for (const override of policy.overrides) {
      if (override.target.kind !== kind || !overrideMatches(override.target, context)) {
        continue;
      }
      resolved = applyGuardPatch(resolved, override.patch);
      applied.push(override.id);
    }
  }
  return { policy: resolved, appliedOverrideIds: applied };
}
