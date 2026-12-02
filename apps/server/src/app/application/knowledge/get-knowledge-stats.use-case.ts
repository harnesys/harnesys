import { Injectable } from '@harnesys/brix';
import type { KnowledgeStats } from '@harnesys/studio-shared';
import { KnowledgeSourceNotFoundException } from '../../domain/knowledge/knowledge.error.ts';
import { KnowledgeStorePort } from '../../domain/knowledge/knowledge-store.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export interface GetKnowledgeStatsRequest {
  orgId: string;
  sourceId: string;
}

@Injectable()
export class GetKnowledgeStatsUseCase {
  constructor(
    private readonly knowledge: KnowledgeStorePort,
    private readonly sources: SourceRegistryPort,
  ) {}

  async execute(request: GetKnowledgeStatsRequest): Promise<KnowledgeStats> {
    if (!(await this.sources.findById(request.orgId, request.sourceId))) {
      throw new KnowledgeSourceNotFoundException(request.sourceId);
    }
    return await this.knowledge.getStats(request.orgId, request.sourceId);
  }
}
