import {
  AGENT_SANDBOX_POLICY_CONFIG_KEY,
  type AgentAutoModeOverride,
  AgentAutoModeOverrideSchema,
  type AgentEngineRef,
  AgentEngineSchema,
  type AgentPublic,
  type AgentSourceLevel,
  type SandboxPolicy,
  SandboxPolicySchema,
} from '@harnesys/contracts';
import {
  type AgentBudget,
  type AgentGenerationSettings,
  type AgentGraph,
  type AgentGraphLayout,
  type AgentMode,
  type AgentRecord,
  DEFAULT_MODE_ID,
  defaultAgentCompaction,
  isModeId,
  type PackAssignment,
  type PortRef,
  type ToolOutputSettings,
} from '@harnesys/studio-shared';
import type { AgentModelRef, Edge, Node, PermissionMap } from 'harnesys';
import { guardRulesFromConfig } from '@/shared/lib/tool-guards';
import { toolPermissionsOf } from '@/shared/lib/tool-policy';
import {
  type Agent,
  configuredAgentAvatarEmoji,
  configuredAgentAvatarMode,
  initialsFromName,
} from './agent';
import { primaryModelOfGraph } from './agent-primary';

export function toClientAgent(record: AgentRecord): Agent {
  const graph = record.graph ?? { nodes: {}, edges: [] };
  const primaryModel = primaryModelOfGraph(graph);
  return {
    id: record.id,
    orgId: record.projectId,
    parentId: record.parentId ?? null,
    departmentId: null,
    owner: null,
    name: record.name,
    primaryModel,
    role: record.role,
    instructions: record.instructions,
    generation: record.generation ?? null,
    fallbackModels: [],
    toolOutput: record.toolOutput ?? null,
    budget: record.budget ?? null,
    budgetUsdDaily: null,
    selfAdministrationEnabled: false,
    memoryPolicy: record.memoryPolicy ?? null,
    compaction: parseCompaction(record.compaction),
    autoMode: null,
    skills: record.skills ?? [],
    mcpServers: record.mcpServers ?? [],
    graph,
    engine: null,
    capabilities: record.capabilities ?? {},
    permissions: record.permissions ?? null,
    sharedSourceIds: [],
    sourceLevels: {},
    color: record.color ?? null,
    avatar: record.avatar ?? null,
    avatarMode: configuredAgentAvatarMode({
      avatar: record.avatar ?? null,
      avatarMode: record.avatarMode ?? null,
    }),
    avatarEmoji: configuredAgentAvatarEmoji(record.avatarEmoji ?? null),
    hooks: record.hooks ?? [],
    enabledPlugins: record.enabledPlugins ?? {},
    defaultModeId: record.defaultModeId ?? null,
    defaultWorkspaceRef: null,
    executionProfileId: null,
    modes: parseModes(record.modes),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    status: 'idle',
    initials: initialsFromName(record.name),
    currentTask: primaryModel ? 'Ready.' : 'Set a graph model to chat.',
    lastActiveAt: new Date().toISOString(),
  };
}

export function toClientAgentFromPublic(record: AgentPublic): Agent {
  const config = record.config ?? {};
  const capabilities = capabilityStateOf(config);
  const guards = guardRulesFromConfig(config);
  const avatar = typeof config.avatar === 'string' ? config.avatar : null;
  return {
    id: record.id,
    orgId: record.orgId,
    parentId: record.parentId,
    departmentId: record.departmentId ?? null,
    owner: record.owner,
    name: record.name,
    primaryModel: record.primaryModel,
    role: record.role,
    instructions: record.instructions,
    generation: asObject(config.generation) as AgentGenerationSettings | null,
    fallbackModels: parseFallbackModels(config.fallbackJson ?? config.fallback),
    toolOutput: asObject(config.toolOutput) as ToolOutputSettings | null,
    budget: asObject(config.budgetJson) as AgentBudget | null,
    budgetUsdDaily: record.budgetUsdDaily ?? null,
    selfAdministrationEnabled: record.selfAdministrationEnabled === true,
    memoryPolicy: asObject(config.memoryPolicyJson),
    compaction: parseCompaction(config.compactionJson),
    autoMode: parseAutoMode(config.autoModeJson ?? config.autoMode),
    skills: record.skills ?? [],
    mcpServers: record.mcpServers ?? [],
    ...(record.tools !== undefined ? { tools: record.tools } : {}),
    graph: parseGraph(config.graphJson),
    engine: parseEngine(config.engineJson ?? config.engine),
    capabilities: capabilities.value,
    capabilitiesExplicit: capabilities.explicit,
    capabilitiesDefaulted: capabilities.defaulted,
    permissions: parsePermissions(config.permissionsJson),
    ...(guards.length > 0 ? { guards } : {}),
    sharedSourceIds: record.sharedSourceIds ?? [],
    sourceLevels: sanitizeLevels(record.sourceLevels),
    color: typeof config.color === 'string' ? config.color : null,
    avatar,
    avatarMode: configuredAgentAvatarMode({
      avatar,
      avatarMode: typeof config.avatarMode === 'string' ? config.avatarMode : null,
    }),
    avatarEmoji: configuredAgentAvatarEmoji(config.avatarEmoji),
    hooks: record.hooks ?? [],
    enabledPlugins: record.enabledPlugins ?? {},
    defaultModeId: record.defaultModeId,
    defaultWorkspaceRef: record.defaultWorkspaceRef ?? null,
    executionProfileId: record.executionProfileId ?? null,
    sandboxPolicy: parseSandboxPolicyConfig(config[AGENT_SANDBOX_POLICY_CONFIG_KEY]),
    modes: parseModes(config.modesJson),
    ...(typeof config.maxConcurrentRuns === 'number'
      ? { maxConcurrentRuns: config.maxConcurrentRuns }
      : {}),
    ...(graphTraceFromConfig(config) ? { graphTrace: true } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    status: 'idle',
    initials: initialsFromName(record.name),
    currentTask: record.primaryModel ? 'Ready.' : 'Set a graph model to chat.',
    lastActiveAt: new Date().toISOString(),
  };
}

function graphTraceFromConfig(config: Record<string, unknown>): boolean {
  const raw =
    config.observabilityJson !== undefined ? config.observabilityJson : config.observability;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return false;
  }
  return (raw as Record<string, unknown>).graphTrace === true;
}

function parseSandboxPolicyConfig(value: unknown): SandboxPolicy | null {
  if (value === undefined || value === null) {
    return null;
  }
  const parsed = SandboxPolicySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function parseEngine(value: unknown): AgentEngineRef | null {
  const parsed = AgentEngineSchema.safeParse(value);
  if (!parsed.success || parsed.data.kind !== 'harness') {
    return null;
  }
  return parsed.data;
}

function parseModes(modes: unknown): AgentMode[] {
  if (!Array.isArray(modes)) {
    return [];
  }
  return modes.filter(
    (mode): mode is AgentMode =>
      isModeId(mode?.id) &&
      mode.id !== DEFAULT_MODE_ID &&
      typeof mode?.name === 'string' &&
      mode.name.trim() !== '',
  );
}

function parseAutoMode(value: unknown): AgentAutoModeOverride | null {
  const parsed = AgentAutoModeOverrideSchema.safeParse(value);
  return parsed.success && Object.keys(parsed.data).length > 0 ? parsed.data : null;
}

function parseCompaction(value: unknown): PortRef {
  const parsed = asObject(value);
  return parsed ? (parsed as PortRef) : defaultAgentCompaction();
}

function parseGraph(value: unknown): AgentGraph {
  const parsed = asObject(value);
  if (!parsed) {
    return { nodes: {}, edges: [] };
  }
  const nodes = (asObject(parsed.nodes) ?? {}) as Record<string, Node>;
  const edges = (Array.isArray(parsed.edges) ? parsed.edges : []) as Edge[];
  const layout = asObject(parsed.layout) as AgentGraphLayout | null;
  const primary = typeof parsed.primary === 'string' ? parsed.primary : undefined;
  return {
    nodes,
    edges,
    ...(layout ? { layout } : {}),
    ...(primary !== undefined ? { primary } : {}),
    ...(parsed.toolPolicy === 'explicit' ? { toolPolicy: 'explicit' as const } : {}),
  };
}

function parseCapabilities(value: unknown): Record<string, PackAssignment | null> {
  const parsed = asObject(value);
  if (!parsed) {
    return {};
  }
  return parsed as Record<string, PackAssignment | null>;
}

interface CapabilityState {
  value: Record<string, PackAssignment | null>;
  explicit: boolean;
  defaulted: boolean;
}

function capabilityStateOf(config: Record<string, unknown>): CapabilityState {
  const raw = rawPackValue(config);
  const explicit = config.capabilitiesExplicit === true;
  const value = parseCapabilities(raw);
  const defaulted = !explicit && defaultsToLegacyPacks(raw);
  return { value, explicit, defaulted };
}

function rawPackValue(config: Record<string, unknown>): unknown {
  for (const key of ['capabilitiesJson', 'packs', 'capabilities']) {
    const value = config[key];
    if (value !== undefined && value !== null) {
      return value;
    }
  }
  return undefined;
}

function defaultsToLegacyPacks(raw: unknown): boolean {
  if (raw === undefined) {
    return true;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return false;
  }
  return Object.values(raw).every((value) => value === null || value === false);
}

function parseFallbackModels(value: unknown): AgentModelRef[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: AgentModelRef[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const rec = entry as { provider?: unknown; model?: unknown };
    if (typeof rec.provider !== 'string' || !rec.provider.trim()) {
      continue;
    }
    if (typeof rec.model !== 'string' || !rec.model.trim()) {
      continue;
    }
    out.push({ provider: rec.provider.trim(), model: rec.model.trim() });
  }
  return out;
}

function parsePermissions(value: unknown): PermissionMap | null {
  const parsed = asObject(value);
  if (!parsed) {
    return null;
  }
  return toolPermissionsOf(parsed);
}

function sanitizeLevels(
  value: Record<string, AgentSourceLevel> | undefined,
): Record<string, AgentSourceLevel> {
  const out: Record<string, AgentSourceLevel> = {};
  for (const [id, level] of Object.entries(value ?? {})) {
    if (level === 'read' || level === 'edit') {
      out[id] = level;
    }
  }
  return out;
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}
