import { DEFAULT_MODE_ID, modeFromPreset } from '@harnesys/studio-shared';
import type { AgentDefinition, AgentRosterEntry, AgentsResolve } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { ShellRulePatterns } from '../../domain/permissions/permission-rule-store.port.ts';
import {
  type AgentModeConfig,
  modesFromConfig,
  toAgentDefinition,
} from './agent-definition.mapper.ts';
import { resolveModeSource } from './mode-source.ts';
import type { ModelCatalog } from './model-catalog.ts';
import type { OrgPluginView } from './org-plugin-view.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { applyShellRulePatterns } from './org-runtime-permission-rules.ts';
import { applyModeToDefinition, modeOf } from './prepare-org-target.presets.ts';

export interface AgentsSnapshot extends AgentsResolve {
  list: (parent?: AgentDefinition) => AgentRosterEntry[];
  modeIds: (id: string) => string[];
  refresh: (plugin?: AgentsResolvePlugin) => Promise<AgentsSnapshot>;
}

export type AgentsResolveDeps = Pick<
  OrgRuntimeDeps,
  'orgId' | 'agents' | 'modes' | 'permissionRules'
> & {
  catalog: Pick<ModelCatalog, 'refresh'>;
};

export interface AgentsResolvePlugin {
  view: Pick<OrgPluginView, 'resolvePluginAgent' | 'roster'>;
}

interface ResolveContext {
  byId: Map<string, AgentRecord>;
  patterns: Map<string, ShellRulePatterns>;
  modes: ReadonlyMap<string, AgentModeConfig>;
}

const EMPTY_PLUGIN: AgentsResolvePlugin = {
  view: {
    resolvePluginAgent: () => undefined,
    roster: () => [],
  },
};

export async function createAgentsResolve(
  deps: AgentsResolveDeps,
  initialPlugin?: AgentsResolvePlugin,
) {
  let agents = await deps.agents.list(deps.orgId);
  let presetModes = await loadPresetModes(deps);
  let agentsById = new Map(agents.map((agent) => [agent.id, agent] as const));
  let loadSeq = 0;
  let refreshTail: Promise<void> = Promise.resolve();
  const shellPatterns = new Map<string, ShellRulePatterns>();
  const hostRoster = () =>
    agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
      parentId: agent.parentId,
    }));
  const resolveAgent = (
    ctx: ResolveContext,
    plugin: AgentsResolvePlugin,
    id: string,
    parent?: AgentDefinition,
    modeId?: string,
  ) => {
    const agent = ctx.byId.get(id);
    if (agent) {
      return withDurableShellRules(ctx.patterns, definitionOf(agent, ctx.modes, modeId));
    }
    return plugin.view.resolvePluginAgent(id, parent);
  };
  const refreshOnce = async (): Promise<void> => {
    const seq = ++loadSeq;
    const rows = await deps.agents.list(deps.orgId);
    const modes = await loadPresetModes(deps);
    if (seq !== loadSeq) {
      return;
    }
    agents = rows;
    agentsById = new Map(rows.map((agent) => [agent.id, agent] as const));
    presetModes = modes;
    await deps.catalog.refresh();
    shellPatterns.clear();
    if (deps.permissionRules === undefined) {
      return;
    }
    for (const agent of agents) {
      shellPatterns.set(agent.id, await deps.permissionRules.shellPatterns(deps.orgId, agent.id));
    }
  };
  function snapshot(plugin: AgentsResolvePlugin): AgentsSnapshot {
    const rows = [...agents];
    const byId = new Map(agentsById);
    const patterns = new Map(shellPatterns);
    const modes = new Map(presetModes);
    const roster = rows.map((agent) => ({
      id: agent.id,
      name: agent.name,
      parentId: agent.parentId,
    }));
    const ctx: ResolveContext = { byId, patterns, modes };
    return {
      resolve: (id, parent, modeId) => resolveAgent(ctx, plugin, id, parent, modeId),
      list: (parent) => [...roster, ...plugin.view.roster(parent)],
      modeIds: (id) => modeIdsOf(byId, modes, id),
      refresh: (next) => refresh(next ?? plugin),
    };
  }
  let currentPlugin = initialPlugin ?? EMPTY_PLUGIN;
  const refresh = (plugin?: AgentsResolvePlugin): Promise<AgentsSnapshot> => {
    const usePlugin = plugin ?? currentPlugin;
    if (plugin !== undefined) {
      currentPlugin = plugin;
    }
    const next = refreshTail.then(async () => {
      await refreshOnce();
      return snapshot(usePlugin);
    });
    refreshTail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
  return {
    refresh,
    // Per-run contract: run tools keep the target snapshot; spawn target resolution refreshes this roster.
    snapshot: (plugin?: AgentsResolvePlugin) => snapshot(plugin ?? currentPlugin),
    resolve: (id: string, parent?: AgentDefinition, modeId?: string) =>
      resolveAgent(
        { byId: agentsById, patterns: shellPatterns, modes: presetModes },
        currentPlugin,
        id,
        parent,
        modeId,
      ),
    list: (parent?: AgentDefinition) => [...hostRoster(), ...currentPlugin.view.roster(parent)],
    modeIds: (id: string) => modeIdsOf(agentsById, presetModes, id),
  };
}

async function loadPresetModes(
  deps: Pick<AgentsResolveDeps, 'orgId' | 'modes'>,
): Promise<Map<string, AgentModeConfig>> {
  const presets = await deps.modes.list(deps.orgId);
  return new Map(presets.map((preset) => [preset.id, modeFromPreset(preset)]));
}

function definitionOf(
  agent: AgentRecord,
  modes: ReadonlyMap<string, AgentModeConfig>,
  modeId?: string,
): AgentDefinition {
  const agentDef = toAgentDefinition(agent);
  const activeMode = resolveModeSource({
    runMode: modeId,
    agentDefaultModeId: agent.defaultModeId,
  });
  const resolved = modeOf(agent, activeMode.modeId ?? undefined, modes);
  return resolved === undefined ? agentDef : applyModeToDefinition(agent, agentDef, resolved);
}

function modeIdsOf(
  byId: Map<string, AgentRecord>,
  modes: ReadonlyMap<string, AgentModeConfig>,
  id: string,
): string[] {
  const agent = byId.get(id);
  if (agent === undefined) {
    return [];
  }
  return [
    ...new Set([
      ...modesFromConfig(agent.config).map((mode) => mode.id),
      ...modes.keys(),
      DEFAULT_MODE_ID,
    ]),
  ];
}

function withDurableShellRules(
  patterns: Map<string, ShellRulePatterns>,
  def: AgentDefinition,
): AgentDefinition {
  const shellPatterns = patterns.get(def.id);
  return shellPatterns === undefined ? def : applyShellRulePatterns(def, shellPatterns);
}
