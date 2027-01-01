// biome-ignore-all lint/style/noExcessiveLinesPerFile: public agent contract schemas stay together
import { z } from 'zod';
import { ActorRefSchema } from './actor.ts';
import { AgentHooksSchema } from './agent-hooks.ts';
import { AgentFallbackSchema } from './agent-model.ts';
import { AgentAutoModeOverrideSchema, AUTO_MODE_CONFIG_KEYS } from './auto-mode.ts';
import { CompactionConfigSchema } from './compaction.ts';
import { isForbiddenEvalLabConfigKey } from './eval-lab-base.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from './execution-profile.ts';
import { OrgIdSchema } from './org-machine.ts';
import { PresetIdSchema } from './preset-id.ts';
import { SandboxPolicySchema } from './sandbox-policy.ts';
import { WorkspaceRefSchema } from './workspace-ref.ts';

const COMPACTION_CONFIG_KEYS = ['compaction', 'compactionJson'] as const;
const OBSERVABILITY_CONFIG_KEYS = ['observability', 'observabilityJson'] as const;
const FALLBACK_CONFIG_KEYS = ['fallback', 'fallbackJson'] as const;
const ENGINE_CONFIG_KEYS = ['engine', 'engineJson'] as const;

export const AgentEngineSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('graph') }),
  z.object({
    kind: z.literal('harness'),
    driver: z.string().trim().min(1),
    model: z.string().trim().min(1).optional(),
    effort: z.string().trim().min(1).optional(),
    mode: z.string().trim().min(1).optional(),
    options: z.record(z.string(), z.unknown()).optional(),
  }),
]);
export type AgentEngineRef = z.infer<typeof AgentEngineSchema>;
export const AGENT_FALLBACK_CONFIG_KEY = 'fallbackJson';
const RAW_REQUEST_MODES = ['meta', 'full', 'off'] as const;

export const AGENT_MAX_CONCURRENT_RUNS_CONFIG_KEY = 'maxConcurrentRuns';
export const AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY = 'maxStopAttempts';
export const AGENT_SANDBOX_POLICY_CONFIG_KEY = 'sandboxPolicy';

export const AgentMaxConcurrentRunsSchema = z.number().int().positive();
export const AgentMaxStopAttemptsSchema = z.number().int().nonnegative();

export const AGENT_AVATAR_MODE_CONFIG_KEY = 'avatarMode';
export const AGENT_AVATAR_EMOJI_CONFIG_KEY = 'avatarEmoji';

export const AGENT_AVATAR_MODES = ['image', 'emoji', 'initials'] as const;
export const AGENT_AVATAR_EMOJIS = [
  'cyclops',
  'visor',
  'cat',
  'orbit',
  'capsule',
  'sleepy',
  'target',
  'bunny',
] as const;

export const AgentAvatarModeSchema = z.enum(AGENT_AVATAR_MODES);
export type AgentAvatarMode = z.infer<typeof AgentAvatarModeSchema>;

export const AgentAvatarEmojiSchema = z.enum(AGENT_AVATAR_EMOJIS);
export type AgentAvatarEmoji = z.infer<typeof AgentAvatarEmojiSchema>;

/** Pre-redesign mascot ids kept as read aliases so saved agents map onto the new roster. */
const LEGACY_AGENT_AVATAR_EMOJIS: Record<string, AgentAvatarEmoji> = {
  robot: 'cyclops',
  alien: 'orbit',
  ghost: 'sleepy',
  blob: 'capsule',
  owl: 'visor',
  jelly: 'target',
  fox: 'bunny',
  wisp: 'sleepy',
  sprout: 'bunny',
  moth: 'visor',
  squid: 'capsule',
  ufo: 'orbit',
};

export function normalizeAgentAvatarEmoji(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  return LEGACY_AGENT_AVATAR_EMOJIS[value] ?? value;
}

function validateForbiddenConfigKeys(config: Record<string, unknown>, ctx: z.RefinementCtx): void {
  for (const key of Object.keys(config)) {
    if (!isForbiddenEvalLabConfigKey(key)) {
      continue;
    }
    ctx.addIssue({
      code: 'custom',
      path: [key],
      message: 'forbidden eval lab config key',
    });
  }
}

function validateAvatarConfig(config: Record<string, unknown>, ctx: z.RefinementCtx): void {
  const avatarMode = config[AGENT_AVATAR_MODE_CONFIG_KEY];
  if (
    avatarMode !== undefined &&
    avatarMode !== null &&
    !AgentAvatarModeSchema.safeParse(avatarMode).success
  ) {
    ctx.addIssue({
      code: 'custom',
      path: [AGENT_AVATAR_MODE_CONFIG_KEY],
      message: `avatarMode must be one of: ${AGENT_AVATAR_MODES.join(', ')}`,
    });
  }
  const avatarEmoji = config[AGENT_AVATAR_EMOJI_CONFIG_KEY];
  if (
    avatarEmoji !== undefined &&
    avatarEmoji !== null &&
    !AgentAvatarEmojiSchema.safeParse(normalizeAgentAvatarEmoji(avatarEmoji)).success
  ) {
    ctx.addIssue({
      code: 'custom',
      path: [AGENT_AVATAR_EMOJI_CONFIG_KEY],
      message: `avatarEmoji must be one of: ${AGENT_AVATAR_EMOJIS.join(', ')}`,
    });
  }
}

function validateObservabilityConfig(config: Record<string, unknown>, ctx: z.RefinementCtx): void {
  for (const key of OBSERVABILITY_CONFIG_KEYS) {
    const raw = config[key];
    if (raw === undefined || raw === null) {
      continue;
    }
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `${key} must be an object`,
      });
      continue;
    }
    const rec = raw as Record<string, unknown>;
    if (rec.graphTrace !== undefined && typeof rec.graphTrace !== 'boolean') {
      ctx.addIssue({
        code: 'custom',
        path: [key, 'graphTrace'],
        message: 'graphTrace must be a boolean',
      });
    }
    if (
      rec.rawRequests !== undefined &&
      rec.rawRequests !== null &&
      !(RAW_REQUEST_MODES as readonly unknown[]).includes(rec.rawRequests)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: [key, 'rawRequests'],
        message: `rawRequests must be one of: ${RAW_REQUEST_MODES.join(', ')}`,
      });
    }
  }
}
function validateAutoModeConfig(config: Record<string, unknown>, ctx: z.RefinementCtx): void {
  for (const key of AUTO_MODE_CONFIG_KEYS) {
    const raw = config[key];
    if (raw === undefined || raw === null) {
      continue;
    }
    const result = AgentAutoModeOverrideSchema.safeParse(raw);
    if (result.success) {
      continue;
    }
    for (const issue of result.error.issues) {
      ctx.addIssue({
        code: 'custom',
        path: [key, ...issue.path],
        message: issue.message,
      });
    }
  }
}

function validateAgentConfig(config: Record<string, unknown>, ctx: z.RefinementCtx): void {
  validateForbiddenConfigKeys(config, ctx);
  validateAvatarConfig(config, ctx);
  validateObservabilityConfig(config, ctx);
  validateAutoModeConfig(config, ctx);
  for (const key of COMPACTION_CONFIG_KEYS) {
    const raw = config[key];
    if (raw === undefined || raw === null) {
      continue;
    }
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `${key} must be a compaction port ref object { name, spec }, got ${typeof raw}`,
      });
      continue;
    }
    const result = CompactionConfigSchema.safeParse(raw);
    if (result.success) {
      continue;
    }
    for (const issue of result.error.issues) {
      ctx.addIssue({
        code: 'custom',
        path: [key, ...issue.path],
        message: issue.message,
      });
    }
  }
  const maxConcurrentRuns = config[AGENT_MAX_CONCURRENT_RUNS_CONFIG_KEY];
  if (
    maxConcurrentRuns !== undefined &&
    maxConcurrentRuns !== null &&
    !AgentMaxConcurrentRunsSchema.safeParse(maxConcurrentRuns).success
  ) {
    ctx.addIssue({
      code: 'custom',
      path: [AGENT_MAX_CONCURRENT_RUNS_CONFIG_KEY],
      message: 'maxConcurrentRuns must be a positive integer or null',
    });
  }
  validateMaxStopAttemptsConfig(config, ctx);
  validateFallbackConfig(config, ctx);
  validateEngineConfig(config, ctx);
  validateSandboxPolicyConfig(config, ctx);
}

function validateMaxStopAttemptsConfig(
  config: Record<string, unknown>,
  ctx: z.RefinementCtx,
): void {
  const value = config[AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY];
  if (value === undefined || value === null) {
    return;
  }
  if (!AgentMaxStopAttemptsSchema.safeParse(value).success) {
    ctx.addIssue({
      code: 'custom',
      path: [AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY],
      message: 'maxStopAttempts must be a non-negative integer',
    });
  }
}

function validateSandboxPolicyConfig(config: Record<string, unknown>, ctx: z.RefinementCtx): void {
  const raw = config[AGENT_SANDBOX_POLICY_CONFIG_KEY];
  if (raw === undefined || raw === null) {
    return;
  }
  const result = SandboxPolicySchema.safeParse(raw);
  if (result.success) {
    return;
  }
  for (const issue of result.error.issues) {
    ctx.addIssue({
      code: 'custom',
      path: [AGENT_SANDBOX_POLICY_CONFIG_KEY, ...issue.path],
      message: issue.message,
    });
  }
}

function validateEngineConfig(config: Record<string, unknown>, ctx: z.RefinementCtx): void {
  for (const key of ENGINE_CONFIG_KEYS) {
    const raw = config[key];
    if (raw === undefined || raw === null) {
      continue;
    }
    const result = AgentEngineSchema.safeParse(raw);
    if (result.success) {
      continue;
    }
    for (const issue of result.error.issues) {
      ctx.addIssue({
        code: 'custom',
        path: [key, ...issue.path],
        message: issue.message,
      });
    }
  }
}

function validateFallbackConfig(config: Record<string, unknown>, ctx: z.RefinementCtx): void {
  for (const key of FALLBACK_CONFIG_KEYS) {
    const raw = config[key];
    if (raw === undefined || raw === null) {
      continue;
    }
    const result = AgentFallbackSchema.safeParse(raw);
    if (result.success) {
      continue;
    }
    for (const issue of result.error.issues) {
      ctx.addIssue({
        code: 'custom',
        path: [key, ...issue.path],
        message: issue.message,
      });
    }
  }
}

export const AgentConfigSchema = z.record(z.string(), z.unknown()).superRefine(validateAgentConfig);

export const AgentLevelSchema = z.enum(['top', 'delegate']);
export type AgentLevel = z.infer<typeof AgentLevelSchema>;

export const AgentStatusSchema = z.enum(['active', 'archived']);
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

export const AgentSourceLevelSchema = z.enum(['read', 'edit']);
export type AgentSourceLevel = z.infer<typeof AgentSourceLevelSchema>;

export const AgentPrimaryModelSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  effort: z.string().min(1).optional(),
});
export type AgentPrimaryModel = z.infer<typeof AgentPrimaryModelSchema>;

export const ToolExposureSchema = z.enum(['direct', 'deferred']);
export type ToolExposure = z.infer<typeof ToolExposureSchema>;

export const AgentExposureSchema = z.record(z.string(), ToolExposureSchema);
export type AgentExposure = z.infer<typeof AgentExposureSchema>;

export const AgentPublicSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  name: z.string().min(1),
  role: z.string().min(1),
  instructions: z.string(),
  /** Derived from the graph primary node; read-only projection, never persisted on the agent. */
  primaryModel: AgentPrimaryModelSchema.nullable(),
  budgetUsdDaily: z.number().finite().nonnegative().nullable(),
  selfAdministrationEnabled: z.boolean().default(false),
  level: AgentLevelSchema,
  parentId: z.string().uuid().nullable(),
  departmentId: z.string().uuid().nullable(),
  owner: ActorRefSchema.nullable(),
  executionProfileId: z.string().uuid().or(z.literal(LOCAL_EXECUTION_PROFILE_ID)).nullable(),
  status: AgentStatusSchema,
  sharedSourceIds: z.array(z.string()).default([]),
  sourceLevels: z.record(z.string(), AgentSourceLevelSchema).optional(),
  secretNames: z.array(z.string()).default([]),
  skills: z.array(z.string()),
  tools: z.array(z.string()).optional(),
  exposure: AgentExposureSchema.optional(),
  exposureDefault: ToolExposureSchema.optional(),
  mcpServers: z.array(z.string()),
  enabledPlugins: z.record(z.string(), z.boolean()),
  defaultModeId: z.string().nullable(),
  defaultWorkspaceRef: WorkspaceRefSchema.nullable(),
  config: z.record(z.string(), z.unknown()).optional(),
  hooks: AgentHooksSchema.default([]),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type AgentPublic = z.infer<typeof AgentPublicSchema>;

export const CreateAgentBodySchema = z.object({
  name: z.string().trim().min(1),
  ownerActorId: z.string().uuid().nullable().optional(),
  role: z.string().trim().min(1).default('Operator'),
  instructions: z.string().default(''),
  budgetUsdDaily: z.number().finite().nonnegative().nullable().optional(),
  selfAdministrationEnabled: z.boolean().optional(),
  level: AgentLevelSchema.optional(),
  parentId: z.string().uuid().nullable().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  executionProfileId: z
    .string()
    .uuid()
    .or(z.literal(LOCAL_EXECUTION_PROFILE_ID))
    .nullable()
    .optional(),
  status: AgentStatusSchema.optional(),
  sharedSourceIds: z.array(z.string()).optional(),
  sourceLevels: z.record(z.string(), AgentSourceLevelSchema).optional(),
  secretNames: z.array(z.string()).optional(),
  skills: z.array(z.string()).optional(),
  tools: z.array(z.string().trim().min(1)).optional(),
  exposure: AgentExposureSchema.optional(),
  exposureDefault: ToolExposureSchema.optional(),
  mcpServers: z.array(z.string()).optional(),
  enabledPlugins: z.record(z.string(), z.boolean()).optional(),
  defaultModeId: z.string().nullable().optional(),
  defaultWorkspaceRef: WorkspaceRefSchema.nullable().optional(),
  config: AgentConfigSchema.optional(),
  hooks: AgentHooksSchema.optional(),
});
export type CreateAgentBody = z.infer<typeof CreateAgentBodySchema>;

export const UpdateAgentBodySchema = CreateAgentBodySchema.partial().extend({
  role: z.string().trim().min(1).optional(),
  instructions: z.string().optional(),
  tools: z.array(z.string().trim().min(1)).nullable().optional(),
});
export type UpdateAgentBody = z.infer<typeof UpdateAgentBodySchema>;

export const AgentPresetBudgetSchema = z
  .object({
    maxSteps: z.number().int().positive().optional(),
    maxTokens: z.number().int().positive().optional(),
    deadlineMs: z.number().int().positive().optional(),
    policy: z.enum(['ask', 'error']).optional(),
  })
  .optional();

export const ListAgentsResponseSchema = z.object({
  items: z.array(AgentPublicSchema),
});
export type ListAgentsResponse = z.infer<typeof ListAgentsResponseSchema>;

export const CreateAgentFromPresetBodySchema = z.object({
  presetId: PresetIdSchema,
  name: z.string().trim().min(1).optional(),
  parentId: z.string().uuid().nullable().optional(),
});
export type CreateAgentFromPresetBody = z.infer<typeof CreateAgentFromPresetBodySchema>;
