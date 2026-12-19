import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useProjects } from '@/entities/project';
import { sourceFilesTreeQueryOptions } from '@/shared/api/source-tree-cache';
import { useOrgId } from '@/shared/config/location';
import { useExplorerHiddenStore } from './explorer-hidden.store';
import { useHiddenSourceIds } from './source-visibility.store';

/**
 * Warms the full source trees in the background, one source at a time, as
 * soon as the sources list is known. Opening a source then renders from cache
 * instead of waiting for the filesystem walk.
 */
export function useSourceTreePrefetch(): void {
  const queryClient = useQueryClient();
  const orgId = useOrgId() ?? '';
  const projects = useProjects().data ?? [];
  const hidden = useHiddenSourceIds(orgId);
  const showHidden = useExplorerHiddenStore((state) => state.showHidden);
  const visibleKey = projects
    .map((project) => project.id)
    .filter((id) => !hidden.includes(id))
    .join('\u0000');

  useEffect(() => {
    if (!orgId || visibleKey === '') {
      return;
    }
    const queue = visibleKey.split('\u0000');
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const runNext = () => {
      if (cancelled) {
        return;
      }
      const projectId = queue.shift();
      if (projectId === undefined) {
        return;
      }
      void queryClient
        .prefetchQuery(sourceFilesTreeQueryOptions(projectId, { includeHidden: showHidden }))
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled) {
            timer = setTimeout(runNext, 0);
          }
        });
    };

    timer = setTimeout(runNext, 0);
    return () => {
      cancelled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    };
  }, [orgId, visibleKey, queryClient, showHidden]);
}
