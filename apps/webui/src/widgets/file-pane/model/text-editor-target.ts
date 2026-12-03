import { type FileRef, fileRefKey } from '@/features/open-file';
import { ApiError } from '@/shared/api';

export function isBinaryContentError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 415;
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
