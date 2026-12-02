import type { AgentDefinition, AgentRosterEntry, AgentsResolve } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { ShellRulePatterns } from '../../domain/permissions/permission-rule-store.port.ts';
import { toAgentDefinition } from './agent-definition.mapper.ts';
import type { ModelCatalog } from './model-catalog.ts';
import type { OrgPluginView } from './org-plugin-view.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { applyShellRulePatterns } from './org-runtime-permission-rules.ts';

export interface AgentsSnapshot extends AgentsResolve {
  list: (parent?: AgentDefinition) => AgentRosterEntry[];
  refresh: () => Promise<AgentsSnapshot>;
}

export type AgentsResolveDeps = Pick<OrgRuntimeDeps, 'orgId' | 'agents' | 'permissionRules'> & {
  catalog: Pick<ModelCatalog, 'refresh' | 'lookup'>;
};

export interface AgentsResolvePlugin {
  view: Pick<OrgPluginView, 'resolvePluginAgent' | 'roster'>;
}

export async function createAgentsResolve(deps: AgentsResolveDeps, plugin: AgentsResolvePlugin) {
  let agents = await deps.agents.list(deps.orgId);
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
    byId: Map<string, AgentRecord>,
    patterns: Map<string, ShellRulePatterns>,
    id: string,
    parent?: AgentDefinition,
  ) => {
    const agent = byId.get(id);
    if (agent) {
      return withDurableShellRules(patterns, definitionOf(deps, agent));
    }
    return plugin.view.resolvePluginAgent(id, parent);
  };
  const refreshOnce = async (): Promise<void> => {
    const seq = ++loadSeq;
    const rows = await deps.agents.list(deps.orgId);
    if (seq !== loadSeq) {
      return;
    }
    agents = rows;
    agentsById = new Map(rows.map((agent) => [agent.id, agent] as const));
    await deps.catalog.refresh();
    shellPatterns.clear();
    if (deps.permissionRules === undefined) {
      return;
    }
    for (const agent of agents) {
      shellPatterns.set(agent.id, await deps.permissionRules.shellPatterns(deps.orgId, agent.id));
    }
  };
  function snapshot(): AgentsSnapshot {
    const rows = [...agents];
    const byId = new Map(agentsById);
    const patterns = new Map(shellPatterns);
    const roster = rows.map((agent) => ({
      id: agent.id,
      name: agent.name,
      parentId: agent.parentId,
    }));
    return {
      resolve: (id, parent) => resolveAgent(byId, patterns, id, parent),
      list: (parent) => [...roster, ...plugin.view.roster(parent)],
      refresh: () => refresh(),
    };
  }
  const refresh = (): Promise<AgentsSnapshot> => {
    const next = refreshTail.then(async () => {
      await refreshOnce();
      return snapshot();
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
    snapshot,
    resolve: (id: string, parent?: AgentDefinition) =>
      resolveAgent(agentsById, shellPatterns, id, parent),
    list: (parent?: AgentDefinition) => [...hostRoster(), ...plugin.view.roster(parent)],
  };
}

function definitionOf(deps: AgentsResolveDeps, agent: AgentRecord): AgentDefinition {
  const lookup = deps.catalog.lookup(agent.modelId);
  return toAgentDefinition(agent, lookup ?? { model: undefined, provider: undefined });
}

function withDurableShellRules(
  patterns: Map<string, ShellRulePatterns>,
  def: AgentDefinition,
): AgentDefinition {
  const shellPatterns = patterns.get(def.id);
  return shellPatterns === undefined ? def : applyShellRulePatterns(def, shellPatterns);
}
