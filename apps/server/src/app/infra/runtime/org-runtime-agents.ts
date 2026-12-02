import type { AgentDefinition } from 'harnesys';
import type { ShellRulePatterns } from '../../domain/permissions/permission-rule-store.port.ts';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { applyShellRulePatterns } from './org-runtime-permission-rules.ts';
import { definitionOf } from './prepare-org-target.ts';

export function createAgentsResolve(deps: OrgRuntimeDeps, plugin: OrgPluginWiring) {
  const shellPatterns = new Map<string, ShellRulePatterns>();
  const hostRoster = () =>
    deps.agents.list(deps.orgId).map((agent) => ({
      id: agent.id,
      name: agent.name,
      parentId: agent.parentId,
    }));
  const refresh = async (): Promise<void> => {
    shellPatterns.clear();
    if (deps.permissionRules === undefined) {
      return;
    }
    for (const agent of deps.agents.list(deps.orgId)) {
      shellPatterns.set(agent.id, await deps.permissionRules.shellPatterns(deps.orgId, agent.id));
    }
  };
  return {
    refresh,
    resolve: (id: string, parent?: AgentDefinition) => {
      const agent = deps.agents.findById(deps.orgId, id);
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
