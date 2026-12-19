import type { ProjectFileEntry } from '@harnesys/studio-shared';
import { isSameOrInsidePath, projectDirname } from '@/shared/lib/project-path.ts';

export type SourceTreeChangeKind = 'create' | 'delete';

export interface SourceTreeChange {
  kind: SourceTreeChangeKind;
  path: string;
}

/**
 * Applies a targeted batch of create/delete events to a cached flat tree.
 * Deleted paths drop their whole subtree; refreshed directory listings replace
 * only the direct children of those directories. Unrelated entry objects keep
 * their identity so memoized rows can skip re-rendering.
 */
export function patchSourceTreeEntries(
  entries: readonly ProjectFileEntry[],
  changes: readonly SourceTreeChange[],
  listings: ReadonlyMap<string, readonly ProjectFileEntry[]>,
): ProjectFileEntry[] {
  const deleted = changes.filter((change) => change.kind === 'delete').map((change) => change.path);
  let next = deleted.length
    ? entries.filter((entry) => !deleted.some((removed) => isSameOrInsidePath(entry.path, removed)))
    : [...entries];
  for (const [dir, children] of listings) {
    next = next.filter((entry) => projectDirname(entry.path) !== dir);
    next.push(...children);
  }
  const seen = new Set<string>();
  const deduped: ProjectFileEntry[] = [];
  for (const entry of next) {
    if (seen.has(entry.path)) {
      continue;
    }
    seen.add(entry.path);
    deduped.push(entry);
  }
  return deduped;
}
