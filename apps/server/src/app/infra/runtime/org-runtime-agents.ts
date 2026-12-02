import type { AgentDefinition } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { toAgentDefinition } from './agent-definition.mapper.ts';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { applyShellRulePatterns } from './org-runtime-permission-rules.ts';

export function createAgentsResolve(deps: OrgRuntimeDeps, plugin: OrgPluginWiring) {
  const hostRoster = () =>
    deps.agents.list(deps.orgId).map((agent) => ({
      id: agent.id,
      name: agent.name,
      parentId: agent.parentId,
    }));
  return {
    refresh: () => deps.catalog.refresh(),
    resolve: (id: string, parent?: AgentDefinition) => {
      const agent = deps.agents.findById(deps.orgId, id);
      if (agent) {
        return withDurableShellRules(deps, definitionOf(deps, agent));
      }
      return plugin.view.resolvePluginAgent(id, parent);
    },
    list: (parent?: AgentDefinition) => [...hostRoster(), ...plugin.view.roster(parent)],
  };
}

function definitionOf(deps: OrgRuntimeDeps, agent: AgentRecord) {
  const lookup = deps.catalog.lookup(agent.modelId);
  return toAgentDefinition(agent, lookup ?? { model: undefined, provider: undefined });
}

function withDurableShellRules(deps: OrgRuntimeDeps, def: AgentDefinition): AgentDefinition {
  const shellPatterns = deps.permissionRules?.shellPatterns(deps.orgId, def.id);
  return shellPatterns === undefined ? def : applyShellRulePatterns(def, shellPatterns);
}
