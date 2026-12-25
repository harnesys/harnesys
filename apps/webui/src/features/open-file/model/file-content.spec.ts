import { describe, expect, test } from 'bun:test';
import { blobContentBackend, fileRefKind, isTextFileRef, textContentBackend } from './file-content';
import { type FeedAttachmentFileRef, fileRefKey, fileRefProjectId } from './file-ref';

function feedRef(patch: Partial<FeedAttachmentFileRef> = {}): FeedAttachmentFileRef {
  return {
    source: 'feed-attachment',
    orgId: 'org-1',
    entryId: 'entry-1',
    attachmentId: 'att-1',
    name: 'notes.md',
    mediaType: 'text/markdown',
    ...patch,
  };
}

describe('feed attachment file refs', () => {
  test('build stable keys and resolve the org as project', () => {
    const ref = feedRef();
    expect(fileRefKey(ref)).toBe('feed-att:org-1:entry-1:att-1');
    expect(fileRefProjectId(ref, 'fallback')).toBe('org-1');
    expect(fileRefKind(ref)).toBe('text');
    expect(fileRefKind(feedRef({ name: 'photo.png', mediaType: 'image/png' }))).toBe('image');
    expect(isTextFileRef(ref)).toBe(true);
  });

  test('text and blob backends load through the feed attachment endpoint', () => {
    const ref = feedRef();
    expect(textContentBackend(ref)).toMatchObject({
      key: 'feed-att:org-1:entry-1:att-1',
      queryKey: ['feed-attachment-text', 'org-1', 'entry-1', 'att-1'],
    });
    expect(blobContentBackend(ref).key).toBe('feed-att:org-1:entry-1:att-1');
  });
});
