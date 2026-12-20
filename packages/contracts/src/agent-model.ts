import { z } from 'zod';

const ModelRateLimitValueSchema = z.number().int().positive();

export const AgentModelRateLimitsSchema = z
  .object({
    rpm: ModelRateLimitValueSchema.optional(),
    rpd: ModelRateLimitValueSchema.optional(),
    tpm: ModelRateLimitValueSchema.optional(),
    tpd: ModelRateLimitValueSchema.optional(),
  })
  .strict();
export type AgentModelRateLimits = z.infer<typeof AgentModelRateLimitsSchema>;

export const AgentContextSettingsSchema = z
  .object({
    usageAnchor: z.boolean().optional(),
    lengthCutContinuations: z.number().int().nonnegative().optional(),
    spawnResultHeadChars: z.number().int().nonnegative().optional(),
    spawnResultTailChars: z.number().int().nonnegative().optional(),
  })
  .strict();
export type AgentContextSettings = z.infer<typeof AgentContextSettingsSchema>;

export const AgentGenerationSettingsSchema = z
  .object({
    temperature: z.number().refine(Number.isFinite, 'must be finite').optional(),
    topP: z.number().refine(Number.isFinite, 'must be finite').optional(),
    frequencyPenalty: z.number().refine(Number.isFinite, 'must be finite').optional(),
    presencePenalty: z.number().refine(Number.isFinite, 'must be finite').optional(),
    seed: z.number().int().optional(),
    maxTokens: z.number().int().positive().optional(),
    contextWindowTokens: z.number().int().positive().optional(),
    streamIdleTimeoutMs: z.number().int().positive().optional(),
    providerRetryAttempts: z.number().int().min(1).optional(),
    stallTimeoutMs: z.number().int().positive().optional(),
    stallMaxRestarts: z.number().int().min(0).max(5).optional(),
    structuredOutputRepairAttempts: z.number().int().min(0).max(5).optional(),
    modelLimits: AgentModelRateLimitsSchema.optional(),
    context: AgentContextSettingsSchema.optional(),
  })
  .strict();
export type AgentGenerationSettings = z.infer<typeof AgentGenerationSettingsSchema>;

export const AgentModelRefSchema = z
  .object({
    provider: z.string().trim().min(1),
    model: z.string().trim().min(1),
    effort: z.string().trim().min(1).optional(),
    generation: AgentGenerationSettingsSchema.optional(),
  })
  .strict();
export type AgentModelRef = z.infer<typeof AgentModelRefSchema>;
