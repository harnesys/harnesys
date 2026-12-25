import {
  ApiError,
  loadIssueAttachment,
  loadThreadAttachment,
  loadThreadFileContent,
  readThreadFileText,
  threadAttachmentQueryKey,
  threadFileQueryKey,
  writeThreadFileContent,
} from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { loadFeedAttachment } from '@/shared/api/feeds';
import {
  loadProjectFileBlob,
  readProjectFileText,
  sourceFileContentQueryKey,
  writeProjectFileContent,
} from '@/shared/api/files';
import { decodeTextBytes } from '@/shared/lib/text-encoding';
import { type OpenFileKind, openFileKind } from './file-kind';
import { type FileRef, fileRefKey, fileRefPath } from './file-ref';

export interface TextContentBackend {
  key: string;
  queryKey: readonly unknown[];
  read: () => Promise<string>;
  write?: (content: string) => Promise<void>;
}

export interface WritableTextContentBackend extends TextContentBackend {
  write: (content: string) => Promise<void>;
}

export interface BlobContentBackend {
  key: string;
  load: () => Promise<Blob>;
}

export function textContentBackend(ref: FileRef): TextContentBackend | null {
  if (ref.source === 'project') {
    return {
      key: ref.worktreeId ? `${ref.worktreeId}:${ref.path}` : ref.path,
      queryKey: sourceFileContentQueryKey(ref.projectId, ref.path, ref.worktreeId),
      read: () => readProjectFileText(ref.projectId, ref.path, ref.worktreeId),
      write: async (content) => {
        await writeProjectFileContent(ref.projectId, {
          path: ref.path,
          content,
          ...(ref.worktreeId ? { worktreeId: ref.worktreeId } : {}),
        });
      },
    };
  }
  if (ref.source === 'thread') {
    return {
      key: `thread:${ref.threadId}:${ref.path}`,
      queryKey: threadFileQueryKey(ref.threadId, ref.path),
      read: () => readThreadFileText(ref.threadId, ref.path),
      write: async (content) => {
        await writeThreadFileContent(ref.threadId, ref.path, content);
      },
    };
  }
  if (ref.source === 'thread-attachment') {
    return {
      key: fileRefKey(ref),
      queryKey: ['thread-attachment-text', ref.threadId, ref.attachmentId],
      read: async () => readBlobText(await loadThreadAttachment(ref.threadId, ref.attachmentId)),
    };
  }
  if (ref.source === 'issue-attachment') {
    return {
      key: fileRefKey(ref),
      queryKey: ['issue-attachment-text', ref.issueId, ref.attachmentId],
      read: async () => {
        const orgId = getActiveOrgId();
        if (!orgId) {
          throw new Error('active org required');
        }
        return readBlobText(await loadIssueAttachment(orgId, ref.issueId, ref.attachmentId));
      },
    };
  }
  if (ref.source === 'feed-attachment') {
    return {
      key: fileRefKey(ref),
      queryKey: ['feed-attachment-text', ref.orgId, ref.entryId, ref.attachmentId],
      read: async () =>
        readBlobText(await loadFeedAttachment(ref.orgId, ref.entryId, ref.attachmentId)),
    };
  }
  return null;
}

export function writableTextContentBackend(ref: FileRef): WritableTextContentBackend | null {
  const backend = textContentBackend(ref);
  if (backend?.write === undefined) {
    return null;
  }
  return { ...backend, write: backend.write };
}

export function blobContentBackend(ref: FileRef): BlobContentBackend {
  if (ref.source === 'project') {
    return {
      key: `${ref.projectId}:${ref.path}:${ref.worktreeId ?? ''}`,
      load: () => loadProjectFileBlob(ref.projectId, ref.path, ref.worktreeId),
    };
  }
  if (ref.source === 'thread') {
    return {
      key: threadFileQueryKey(ref.threadId, ref.path).join(':'),
      load: () => loadThreadFileContent(ref.threadId, ref.path),
    };
  }
  if (ref.source === 'thread-attachment') {
    return {
      key: threadAttachmentQueryKey(ref.threadId, ref.attachmentId).join(':'),
      load: () => loadThreadAttachment(ref.threadId, ref.attachmentId),
    };
  }
  if (ref.source === 'feed-attachment') {
    return {
      key: fileRefKey(ref),
      load: () => loadFeedAttachment(ref.orgId, ref.entryId, ref.attachmentId),
    };
  }
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new Error('active org required');
  }
  return {
    key: `issue-att:${ref.issueId}:${ref.attachmentId}`,
    load: () => loadIssueAttachment(orgId, ref.issueId, ref.attachmentId),
  };
}

export function fileRefKind(ref: FileRef): OpenFileKind {
  if (
    ref.source === 'thread-attachment' ||
    ref.source === 'issue-attachment' ||
    ref.source === 'feed-attachment'
  ) {
    return kindFromMediaType(ref.mediaType, ref.name);
  }
  return openFileKind(fileRefPath(ref));
}

export function isTextFileRef(ref: FileRef): boolean {
  return textContentBackend(ref) !== null && fileRefKind(ref) === 'text';
}

async function readBlobText(blob: Blob): Promise<string> {
  const text = decodeTextBytes(await blob.arrayBuffer());
  if (text.includes('\u0000')) {
    throw new ApiError(415, 'Binary content cannot be shown as text');
  }
  return text;
}

function kindFromMediaType(mediaType: string, name: string): OpenFileKind {
  if (mediaType === 'image/svg+xml') {
    return 'text';
  }
  if (mediaType.startsWith('image/')) {
    return 'image';
  }
  if (mediaType.startsWith('video/')) {
    return 'video';
  }
  if (mediaType.startsWith('audio/')) {
    return 'audio';
  }
  if (mediaType === 'application/pdf') {
    return 'pdf';
  }
  if (mediaType === 'text/csv') {
    return 'text';
  }
  const byName = openFileKind(name);
  return byName === 'text' ? 'text' : byName;
}
