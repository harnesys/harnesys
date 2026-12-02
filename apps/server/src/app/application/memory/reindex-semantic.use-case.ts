import { Injectable } from '@harnesys/brix';
import type { MemoryRecord } from '@harnesys/contracts';
import { AgentSemanticStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MemoryEventsPort } from '../../domain/agent/memory-events.port.ts';
import { agentMemoryScope } from './agent-memory-scope.ts';

export interface ReindexSemanticRequest {
  orgId: string;
  agentId: string;
  id: string;
}

@Injectable()
export class ReindexSemanticUseCase {
  constructor(
    private readonly semantic: AgentSemanticStorePort,
    private readonly agents: AgentRegistryPort,
    private readonly events: MemoryEventsPort,
  ) {}

  async execute(request: ReindexSemanticRequest): Promise<MemoryRecord> {
    const scope = await agentMemoryScope(this.agents, request);
    const record = await this.semantic.reindex(scope, request.id);
    this.events.publish(request.orgId, { agentName: scope.agentName, phase: 'done' });
    return record;
  }
}
