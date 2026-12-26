import type { ProjectFileEntry, SessionEvent } from '@harnesys/studio-shared';
import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { Agent } from '@/entities/agent';
import { useProjects } from '@/entities/project';
import { useSessionStore } from '@/entities/session';
import { getActiveOrgId } from '@/shared/api/active-org';
import { getSourceLocation, sourceLocationQueryKey } from '@/shared/api/source-location';
import { sourceFilesTreeQueryOptions } from '@/shared/api/source-tree-cache';
import { isValidEntityRef } from '@/shared/lib/entity-kinds';
export type FileOptionSource = 'upload' | 'attachment' | 'source';
export interface FileOption {
  ref: string;
  source: FileOptionSource;
  sourceName?: string;
  abs?: string;
}
export interface ComposerFileOptions {
  options: FileOption[];
  loading: boolean;
}
const attachmentKeyCache = new WeakMap<SessionEvent[], string>();

function attachmentKeyOf(events: SessionEvent[] | undefined): string {
  if (!events || events.length === 0) {
    return '';
  }
  const cached = attachmentKeyCache.get(events);
  if (cached !== undefined) {
    return cached;
  }
  const names: string[] = [];
  for (const event of events) {
    if (event.type !== 'user') {
      continue;
    }
    for (const attachment of event.attachments ?? []) {
      names.push(attachment.name);
    }
  }
  const key = names.join('\u0000');
  attachmentKeyCache.set(events, key);
  return key;
}

export function useComposerFileOptions(
  threadId: string | null,
  agent: Agent | null,
  pendingNames: string[],
): ComposerFileOptions {
  const attachmentKey = useSessionStore((state) =>
    attachmentKeyOf(threadId ? state.events[threadId] : undefined),
  );
  const sharedSourceIds = agent?.sharedSourceIds ?? [];
  const orgId = getActiveOrgId();
  const projects = useProjects().data ?? [];
  const sourceNameById = new Map(projects.map((project) => [project.id, project.name]));
  const trees = useQueries({
    queries: sharedSourceIds.map((sourceId) => ({
      ...sourceFilesTreeQueryOptions(sourceId, { includeHidden: false }),
      enabled: Boolean(orgId),
    })),
  });
  const locations = useQueries({
    queries: sharedSourceIds.map((sourceId) => ({
      queryKey: sourceLocationQueryKey(sourceId),
      queryFn: () => getSourceLocation(sourceId),
      enabled: Boolean(orgId),
      staleTime: 600000,
    })),
  });
  const absRootBySourceId = new Map<string, string>();
  sharedSourceIds.forEach((sourceId, index) => {
    const root = locations[index]?.data?.path;
    if (root) {
      absRootBySourceId.set(sourceId, root);
    }
  });
  const options = useMemo<FileOption[]>(() => {
    const seen = new Set<string>();
    const next: FileOption[] = [];
    const push = (ref: string, source: FileOptionSource, sourceName?: string, abs?: string) => {
      const key = `${source}:${ref}`;
      if (!ref || !isValidEntityRef('file', ref) || seen.has(key)) {
        return;
      }
      seen.add(key);
      next.push({ ref, source, sourceName, ...(abs ? { abs } : {}) });
    };
    for (const name of pendingNames) {
      push(name, 'upload');
    }
    if (attachmentKey !== '') {
      for (const name of attachmentKey.split('\u0000')) {
        push(name, 'attachment');
      }
    }
    sharedSourceIds.forEach((sourceId, index) => {
      const sourceName = sourceNameById.get(sourceId);
      const absRoot = absRootBySourceId.get(sourceId);
      for (const path of filePathsFromTree(trees[index]?.data ?? [])) {
        push(
          sourceName ? `${sourceName}/${path}` : path,
          'source',
          sourceName,
          absRoot ? `${absRoot}/${path}` : undefined,
        );
      }
    });
    return next;
  }, [pendingNames, attachmentKey, trees, sharedSourceIds, sourceNameById, absRootBySourceId]);
  return { options, loading: trees.some((tree) => tree.isPending) };
}
function filePathsFromTree(entries: ProjectFileEntry[]): string[] {
  const out: string[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'file') {
      continue;
    }
    if (entry.path.split('/').some((segment) => segment.startsWith('.'))) {
      continue;
    }
    out.push(entry.path);
  }
  return out;
}
