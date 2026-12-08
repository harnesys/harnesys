import type { OrgRuntimeDeps } from '../org-runtime.types.ts';
import { agentCatalogCreate } from './agent-catalog-create.ts';
import {
  AgentDeletionUnavailableError,
  agentDeletionService,
} from './agent-deletion-tools.holder.ts';
import type { OrgAgentsCatalogLocalWrites } from './org-agents-catalog.port.ts';

export const PLACED_AGENT_WRITES_UNAVAILABLE_REASON =
  'agent writes are unavailable on a placed/fleet runtime (read-only snapshot); run this on the host runtime or use the project UI';

export function hostAgentWrites(deps: OrgRuntimeDeps): OrgAgentsCatalogLocalWrites {
  return {
    kind: 'local',
    createAgent: agentCatalogCreate({
      orgId: deps.orgId,
      agents: deps.agents,
      providers: deps.providers,
      models: deps.models,
      settings: deps.orgSettings,
      modes: deps.modes,
    }),
    deleteAgent: async (orgId, agentId) => {
      const deletion = agentDeletionService();
      if (deletion === undefined) {
        throw new AgentDeletionUnavailableError();
      }
      await deletion.delete({ orgId, agentId, activeRuns: 'refuse' });
    },
    actors: deps.actors,
    transactions: deps.transactions,
  };
}
