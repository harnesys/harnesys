// biome-ignore-all lint/style/noExcessiveLinesPerFile: agent config to AgentDefinition mapping stays in one place
import {
  AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY,
  type AgentEngineRef,
  AgentEngineSchema,
  type AgentHook,
  AgentHookSchema,
  AgentMaxStopAttemptsSchema,
  CompactionConfigSchema,
  HookEventNameSchema,
  parseMemoryPolicy,
} from '@harnesys/contracts';
import {
  type AgentMode,
  defaultAgentCompaction,
  isModeId,
  type ModeOpPermissions,
  type PackAssignment,
} from '@harnesys/studio-shared';
import {
  type AgentBudget,
  type AgentDefinition,
  type AgentGenerationSettings,
  type AgentGraph,
  type AgentObservability,
  isToolPolicyKey,
  type PermissionMap,
  type PortRef,
  primaryModelRefOfGraph,
  type RawRequestMode,
  type ToolExposure,
  type ToolGuardRule,
  type ToolOutputSettings,
  validateToolGuardRules,
} from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  agentPackDeclarations,
  parseExposureMap,
  toolsFromConfig,
} from '../../domain/agent/agent-pack-config.ts';
import { isExposureMap } from './agent-definition.exposure.ts';
import { fallbackFromConfig } from './agent-definition.fallback.ts';

export { packsFromConfig } from '../../domain/agent/agent-pack-config.ts';

export type AgentModeConfig = AgentMode & { exposureDefault?: ToolExposure };

const FALLBACK_BUDGET = { maxSteps: 50, policy: 'ask' as const };

const FALLBACK_GRAPH: AgentGraph = {
  nodes: {
    start: { type: 'core:start' },
    think: {
      type: 'llm:generate',
      prompt: 'main',
      messages: '$state.messages',
    },
    act: {
      type: 'tool:call',
      calls: '$output.toolCalls',
      concurrency: 'parallel',
    },
    end: { type: 'core:end' },
  },
  edges: [
    { from: 'start', to: 'think' },
    { from: 'think', to: 'act', when: '$output.finishReason = "tool-calls"' },
    { from: 'think', to: 'end', when: '$output.finishReason = "stop"' },
    { from: 'think', to: 'end' },
    { from: 'act', to: 'think' },
  ],
  primary: 'think',
};

export function toAgentDefinition(
  agent: AgentRecord,
  onWarning?: (reason: string) => void,
): AgentDefinition {
  const graph = graphFromConfig(agent.config);
  const engine = engineFromConfig(agent.config, onWarning);
  const primaryModel = primaryModelRefOfGraph(graph);
  const fallback = fallbackFromConfig(agent.config, onWarning);
  const budget = budgetFromConfig(agent.config);
  const toolOutput = toolOutputFromConfig(agent.config);
  const permissions = permissionsFromConfig(agent.config);
  const observability = observabilityFromConfig(agent.config);
  const memoryPolicy = parseMemoryPolicy(agent.config.memoryPolicyJson);
  const maxStopAttempts = maxStopAttemptsFromConfig(agent.config, onWarning);
  const generation = generationFromConfig(agent.config);
  const packConfig = agentPackDeclarations(agent.config, onWarning);
  const tools = toolsFromConfig(agent.config, onWarning);
  const exposure = exposureFromConfig(agent.config, onWarning);
  const exposureDefault = exposureDefaultFromConfig(agent.config, onWarning);
  return {
    id: agent.id,
    name: agent.name,
    prompts: { main: { instructions: agent.instructions } },
    level: agent.level,
    ...(engine ? { engine } : {}),
    ...(primaryModel ? { model: primaryModel } : {}),
    ...(fallback && fallback.length > 0 ? { fallback } : {}),
    ...(generation ? { generation } : {}),
    skills: agent.skills,
    ...(tools !== undefined ? { tools } : {}),
    ...(exposure !== undefined ? { exposure } : {}),
    ...(exposureDefault !== undefined ? { exposureDefault } : {}),
    mcpServers: agent.mcpServers,
    packs: packConfig.packs,
    packDeclarations: packConfig.declarations,
    ...(packConfig.issues.length > 0 ? { packConfigIssues: packConfig.issues } : {}),
    enabledPlugins: Object.keys(agent.enabledPlugins).length ? agent.enabledPlugins : undefined,
    graph,
    budget,
    compaction: compactionFromConfig(agent.config, onWarning),
    ...(memoryPolicy ? { memoryPolicy } : {}),
    ...(maxStopAttempts !== undefined ? { maxStopAttempts } : {}),
    ...hooksOfAgent(agent, onWarning),
    ...(toolOutput ? { toolOutput } : {}),
    ...(permissions ? { permissions } : {}),
    ...guardsEntryFromConfig(agent.config, onWarning),
    ...(observability ? { observability } : {}),
  };
}

const RAW_REQUEST_MODES = new Set(['meta', 'full', 'off']);

function observabilityFromConfig(config: Record<string, unknown>): AgentObservability | undefined {
  const raw =
    config.observabilityJson !== undefined ? config.observabilityJson : config.observability;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const rec = raw as Record<string, unknown>;
  const out: AgentObservability = {};
  if (typeof rec.rawRequests === 'string' && RAW_REQUEST_MODES.has(rec.rawRequests)) {
    out.rawRequests = rec.rawRequests as RawRequestMode;
  }
  if (rec.graphTrace === true) {
    out.graphTrace = true;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function engineFromConfig(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): AgentEngineRef | undefined {
  const raw = config.engineJson !== undefined ? config.engineJson : config.engine;
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const parsed = AgentEngineSchema.safeParse(raw);
  if (!parsed.success || parsed.data.kind === 'graph') {
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
      onWarning?.(`engine config ignored: ${where}${issue?.message ?? 'invalid engine'}`);
    }
    return undefined;
  }
  return parsed.data;
}

function graphFromConfig(config: Record<string, unknown>): AgentGraph {
  const raw = config.graphJson;
  if (raw && typeof raw === 'object') {
    return raw as AgentGraph;
  }
  return FALLBACK_GRAPH;
}

function compactionFromConfig(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): PortRef {
  const raw = config.compactionJson !== undefined ? config.compactionJson : config.compaction;
  if (raw && typeof raw === 'object') {
    const ref = raw as PortRef;
    warnOnInvalidCompactionRef(ref, onWarning);
    return ref;
  }
  return defaultAgentCompaction();
}

function warnOnInvalidCompactionRef(ref: PortRef, onWarning?: (reason: string) => void): void {
  if (!onWarning) {
    return;
  }
  const result = CompactionConfigSchema.safeParse(ref);
  if (result.success) {
    return;
  }
  const issue = result.error.issues[0];
  if (!issue) {
    return;
  }
  const location = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
  onWarning(`compaction config normalized: ${location}${issue.message}`);
}

function hooksOfAgent(
  agent: AgentRecord,
  onWarning?: (reason: string) => void,
): { hooks: AgentHook[] } | undefined {
  const raw = agent.hooks.length > 0 ? agent.hooks : legacyHooks(agent.config);
  const hooks: AgentHook[] = [];
  raw.forEach((entry, index) => {
    const hook = parseHook(entry);
    if (hook === undefined) {
      onWarning?.(`hook binding dropped: malformed hook at index ${index}`);
      return;
    }
    hooks.push(hook);
  });
  return hooks.length > 0 ? { hooks } : undefined;
}

function legacyHooks(config: Record<string, unknown>): unknown[] {
  const raw = config.hooksJson ?? config.hooks;
  return Array.isArray(raw) ? raw : [];
}

function parseHook(entry: unknown): AgentHook | undefined {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return undefined;
  }
  const row = entry as Record<string, unknown>;
  const event = typeof row.event === 'string' ? row.event : undefined;
  if (event === undefined || !HookEventNameSchema.safeParse(event).success) {
    return undefined;
  }
  const result = AgentHookSchema.safeParse({ ...row, event });
  if (!result.success) {
    return undefined;
  }
  return result.data;
}

function budgetFromConfig(config: Record<string, unknown>): AgentBudget | undefined {
  const raw = config.budgetJson;
  if (raw && typeof raw === 'object') {
    return raw as AgentBudget;
  }
  return FALLBACK_BUDGET;
}

function maxStopAttemptsFromConfig(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): number | undefined {
  const raw = config[AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY];
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const parsed = AgentMaxStopAttemptsSchema.safeParse(raw);
  if (!parsed.success) {
    onWarning?.('maxStopAttempts config ignored: maxStopAttempts must be a non-negative integer');
    return undefined;
  }
  return parsed.data;
}

function generationFromConfig(
  config: Record<string, unknown>,
): AgentGenerationSettings | undefined {
  const raw = config.generation;
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  return raw as AgentGenerationSettings;
}

function toolOutputFromConfig(config: Record<string, unknown>): ToolOutputSettings | undefined {
  const raw = config.toolOutput;
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  return raw as ToolOutputSettings;
}

export function guardsFromConfig(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): ToolGuardRule[] | undefined {
  const raw = config.guardsJson !== undefined ? config.guardsJson : config.guards;
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const parsed = validateToolGuardRules(raw);
  if ('error' in parsed) {
    onWarning?.(`guards config ignored: ${parsed.error}`);
    return undefined;
  }
  return parsed.rules;
}

function guardsEntryFromConfig(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): { guards?: ToolGuardRule[] } {
  const guards = guardsFromConfig(config, onWarning);
  return guards !== undefined && guards.length > 0 ? { guards } : {};
}

export function permissionsFromConfig(config: Record<string, unknown>): PermissionMap | undefined {
  const permissions = policyMapOf(config.permissionsJson ?? config.permissions);
  return permissions === undefined || Object.keys(permissions).length === 0
    ? undefined
    : permissions;
}

function policyMapOf(raw: unknown): PermissionMap | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const out: PermissionMap = {};
  for (const [key, gate] of Object.entries(raw as Record<string, unknown>)) {
    if (isToolPolicyKey(key) && (gate === 'allow' || gate === 'ask' || gate === 'deny')) {
      out[key] = gate;
    }
  }
  return out;
}

function exposureFromConfig(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): Record<string, ToolExposure> | undefined {
  const { exposure, invalid } = parseExposureMap(config.exposureJson);
  for (const name of invalid) {
    onWarning?.(`exposureJson.${name} ignored: expected direct|deferred`);
  }
  return Object.keys(exposure).length > 0 ? exposure : undefined;
}

function exposureDefaultFromConfig(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): ToolExposure | undefined {
  const raw = config.exposureDefault;
  if (raw === undefined) {
    return undefined;
  }
  if (isToolExposure(raw)) {
    return raw;
  }
  onWarning?.('exposureDefault ignored: expected direct|deferred');
  return undefined;
}

function isToolExposure(value: unknown): value is ToolExposure {
  return value === 'direct' || value === 'deferred';
}

export function modesFromConfig(config: Record<string, unknown>): AgentModeConfig[] {
  const raw = config.modesJson;
  if (!Array.isArray(raw)) {
    return [];
  }
  const modes: AgentModeConfig[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const row = entry as Record<string, unknown>;
    const id = typeof row.id === 'string' ? row.id : undefined;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (id === undefined || id === 'default' || !isModeId(id) || name === '') {
      continue;
    }
    modes.push(shapeMode(row, id, name));
  }
  return modes;
}

export function modeByIdOf(
  modes: AgentModeConfig[],
  id: string | undefined,
): AgentModeConfig | undefined {
  if (id === undefined || id === 'default') {
    return undefined;
  }
  return modes.find((mode) => mode.id === id);
}

function shapeMode(row: Record<string, unknown>, id: string, name: string): AgentModeConfig {
  const mode: AgentModeConfig = { id, name };
  if (typeof row.description === 'string' && row.description !== '') {
    mode.description = row.description;
  }
  if (typeof row.instructions === 'string' && row.instructions !== '') {
    mode.instructions = row.instructions;
  }
  if (Array.isArray(row.skills)) {
    mode.skills = row.skills.filter((skill): skill is string => typeof skill === 'string');
  }
  if (Array.isArray(row.tools)) {
    mode.tools = row.tools.filter((tool): tool is string => typeof tool === 'string');
  }
  if (row.packs && typeof row.packs === 'object' && !Array.isArray(row.packs)) {
    mode.packs = row.packs as Record<string, PackAssignment | null>;
  }
  if (Array.isArray(row.disabledTools)) {
    mode.disabledTools = row.disabledTools.filter(
      (tool): tool is string => typeof tool === 'string',
    );
  }
  if (isExposureMap(row.exposure)) {
    mode.exposure = row.exposure as Record<string, ToolExposure>;
  }
  if (isToolExposure(row.exposureDefault)) {
    mode.exposureDefault = row.exposureDefault;
  }
  const permissions = policyMapOf(row.permissions);
  if (permissions !== undefined && Object.keys(permissions).length > 0) {
    mode.permissions = permissions as ModeOpPermissions;
  }
  return mode;
}
