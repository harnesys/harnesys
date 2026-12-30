import { z } from 'zod';

/** Model kinds that can judge a pending permission request. */
export const AUTO_MODE_MODEL_KINDS = ['decision', 'chat'] as const;
export type AutoModeModelKind = (typeof AUTO_MODE_MODEL_KINDS)[number];

export const AUTO_MODE_VERDICTS = ['allow', 'ask', 'deny'] as const;
export const AutoModeVerdictSchema = z.enum(AUTO_MODE_VERDICTS);
export type AutoModeVerdict = z.infer<typeof AutoModeVerdictSchema>;

export const AUTO_MODE_PROMPT_MAX = 8000;

/**
 * Built-in classifier policy. The organization setting may replace it and an
 * agent may replace the organization policy; the verdict contract stays fixed.
 */
export const DEFAULT_AUTO_MODE_PROMPT = [
  'You review pending tool permission requests from an AI agent.',
  'Pick exactly one verdict: allow, ask, or deny.',
  'Allow routine, reversible actions that stay inside the workspace and clearly serve the task.',
  'Ask when uncertain, when the action touches credentials or sensitive files, or when its side effects were not clearly authorized by the user.',
  'Deny clearly irreversible or dangerous actions: reading or exfiltrating secrets, deleting data that cannot be recovered, force-pushing or rewriting git history, deploying to production, or disabling safety controls.',
  'When unsure, prefer ask over allow.',
].join(' ');

export const AUTO_MODE_CRITERIA = {
  allow: 'routine, reversible, clearly authorized action scoped to the workspace',
  ask: 'uncertain, sensitive, or not clearly authorized; a person should decide',
  deny: 'irreversible or dangerous action such as secret exfiltration, destructive deletion, history rewrite, production deployment, or disabling safety controls',
} as const;

const AutoModeSettingsShape = {
  enabled: z.boolean(),
  modelId: z.string(),
  prompt: z.string().max(AUTO_MODE_PROMPT_MAX),
};

export const AutoModeSettingsSchema = z.object({
  enabled: AutoModeSettingsShape.enabled.default(false),
  modelId: AutoModeSettingsShape.modelId.default(''),
  prompt: AutoModeSettingsShape.prompt.default(''),
});
export type AutoModeSettings = z.infer<typeof AutoModeSettingsSchema>;

export const DEFAULT_AUTO_MODE_SETTINGS: AutoModeSettings = AutoModeSettingsSchema.parse({});

export const AutoModeSettingsPatchSchema = z.object(AutoModeSettingsShape).partial();
export type AutoModeSettingsPatch = z.infer<typeof AutoModeSettingsPatchSchema>;

/**
 * Agent-level overrides. Omitted fields inherit the organization setting;
 * empty modelId and empty prompt also inherit so an agent can be reset in the UI.
 */
export const AgentAutoModeOverrideSchema = z
  .object({
    enabled: z.boolean().optional(),
    modelId: z.string().optional(),
    prompt: z.string().max(AUTO_MODE_PROMPT_MAX).optional(),
  })
  .strict();
export type AgentAutoModeOverride = z.infer<typeof AgentAutoModeOverrideSchema>;

export const AUTO_MODE_CONFIG_KEYS = ['autoModeJson', 'autoMode'] as const;

export interface EffectiveAutoModeSettings {
  enabled: boolean;
  modelId: string;
  prompt: string;
}
