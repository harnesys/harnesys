import type { AgentDefinition } from 'harnesys';
import type { ShellRulePatterns } from '../../domain/permissions/permission-rule-store.port.ts';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { applyShellRulePatterns } from './org-runtime-permission-rules.ts';
import { definitionOf } from './prepare-org-target.ts';

export async function createAgentsResolve(deps: OrgRuntimeDeps, plugin: OrgPluginWiring) {
  let agents = await deps.agents.list(deps.orgId);
  let agentsById = new Map(agents.map((agent) => [agent.id, agent] as const));
  const shellPatterns = new Map<string, ShellRulePatterns>();
  const hostRoster = () =>
    agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
      parentId: agent.parentId,
    }));
  const refresh = async (): Promise<void> => {
    agents = await deps.agents.list(deps.orgId);
    agentsById = new Map(agents.map((agent) => [agent.id, agent] as const));
    shellPatterns.clear();
    if (deps.permissionRules === undefined) {
      return;
    }
    for (const agent of agents) {
      shellPatterns.set(agent.id, await deps.permissionRules.shellPatterns(deps.orgId, agent.id));
    }
  };
  return {
    refresh,
    resolve: (id: string, parent?: AgentDefinition) => {
      const agent = agentsById.get(id);
      if (agent) {
        return withDurableShellRules(shellPatterns, definitionOf(deps, agent));
      }
      return plugin.view.resolvePluginAgent(id, parent);
    },
    list: (parent?: AgentDefinition) => [...hostRoster(), ...plugin.view.roster(parent)],
  };
}

function withDurableShellRules(
  patterns: Map<string, ShellRulePatterns>,
  def: AgentDefinition,
): AgentDefinition {
  const shellPatterns = patterns.get(def.id);
  return shellPatterns === undefined ? def : applyShellRulePatterns(def, shellPatterns);
}
