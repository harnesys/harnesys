import { Injectable } from '@harnesys/brix';
import type { KnowledgeFileRecord, KnowledgeFileStatus } from '@harnesys/studio-shared';
import { KnowledgeSourceNotFoundException } from '../../domain/knowledge/knowledge.error.ts';
import { KnowledgeStorePort } from '../../domain/knowledge/knowledge-store.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export interface ListKnowledgeFilesRequest {
  orgId: string;
  sourceId: string;
  status?: KnowledgeFileStatus;
}

@Injectable()
export class ListKnowledgeFilesUseCase {
  constructor(
    private readonly knowledge: KnowledgeStorePort,
    private readonly sources: SourceRegistryPort,
  ) {}

  async execute(request: ListKnowledgeFilesRequest): Promise<KnowledgeFileRecord[]> {
    if (!(await this.sources.findById(request.orgId, request.sourceId))) {
      throw new KnowledgeSourceNotFoundException(request.sourceId);
    }
    return await this.knowledge.listFiles(request.orgId, request.sourceId, request.status);
  }
}
