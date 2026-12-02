import { Injectable } from '@harnesys/brix';
import type { MemoryTraceRow } from '@harnesys/contracts';
import { MemoryTraceStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { agentMemoryScope } from './agent-memory-scope.ts';

const DEFAULT_TRACES_LIMIT = 100;

export interface ListMemoryTracesRequest {
  orgId: string;
  agentId: string;
  limit?: number;
}

@Injectable()
export class ListMemoryTracesUseCase {
  constructor(
    private readonly traces: MemoryTraceStorePort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: ListMemoryTracesRequest): Promise<MemoryTraceRow[]> {
    const scope = await agentMemoryScope(this.agents, request);
    return this.traces.list(request.orgId, scope.agentName, request.limit ?? DEFAULT_TRACES_LIMIT);
  }
}
