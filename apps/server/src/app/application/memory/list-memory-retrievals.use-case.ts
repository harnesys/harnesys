import { Injectable } from '@harnesys/brix';
import type { MemoryRetrievalRow } from '@harnesys/contracts';
import { MemoryRetrievalStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { agentMemoryScope } from './agent-memory-scope.ts';

const DEFAULT_RETRIEVALS_LIMIT = 100;

export interface ListMemoryRetrievalsRequest {
  orgId: string;
  agentId: string;
  limit?: number;
  since?: string;
}

@Injectable()
export class ListMemoryRetrievalsUseCase {
  constructor(
    private readonly retrievals: MemoryRetrievalStorePort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: ListMemoryRetrievalsRequest): Promise<MemoryRetrievalRow[]> {
    const scope = await agentMemoryScope(this.agents, request);
    return this.retrievals.list(request.orgId, scope.agentName, {
      limit: request.limit ?? DEFAULT_RETRIEVALS_LIMIT,
      ...(request.since === undefined ? {} : { since: request.since }),
    });
  }
}
