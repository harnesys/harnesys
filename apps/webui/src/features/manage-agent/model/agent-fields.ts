// biome-ignore-all lint/style/noExcessiveLinesPerFile: agent form schema, mapping and draft serialization stay together
import {
  type ActorRef,
  type AgentAutoModeOverride,
  type AgentAvatarEmoji,
  AgentAvatarEmojiSchema,
  type AgentAvatarMode,
  AgentAvatarModeSchema,
  AUTO_MODE_PROMPT_MAX,
  type SandboxPolicy,
  type WorkspaceRef,
  WorkspaceRefSchema,
} from '@harnesys/contracts';
import type {
  AgentBudget,
  AgentGenerationSettings,
  AgentMode,
  ToolOutputSettings,
} from '@harnesys/studio-shared';
import type { AgentModelRef, PermissionMap } from 'harnesys';
import { z } from 'zod';
import { configuredAgentAvatarEmoji, configuredAgentAvatarMode } from '@/entities/agent';
import { guardRuleFieldsOf, guardRuleWireOf, type ToolGuardRule } from '@/shared/lib/tool-guards';
import { toolPermissionsOf } from '@/shared/lib/tool-policy';
import { compactGeneration, compactToolOutput } from './agent-config-compact';
import { generationSettingsOf } from './agent-generation-settings';
import { agentGuardsSchema } from './agent-guard-rules';
import { agentModesSchema, fieldsToMode, modeToFields } from './agent-mode-fields';
import { sandboxPolicyDraftOf, sandboxPolicyModeOf } from './agent-sandbox-policy';
import { pruneHarnessOptions } from './harness-engine';

const optionalAmount = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => value === '' || Number.isFinite(Number(value)), 'Must be a number')
  .transform((value) => (value === '' ? undefined : Number(value)));
const optionalPositiveInt = z
  .string()
  .transform((value) => value.trim())
  .refine(
    (value) => value === '' || (Number.isFinite(Number(value)) && Number(value) >= 1),
    'Must be a positive number',
  )
  .transform((value) => (value === '' ? undefined : Math.floor(Number(value))));
const optionalNonNegativeInt = z
  .string()
  .transform((value) => value.trim())
  .refine(
    (value) => value === '' || (Number.isFinite(Number(value)) && Number(value) >= 0),
    'Must be zero or a positive number',
  )
  .transform((value) => (value === '' ? undefined : Math.floor(Number(value))));
export const agentFieldsSchema = z.object({
  name: z.string().trim().min(1, 'Name required'),
  ownerActorId: z.string().nullable().optional(),
  role: z.string(),
  instructions: z.string(),
  modelId: z.string().nullable(),
  effort: z.string().nullable(),
  temperature: optionalAmount,
  topP: optionalAmount,
  frequencyPenalty: optionalAmount,
  presencePenalty: optionalAmount,
  seed: optionalAmount,
  maxTokens: optionalAmount,
  contextWindowTokens: optionalAmount,
  streamIdleTimeoutMs: optionalPositiveInt,
  providerRetryAttempts: optionalPositiveInt,
  maxConcurrentRuns: optionalPositiveInt,
  modelLimitRpm: optionalPositiveInt,
  modelLimitRpd: optionalPositiveInt,
  modelLimitTpm: optionalPositiveInt,
  modelLimitTpd: optionalPositiveInt,
  ctxUsageAnchor: z.boolean(),
  ctxLengthCutContinuations: optionalNonNegativeInt,
  ctxSpawnHeadChars: optionalNonNegativeInt,
  ctxSpawnTailChars: optionalNonNegativeInt,
  toolOutputMaxChars: optionalPositiveInt,
  toolOutputHeadChars: optionalPositiveInt,
  toolOutputTailChars: optionalPositiveInt,
  toolOutputRedactSecrets: z.boolean(),
  budgetMaxSteps: optionalPositiveInt,
  budgetMaxTokens: optionalPositiveInt,
  budgetDeadlineSec: optionalPositiveInt,
  budgetUsdDaily: optionalAmount,
  selfAdministrationEnabled: z.boolean(),
  budgetPolicy: z.enum(['ask', 'error']),
  budgetWarnAtSteps: optionalNonNegativeInt,
  budgetCloseOnExhaustion: z.boolean(),
  budgetExtendPercent: optionalPositiveInt,
  departmentId: z.string().nullable(),
  defaultModeId: z.string().nullable(),
  defaultWorkspaceRef: WorkspaceRefSchema.nullable(),
  executionProfileId: z.string().nullable(),
  sandboxPolicyMode: z.enum(['inherit', 'off', 'os']).default('inherit'),
  modes: agentModesSchema,
  permissions: z
    .record(z.string(), z.enum(['allow', 'ask', 'deny']))
    .nullable()
    .optional(),
  guards: agentGuardsSchema,
  color: z.string().nullable().optional(),
  avatar: z.string().nullable().optional(),
  avatarMode: AgentAvatarModeSchema,
  avatarEmoji: AgentAvatarEmojiSchema,
  fallbackModels: z.array(
    z.object({
      provider: z.string().trim().min(1),
      model: z.string().trim().min(1),
    }),
  ),
  memoryPolicy: z.record(z.string(), z.unknown()).nullable().optional(),
  autoModeEnabled: z.enum(['inherit', 'on', 'off']).default('inherit'),
  autoModeModelId: z.string().default(''),
  autoModePrompt: z.string().max(AUTO_MODE_PROMPT_MAX).default(''),
  engineKind: z.enum(['graph', 'harness']),
  engineDriver: z.string(),
  engineModel: z.string(),
  engineEffort: z.string(),
  engineMode: z.string(),
  engineOptions: z.record(z.string(), z.unknown()),
});
export type AgentFieldsInput = z.input<typeof agentFieldsSchema>;
export type AgentFieldsOutput = z.output<typeof agentFieldsSchema>;
export type AgentGenerationField =
  | 'temperature'
  | 'topP'
  | 'frequencyPenalty'
  | 'presencePenalty'
  | 'seed'
  | 'maxTokens'
  | 'contextWindowTokens';
export function emptyAgentFields(): AgentFieldsInput {
  return {
    name: '',
    ownerActorId: undefined,
    role: 'Operator',
    instructions: '',
    modelId: null,
    effort: null,
    temperature: '',
    topP: '',
    frequencyPenalty: '',
    presencePenalty: '',
    seed: '',
    maxTokens: '',
    contextWindowTokens: '',
    streamIdleTimeoutMs: '',
    providerRetryAttempts: '',
    maxConcurrentRuns: '',
    modelLimitRpm: '',
    modelLimitRpd: '',
    modelLimitTpm: '',
    modelLimitTpd: '',
    ctxUsageAnchor: true,
    ctxLengthCutContinuations: '',
    ctxSpawnHeadChars: '',
    ctxSpawnTailChars: '',
    toolOutputMaxChars: '',
    toolOutputHeadChars: '',
    toolOutputTailChars: '',
    toolOutputRedactSecrets: false,
    budgetMaxSteps: '',
    budgetMaxTokens: '',
    budgetDeadlineSec: '',
    budgetUsdDaily: '',
    selfAdministrationEnabled: false,
    budgetPolicy: 'ask',
    budgetWarnAtSteps: '',
    budgetCloseOnExhaustion: false,
    budgetExtendPercent: '',
    departmentId: null,
    defaultModeId: null,
    defaultWorkspaceRef: null,
    executionProfileId: null,
    sandboxPolicyMode: 'inherit',
    modes: [],
    permissions: null,
    guards: [],
    color: null,
    avatar: null,
    avatarMode: 'initials',
    avatarEmoji: 'cyclops',
    fallbackModels: [],
    memoryPolicy: null,
    autoModeEnabled: 'inherit',
    autoModeModelId: '',
    autoModePrompt: '',
    engineKind: 'graph',
    engineDriver: 'opencode',
    engineModel: '',
    engineEffort: '',
    engineMode: '',
    engineOptions: {},
  };
}
interface HarnessEngineSource {
  kind: string;
  driver?: string;
  model?: string;
  effort?: string;
  mode?: string;
  options?: Record<string, unknown>;
}

function harnessEngineFieldsFrom(engine: HarnessEngineSource | null | undefined) {
  return {
    engineKind: engine?.kind === 'harness' ? ('harness' as const) : ('graph' as const),
    engineDriver: engine?.driver ?? 'opencode',
    engineModel: engine?.model ?? '',
    engineEffort: engine?.effort ?? '',
    engineMode: engine?.mode ?? '',
    engineOptions: { ...(engine?.options ?? {}) },
  };
}

export function agentFieldsFrom(agent: {
  id?: string;
  name: string;
  owner?: ActorRef | null;
  role: string;
  instructions: string;
  generation?: AgentGenerationSettings | null;
  fallbackModels?: AgentModelRef[];
  toolOutput?: ToolOutputSettings | null;
  budget?: AgentBudget | null;
  budgetUsdDaily?: number | null;
  selfAdministrationEnabled?: boolean;
  defaultModeId?: string | null;
  defaultWorkspaceRef?: WorkspaceRef | null;
  executionProfileId?: string | null;
  sandboxPolicy?: SandboxPolicy | null;
  departmentId?: string | null;
  modes?: AgentMode[];
  permissions?: PermissionMap | null;
  guards?: ToolGuardRule[] | null;
  color?: string | null;
  avatar?: string | null;
  avatarMode?: string | null;
  avatarEmoji?: string | null;
  memoryPolicy?: Record<string, unknown> | null;
  autoMode?: AgentAutoModeOverride | null;
  maxConcurrentRuns?: number | null;
  engine?: HarnessEngineSource | null;
}): AgentFieldsInput {
  return {
    name: agent.name,
    ownerActorId: agent.owner?.id ?? (agent.id ? null : undefined),
    role: agent.role,
    instructions: agent.instructions,
    modelId: null,
    effort: null,
    departmentId: agent.departmentId ?? null,
    defaultModeId: agent.defaultModeId ?? null,
    defaultWorkspaceRef: agent.defaultWorkspaceRef ?? null,
    executionProfileId: agent.executionProfileId ?? null,
    sandboxPolicyMode: sandboxPolicyModeOf(agent.sandboxPolicy),
    modes: (agent.modes ?? []).map(modeToFields),
    permissions: agent.permissions ? toolPermissionsOf(agent.permissions) : null,
    guards: (agent.guards ?? []).map(guardRuleFieldsOf),
    color: agent.color ?? null,
    avatar: agent.avatar ?? null,
    avatarMode: configuredAgentAvatarMode({
      avatar: agent.avatar ?? null,
      avatarMode: agent.avatarMode ?? null,
    }),
    avatarEmoji: configuredAgentAvatarEmoji(agent.avatarEmoji ?? null),
    fallbackModels: (agent.fallbackModels ?? []).map((ref) => ({
      provider: ref.provider,
      model: ref.model,
    })),
    memoryPolicy: agent.memoryPolicy ?? null,
    autoModeEnabled: autoModeModeOf(agent.autoMode?.enabled),
    autoModeModelId: agent.autoMode?.modelId ?? '',
    autoModePrompt: agent.autoMode?.prompt ?? '',
    ...harnessEngineFieldsFrom(agent.engine),
    temperature: '',
    topP: '',
    frequencyPenalty: '',
    presencePenalty: '',
    seed: '',
    maxTokens: '',
    contextWindowTokens: '',
    streamIdleTimeoutMs: stringify(agent.generation?.streamIdleTimeoutMs),
    providerRetryAttempts: stringify(agent.generation?.providerRetryAttempts),
    maxConcurrentRuns: stringify(agent.maxConcurrentRuns ?? undefined),
    modelLimitRpm: stringify(agent.generation?.modelLimits?.rpm),
    modelLimitRpd: stringify(agent.generation?.modelLimits?.rpd),
    modelLimitTpm: stringify(agent.generation?.modelLimits?.tpm),
    modelLimitTpd: stringify(agent.generation?.modelLimits?.tpd),
    ctxUsageAnchor: agent.generation?.context?.usageAnchor ?? true,
    ctxLengthCutContinuations: stringify(agent.generation?.context?.lengthCutContinuations),
    ctxSpawnHeadChars: stringify(agent.generation?.context?.spawnResultHeadChars),
    ctxSpawnTailChars: stringify(agent.generation?.context?.spawnResultTailChars),
    toolOutputMaxChars: stringify(agent.toolOutput?.maxChars),
    toolOutputHeadChars: stringify(agent.toolOutput?.headChars),
    toolOutputTailChars: stringify(agent.toolOutput?.tailChars),
    toolOutputRedactSecrets: agent.toolOutput?.redactSecrets === true,
    budgetMaxSteps: stringify(agent.budget?.maxSteps),
    budgetMaxTokens: stringify(agent.budget?.maxTokens),
    budgetDeadlineSec:
      agent.budget?.deadlineMs !== undefined
        ? stringify(Math.round(agent.budget.deadlineMs / 1000))
        : '',
    budgetUsdDaily: stringify(agent.budgetUsdDaily ?? undefined),
    selfAdministrationEnabled: agent.selfAdministrationEnabled === true,
    budgetPolicy: agent.budget?.policy ?? 'ask',
    budgetWarnAtSteps: stringify(agent.budget?.warnAtSteps ?? 3),
    budgetCloseOnExhaustion: agent.budget?.closeOnExhaustion ?? false,
    budgetExtendPercent: stringify(agent.budget?.extendDefaultPct ?? 25),
  };
}
interface HarnessEngineDraft {
  kind: 'harness';
  driver: string;
  model?: string;
  effort?: string;
  mode?: string;
  options?: Record<string, unknown>;
}

function harnessEngineDraftOf(values: AgentFieldsOutput): HarnessEngineDraft | null {
  if (values.engineKind !== 'harness') {
    return null;
  }
  const model = values.engineModel.trim();
  const effort = values.engineEffort.trim();
  const mode = values.engineMode.trim();
  const options = pruneHarnessOptions(values.engineOptions);
  return {
    kind: 'harness',
    driver: values.engineDriver.trim() || 'opencode',
    ...(model === '' ? {} : { model }),
    ...(effort === '' ? {} : { effort }),
    ...(mode === '' ? {} : { mode }),
    ...(options === undefined ? {} : { options }),
  };
}

export function toAgentDraft(values: AgentFieldsOutput): {
  name: string;
  ownerActorId?: string | null;
  role: string;
  instructions: string;
  generation: AgentGenerationSettings | null;
  fallbackModels: AgentModelRef[];
  toolOutput: ToolOutputSettings | null;
  budget: AgentBudget | null;
  budgetUsdDaily: number | null;
  selfAdministrationEnabled: boolean;
  departmentId: string | null;
  defaultModeId: string | null;
  defaultWorkspaceRef: WorkspaceRef | null;
  executionProfileId: string | null;
  sandboxPolicy: SandboxPolicy | null;
  modes: AgentMode[];
  permissions: PermissionMap | null;
  guards: ToolGuardRule[];
  color: string | null;
  avatar: string | null;
  avatarMode: AgentAvatarMode;
  avatarEmoji: AgentAvatarEmoji;
  memoryPolicy: Record<string, unknown> | null;
  autoMode: AgentAutoModeOverride | null;
  maxConcurrentRuns: number | null;
  engine: { kind: 'graph' } | HarnessEngineDraft | null;
} {
  const generation = compactGeneration(generationSettingsOf(values));
  const limits = {
    maxSteps: values.budgetMaxSteps,
    maxTokens: values.budgetMaxTokens,
    deadlineMs:
      values.budgetDeadlineSec !== undefined ? values.budgetDeadlineSec * 1000 : undefined,
  };
  const hasLimit =
    limits.maxSteps !== undefined ||
    limits.maxTokens !== undefined ||
    limits.deadlineMs !== undefined;
  const budget = hasLimit
    ? {
        ...(limits.maxSteps !== undefined ? { maxSteps: limits.maxSteps } : {}),
        ...(limits.maxTokens !== undefined ? { maxTokens: limits.maxTokens } : {}),
        ...(limits.deadlineMs !== undefined ? { deadlineMs: limits.deadlineMs } : {}),
        policy: values.budgetPolicy,
        ...(values.budgetWarnAtSteps !== undefined
          ? { warnAtSteps: values.budgetWarnAtSteps }
          : {}),
        ...(values.budgetCloseOnExhaustion ? { closeOnExhaustion: true } : {}),
        ...(values.budgetExtendPercent !== undefined
          ? { extendDefaultPct: values.budgetExtendPercent }
          : {}),
      }
    : null;
  return {
    name: values.name,
    ownerActorId: values.ownerActorId,
    role: values.role,
    instructions: values.instructions,
    defaultModeId: values.defaultModeId,
    defaultWorkspaceRef: values.defaultWorkspaceRef,
    executionProfileId: values.executionProfileId,
    sandboxPolicy: sandboxPolicyDraftOf(values.sandboxPolicyMode),
    modes: values.modes.map(fieldsToMode),
    generation,
    fallbackModels: values.fallbackModels,
    toolOutput: compactToolOutput({
      maxChars: values.toolOutputMaxChars,
      headChars: values.toolOutputHeadChars,
      tailChars: values.toolOutputTailChars,
      ...(values.toolOutputRedactSecrets ? { redactSecrets: true } : {}),
    }),
    budget,
    budgetUsdDaily: values.budgetUsdDaily ?? null,
    selfAdministrationEnabled: values.selfAdministrationEnabled,
    departmentId: values.departmentId,
    permissions: values.permissions ? toolPermissionsOf(values.permissions) : null,
    guards: values.guards.map(guardRuleWireOf),
    color: values.color ?? null,
    avatar: values.avatar ?? null,
    avatarMode: values.avatarMode,
    avatarEmoji: values.avatarEmoji,
    memoryPolicy: values.memoryPolicy ?? null,
    autoMode: autoModeOverrideOf(values),
    maxConcurrentRuns: values.maxConcurrentRuns ?? null,
    engine: harnessEngineDraftOf(values),
  };
}

function autoModeOverrideOf(values: AgentFieldsOutput): AgentAutoModeOverride | null {
  const override: AgentAutoModeOverride = {
    ...(values.autoModeEnabled === 'inherit' ? {} : { enabled: values.autoModeEnabled === 'on' }),
    ...(values.autoModeModelId.trim() === '' ? {} : { modelId: values.autoModeModelId.trim() }),
    ...(values.autoModePrompt.trim() === '' ? {} : { prompt: values.autoModePrompt }),
  };
  return Object.keys(override).length === 0 ? null : override;
}
function autoModeModeOf(enabled: boolean | undefined): 'inherit' | 'on' | 'off' {
  if (enabled === undefined) {
    return 'inherit';
  }
  return enabled ? 'on' : 'off';
}
function stringify(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}
