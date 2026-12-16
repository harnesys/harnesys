import type { KnowledgeHit } from 'harnesys';

export interface KnowledgeSearchRequest {
  orgId: string;
  sourceId: string;
  query: string;
  limit?: number;
  dir?: string;
}

export abstract class KnowledgeSearchPort {
  abstract search(request: KnowledgeSearchRequest): Promise<KnowledgeHit[]>;
}
