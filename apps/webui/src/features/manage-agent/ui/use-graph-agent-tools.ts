import { useQuery } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { orgAgentCapabilitiesQuery, orgCapabilitiesQuery } from '@/shared/api/org-capabilities';
import {
  type GraphAgentTools,
  graphAgentTools,
  graphAgentToolsStatus,
} from '../model/agent-graph-node-tools';
import type { AgentToolsDraft } from '../model/agent-tools-payload';

const UNSAVED: GraphAgentTools = { status: 'unsaved', tools: [] };

export const GraphAgentToolsContext = createContext<GraphAgentTools>(UNSAVED);

export function useGraphAgentTools(
  orgId: string,
  agentId: string | null,
  agentToolsDraft: AgentToolsDraft,
): GraphAgentTools {
  const catalogQuery = useQuery(orgCapabilitiesQuery(orgId));
  const viewQuery = useQuery(orgAgentCapabilitiesQuery(orgId, agentId));
  const status = graphAgentToolsStatus({
    agentId,
    pending: catalogQuery.isPending || viewQuery.isPending,
    error: catalogQuery.isError || viewQuery.isError,
  });
  return {
    status,
    tools: graphAgentTools({
      catalog: catalogQuery.data?.capabilities ?? [],
      agentToolsDraft,
      view: viewQuery.data,
    }),
  };
}

export function useGraphAgentToolsContext(): GraphAgentTools {
  return useContext(GraphAgentToolsContext);
}
