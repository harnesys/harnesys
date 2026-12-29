import { isAbsolute, relative, sep } from 'node:path';
import type { SourcePathEntry } from '../../../../domain/source/source-path-registry.port.ts';
import { canonicalizeTargetPath } from './files-path.ts';

export type FileChatLink =
  | { source: 'thread'; threadId: string; path: string }
  | { source: 'project'; projectId: string; path: string; worktreeId?: string };

/** A chat link to a file that already exists. Nothing is copied. */
export async function fileChatLinkOf(input: {
  absolute: string;
  threadId: string;
  threadDir: string;
  sources: readonly SourcePathEntry[];
}): Promise<FileChatLink | null> {
  const threadRel = relativeInside(input.threadDir, input.absolute);
  if (threadRel !== null) {
    return { source: 'thread', threadId: input.threadId, path: threadRel };
  }
  let best: { root: string; entry: SourcePathEntry; path: string } | undefined;
  for (const entry of input.sources) {
    if (entry.state !== 'ready' || !isAbsolute(entry.path)) {
      continue;
    }
    const root = await canonicalizeTargetPath(entry.path).catch(() => null);
    if (root === null) {
      continue;
    }
    const path = relativeInside(root, input.absolute);
    if (path === null) {
      continue;
    }
    if (best === undefined || root.length > best.root.length) {
      best = { root, entry, path };
    }
  }
  if (best === undefined) {
    return null;
  }
  return {
    source: 'project',
    projectId: best.entry.sourceId,
    path: best.path,
    ...(best.entry.worktreeId === null ? {} : { worktreeId: best.entry.worktreeId }),
  };
}

function relativeInside(root: string, candidate: string): string | null {
  const rel = relative(root, candidate);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return null;
  }
  return rel.split(sep).join('/');
}
