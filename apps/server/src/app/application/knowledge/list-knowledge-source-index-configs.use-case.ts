import { Injectable } from '@harnesys/brix';
import type { KnowledgeSourceIndexConfig } from '@harnesys/studio-shared';
import { KnowledgeIndexerPort } from '../../domain/knowledge/knowledge-indexer.port.ts';

export interface ListKnowledgeSourceIndexConfigsRequest {
  orgId: string;
}

@Injectable()
export class ListKnowledgeSourceIndexConfigsUseCase {
  constructor(private readonly indexer: KnowledgeIndexerPort) {}

  execute(request: ListKnowledgeSourceIndexConfigsRequest): Promise<KnowledgeSourceIndexConfig[]> {
    return this.indexer.listSourceIndexConfigs(request.orgId);
  }
}
