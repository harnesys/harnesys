import { useQuery } from '@tanstack/react-query';
import {
  knowledgeIndexStatesQuery,
  knowledgeSourceIndexConfigsQuery,
} from '@/shared/api/knowledge-index';

export interface SourceIndexStatus {
  indexingEnabled: boolean;
  watchEnabled: boolean;
  indexing: boolean;
}

export function useSourceIndexStatus(orgId: string) {
  const { data: indexStates } = useQuery(knowledgeIndexStatesQuery(orgId));
  const { data: indexConfigs } = useQuery(knowledgeSourceIndexConfigsQuery(orgId));
  return (sourceId: string): SourceIndexStatus => {
    const config = indexConfigs?.find((item) => item.sourceId === sourceId);
    return {
      indexingEnabled: config?.indexingEnabled === true,
      watchEnabled: config?.watchEnabled === true,
      indexing:
        indexStates?.some((state) => state.sourceId === sourceId && state.status === 'running') ??
        false,
    };
  };
}
