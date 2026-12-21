import type { AgentCatalogSummary } from '../../ports/agents-catalog.ts';

export const AGENTS_LIST_SCOPES = ['visible', 'org', 'subagents', 'all'] as const;
export type AgentsListScope = (typeof AGENTS_LIST_SCOPES)[number];

export interface AgentsListInput {
  role?: string;
  name?: string;
  verbose?: boolean;
  scope?: AgentsListScope;
}

export function agentListScope(value: unknown): AgentsListScope | { error: string } {
  if (value === undefined) {
    return 'visible';
  }
  if (typeof value === 'string' && (AGENTS_LIST_SCOPES as readonly string[]).includes(value)) {
    return value as AgentsListScope;
  }
  return {
    error: `invalid scope ${JSON.stringify(value)}; valid: ${AGENTS_LIST_SCOPES.join(', ')}`,
  };
}

export function partitionAgentRows(
  rows: AgentCatalogSummary[],
  callerAgentId: string | undefined,
): {
  agents: AgentCatalogSummary[];
  subagents: AgentCatalogSummary[];
  otherSubagents: AgentCatalogSummary[];
} {
  const agents: AgentCatalogSummary[] = [];
  const subagents: AgentCatalogSummary[] = [];
  const otherSubagents: AgentCatalogSummary[] = [];
  for (const row of rows) {
    if (row.parentId == null) {
      agents.push(row);
    } else if (row.parentId === callerAgentId) {
      subagents.push(row);
    } else {
      otherSubagents.push(row);
    }
  }
  return { agents, subagents, otherSubagents };
}

export function selectedAgentRows(
  partitions: ReturnType<typeof partitionAgentRows>,
  scope: AgentsListScope,
): Record<string, AgentCatalogSummary[]> {
  if (scope === 'org') {
    return { agents: partitions.agents, subagents: [] };
  }
  if (scope === 'subagents') {
    return { agents: [], subagents: partitions.subagents };
  }
  if (scope === 'all') {
    return {
      agents: partitions.agents,
      subagents: partitions.subagents,
      otherSubagents: partitions.otherSubagents,
    };
  }
  return { agents: partitions.agents, subagents: partitions.subagents };
}
