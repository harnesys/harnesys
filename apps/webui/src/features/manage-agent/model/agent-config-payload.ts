import { AGENT_SANDBOX_POLICY_CONFIG_KEY, type SandboxPolicy } from '@harnesys/contracts';
import type { PackAssignment } from '@harnesys/studio-shared';
import type { AgentCapabilitiesPatch, AgentDraft } from '@/entities/agent';
import type { ToolGuardRule } from '@/shared/lib/tool-guards';

const CAPABILITIES_CONFIG_KEYS = ['capabilitiesJson', 'packs', 'capabilities'] as const;

export function mergeAgentConfigFromDraft(
  existing: Record<string, unknown> | undefined,
  draft: AgentDraft,
): Record<string, unknown> {
  const config: Record<string, unknown> = { ...(existing ?? {}) };
  if (draft.generation !== undefined) {
    config.generation = draft.generation;
  }
  if (draft.fallbackModels !== undefined) {
    if (draft.fallbackModels.length === 0) {
      delete config.fallbackJson;
    } else {
      config.fallbackJson = draft.fallbackModels;
    }
  }
  if (draft.toolOutput !== undefined) {
    config.toolOutput = draft.toolOutput;
  }
  if (draft.budget !== undefined) {
    config.budgetJson = draft.budget;
  }
  if (draft.memoryPolicy !== undefined) {
    config.memoryPolicyJson = draft.memoryPolicy;
  }
  if (draft.autoMode !== undefined) {
    if (draft.autoMode === null || Object.keys(draft.autoMode).length === 0) {
      delete config.autoModeJson;
    } else {
      config.autoModeJson = draft.autoMode;
    }
  }
  if (draft.compaction !== undefined) {
    config.compactionJson = draft.compaction;
  }
  if (draft.graph !== undefined) {
    config.graphJson = draft.graph;
  }
  if (draft.engine !== undefined) {
    if (draft.engine === null || draft.engine.kind === 'graph') {
      delete config.engineJson;
    } else {
      config.engineJson = draft.engine;
    }
  }
  if (draft.capabilities !== undefined) {
    writeCapabilities(config, existing, draft.capabilities);
  }
  if (draft.permissions !== undefined) {
    config.permissionsJson = draft.permissions ?? undefined;
  }
  writeGuardRules(config, draft.guards);
  if (draft.color !== undefined) {
    config.color = draft.color ?? undefined;
  }
  if (draft.avatar !== undefined) {
    config.avatar = draft.avatar ?? undefined;
  }
  if (draft.avatarMode !== undefined) {
    config.avatarMode = draft.avatarMode ?? undefined;
  }
  if (draft.avatarEmoji !== undefined) {
    config.avatarEmoji = draft.avatarEmoji ?? undefined;
  }
  if (draft.modes !== undefined) {
    config.modesJson = draft.modes;
  }
  if (draft.maxConcurrentRuns !== undefined) {
    config.maxConcurrentRuns = draft.maxConcurrentRuns;
  }
  writeSandboxPolicy(config, draft.sandboxPolicy);
  return stripUndefined(config);
}

function writeGuardRules(
  config: Record<string, unknown>,
  guards: readonly ToolGuardRule[] | undefined,
): void {
  if (guards === undefined) {
    return;
  }
  if (guards.length === 0) {
    delete config.guardsJson;
  } else {
    config.guardsJson = guards;
  }
  delete config.guards;
}

function writeSandboxPolicy(
  config: Record<string, unknown>,
  policy: SandboxPolicy | null | undefined,
): void {
  if (policy === undefined) {
    return;
  }
  if (policy === null) {
    delete config[AGENT_SANDBOX_POLICY_CONFIG_KEY];
    return;
  }
  config[AGENT_SANDBOX_POLICY_CONFIG_KEY] = policy;
}

export function applyCapabilitiesToConfig(
  config: Record<string, unknown>,
  existing: Record<string, unknown> | undefined,
  capabilities: AgentCapabilitiesPatch | undefined,
): void {
  if (capabilities?.capabilities !== undefined) {
    writeCapabilities(
      config,
      existing,
      capabilities.capabilities,
      capabilities.capabilitiesTouched,
    );
  }
  if (capabilities?.compaction !== undefined) {
    config.compactionJson = capabilities.compaction;
  }
}

export function writeCapabilities(
  config: Record<string, unknown>,
  existing: Record<string, unknown> | undefined,
  capabilities: Record<string, PackAssignment | null>,
  touched?: boolean,
): void {
  if (touched === false) {
    return;
  }
  if (touched !== true && !isAuthoritativeCapabilities(existing, capabilities)) {
    return;
  }
  config.capabilitiesJson = capabilities;
  config.capabilitiesExplicit = true;
}

function isAuthoritativeCapabilities(
  existing: Record<string, unknown> | undefined,
  capabilities: Record<string, PackAssignment | null>,
): boolean {
  if (Object.keys(capabilities).length > 0) {
    return true;
  }
  if (existing?.capabilitiesExplicit === true) {
    return true;
  }
  const declared = declaredPackMap(existing);
  return declared !== undefined && Object.keys(declared).length > 0;
}

function declaredPackMap(
  config: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (config === undefined) {
    return undefined;
  }
  for (const key of CAPABILITIES_CONFIG_KEYS) {
    const value = config[key];
    if (value === undefined || value === null) {
      continue;
    }
    return typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  }
  return undefined;
}

function stripUndefined(config: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}
