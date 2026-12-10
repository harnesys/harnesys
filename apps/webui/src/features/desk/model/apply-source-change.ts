import type { EventsWatchSourceChangeFrame } from '@harnesys/studio-shared';
import type { QueryClient } from '@tanstack/react-query';
import { isLocalFileWrite, sourceFilesTreeQueryKey } from '@/shared/api/files';
import { gitStatusQueryKey } from '@/shared/api/git';
import { projectQueryKey } from '@/shared/api/project-base';
import { sourcesListQueryKey } from '@/shared/api/sources';

export interface SourceChangeContext {
  queryClient: QueryClient;
  remoteProjects: ReadonlySet<string>;
}

export function applySourceChange(
  context: SourceChangeContext,
  frame: EventsWatchSourceChangeFrame,
): void {
  const { queryClient, remoteProjects } = context;
  if (frame.event.kind === 'registry') {
    void queryClient.invalidateQueries({ queryKey: sourcesListQueryKey(frame.orgId) });
    void queryClient.invalidateQueries({ queryKey: projectQueryKey });
    return;
  }
  if (remoteProjects.has(frame.sourceId)) {
    return;
  }
  if (frame.event.kind === 'git') {
    for (const view of ['diff', 'log', 'show'] as const) {
      void queryClient.invalidateQueries({
        queryKey: ['sources', frame.sourceId, 'git', view],
        exact: false,
      });
    }
    void queryClient.invalidateQueries({
      queryKey: gitStatusQueryKey(frame.sourceId),
      exact: false,
    });
    return;
  }
  const changedPath = frame.event.changedPath;
  if (!changedPath) {
    return;
  }
  if (frame.event.fileKind === 'create' || frame.event.fileKind === 'delete') {
    void queryClient.invalidateQueries({
      queryKey: sourceFilesTreeQueryKey(frame.sourceId),
      exact: false,
    });
  }
  if (!isLocalFileWrite(frame.sourceId, changedPath)) {
    void queryClient.invalidateQueries({
      queryKey: ['source-file-content', frame.sourceId, changedPath],
    });
  }
}
