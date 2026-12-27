import { type FileRef, fileRefKey } from '@/features/open-file';
import { ApiError } from '@/shared/api';

export function isBinaryContentError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 415;
}

export function lspStatusHintFor(
  isProject: boolean,
  worktreeId: string | undefined,
): string | undefined {
  if (!isProject) {
    return 'Attached files are not linked to language servers';
  }
  if (worktreeId) {
    return 'Worktree files are not linked to language servers';
  }
  return undefined;
}

export function editorModelPath(target: FileRef): string {
  if (target.source === 'project') {
    return `file:///${target.path.replace(/^\/+/, '')}`;
  }
  if (target.source === 'thread') {
    return `file:///_threads/${target.threadId}/${target.path.replace(/^\/+/, '')}`;
  }
  return `file:///_attachments/${fileRefKey(target)}`;
}
