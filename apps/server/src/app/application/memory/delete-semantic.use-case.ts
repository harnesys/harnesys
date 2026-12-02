import { Injectable } from '@harnesys/brix';
import type { MemoryScopeId } from 'harnesys';
import {
  AgentPromotionStorePort,
  AgentSemanticStorePort,
} from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MemoryEventsPort } from '../../domain/agent/memory-events.port.ts';
import { agentMemoryScope } from './agent-memory-scope.ts';

export interface DeleteSemanticRequest {
  orgId: string;
  agentId: string;
  id: string;
}

@Injectable()
export class DeleteSemanticUseCase {
  constructor(
    private readonly semantic: AgentSemanticStorePort,
    private readonly promotions: AgentPromotionStorePort,
    private readonly agents: AgentRegistryPort,
    private readonly events: MemoryEventsPort,
  ) {}

  async execute(request: DeleteSemanticRequest): Promise<void> {
    const scope: MemoryScopeId = await agentMemoryScope(this.agents, request);
    await this.semantic.remove(scope, request.id);
    await this.promotions.deletePendingByFact(request.orgId, scope.agentName, request.id);
    this.events.publish(request.orgId, { agentName: scope.agentName, phase: 'done' });
  }
}
