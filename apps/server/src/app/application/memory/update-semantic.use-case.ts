import { Injectable } from '@harnesys/brix';
import type { MemoryRecord, UpdateSemanticBody } from '@harnesys/contracts';
import type { MemoryScopeId } from 'harnesys';
import { AgentSemanticStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MemoryEventsPort } from '../../domain/agent/memory-events.port.ts';
import { agentMemoryScope } from './agent-memory-scope.ts';

export interface UpdateSemanticRequest extends UpdateSemanticBody {
  orgId: string;
  agentId: string;
  id: string;
}

@Injectable()
export class UpdateSemanticUseCase {
  constructor(
    private readonly semantic: AgentSemanticStorePort,
    private readonly agents: AgentRegistryPort,
    private readonly events: MemoryEventsPort,
  ) {}

  async execute(request: UpdateSemanticRequest): Promise<MemoryRecord> {
    const scope: MemoryScopeId = await agentMemoryScope(this.agents, request);
    const record = await this.semantic.update(scope, { id: request.id, text: request.text });
    this.events.publish(request.orgId, { agentName: scope.agentName, phase: 'done' });
    return record;
  }
}
