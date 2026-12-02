import { Injectable } from '@harnesys/brix';
import {
  AgentSemanticStorePort,
  type MemoryReindexProgress,
  type MemoryReindexResult,
} from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MemoryEventsPort } from '../../domain/agent/memory-events.port.ts';
import { agentMemoryScope } from './agent-memory-scope.ts';

export interface ReindexMemoryRequest {
  orgId: string;
  agentId: string;
  onProgress?: (progress: MemoryReindexProgress) => void;
}

@Injectable()
export class ReindexMemoryUseCase {
  constructor(
    private readonly semantic: AgentSemanticStorePort,
    private readonly agents: AgentRegistryPort,
    private readonly events: MemoryEventsPort,
  ) {}

  async execute(request: ReindexMemoryRequest): Promise<MemoryReindexResult> {
    const scope = await agentMemoryScope(this.agents, request);
    const result = await this.semantic.reindexAll(request.orgId, scope.agentName, (progress) => {
      request.onProgress?.(progress);
      this.events.publish(request.orgId, {
        agentName: scope.agentName,
        phase: 'progress',
        done: progress.done,
        total: progress.total,
        failed: progress.failed,
      });
    });
    this.events.publish(request.orgId, {
      agentName: scope.agentName,
      phase: 'done',
      done: result.reindexed,
      total: result.reindexed + result.failed,
      failed: result.failed,
    });
    return result;
  }
}
