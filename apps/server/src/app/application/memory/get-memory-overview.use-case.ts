import { Injectable } from '@harnesys/brix';
import {
  DEFAULT_MEMORY_POLICY,
  type MemoryOverviewAgentRow,
  parseMemoryPolicy,
} from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { MemoryAgentStats } from '../../domain/agent/agent-memory.port.ts';
import { MemoryStatsStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MemoryCrawlerPort } from '../../domain/agent/memory-crawler.port.ts';

function overviewRowOf(
  agent: AgentRecord,
  crawled: boolean,
  stats: MemoryAgentStats | undefined,
): MemoryOverviewAgentRow {
  const policy = parseMemoryPolicy(agent.config.memoryPolicyJson);
  return {
    agentId: agent.id,
    agentName: agent.name,
    crawled,
    consolidate: policy?.consolidate ?? DEFAULT_MEMORY_POLICY.consolidate,
    promote: policy?.promote ?? DEFAULT_MEMORY_POLICY.promote,
    reflect: policy?.reflect ?? DEFAULT_MEMORY_POLICY.reflect,
    promoteThreshold: policy?.promoteThreshold ?? null,
    longFacts: stats?.longFacts ?? 0,
    sessionFacts: stats?.sessionFacts ?? 0,
    pendingPromotions: stats?.pendingPromotions ?? 0,
    lastTriageAt: stats?.lastTriageAt ?? null,
  };
}

@Injectable()
export class GetMemoryOverviewUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly stats: MemoryStatsStorePort,
    private readonly crawler: MemoryCrawlerPort,
  ) {}

  async execute(orgId: string): Promise<MemoryOverviewAgentRow[]> {
    const crawled = new Set(await this.crawler.crawledAgentIds(orgId));
    const statsByAgent = new Map(
      (await this.stats.agentStats(orgId)).map((row) => [row.agentName, row]),
    );
    return (await this.agents.list(orgId))
      .filter((agent) => agent.level !== 'delegate')
      .map((agent) => overviewRowOf(agent, crawled.has(agent.id), statsByAgent.get(agent.name)));
  }
}
