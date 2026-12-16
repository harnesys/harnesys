import { useQuery } from '@tanstack/react-query';
import { orgKnowledgeSearchQuery } from '@/shared/api';

export const ALL_SOURCES = 'all';

export interface SemanticSearchOptions {
  sourceId?: string;
  dir?: string;
  initialQuery?: string;
}

export interface SemanticSearchInput {
  orgId: string;
  query: string;
  sourceId: string;
  dir: string;
  limit?: number;
}

export function useSemanticSearch(input: SemanticSearchInput) {
  const params = {
    query: input.query,
    ...(input.sourceId === ALL_SOURCES ? {} : { sourceId: input.sourceId }),
    ...(input.dir.length > 0 ? { dir: input.dir } : {}),
    limit: input.limit ?? 50,
  };
  return useQuery({ ...orgKnowledgeSearchQuery(input.orgId, params) });
}
