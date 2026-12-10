import type { QueryClient } from '@tanstack/react-query';
import { resyncThreadEvents } from '@/features/send-message/model/thread-events';

const NON_ORG_ROOTS = new Set([
  'releases',
  'authed-blob',
  'blob',
  'find-in-files',
  'find-in-files-preview',
]);

const GLOBAL_ORG_ROOTS = new Set(['desk', 'projects', 'fleet']);

export function resyncOrgState(queryClient: QueryClient, orgId: string): void {
  void queryClient.invalidateQueries({
    predicate: (query) => {
      const root = String(query.queryKey[0]);
      if (NON_ORG_ROOTS.has(root)) {
        return false;
      }
      return query.queryKey.includes(orgId) || GLOBAL_ORG_ROOTS.has(root);
    },
  });
  void resyncThreadEvents(orgId);
}
