import { describe, expect, test } from 'bun:test';
import { FeedAttachmentStoragePort } from '../../domain/feeds/feed-attachment-storage.port.ts';
import { CreateFeedUseCase } from './create-feed.use-case.ts';
import { DeleteFeedAttachmentUseCase } from './delete-feed-attachment.use-case.ts';
import { ALICE, MemoryFeedStore, ORG, RecordingNotifier } from './feeds.use-case.fakes.ts';
import { feedBody, ruleWith } from './feeds.use-case.fixtures.ts';
import { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';
import { UploadFeedAttachmentUseCase } from './upload-feed-attachment.use-case.ts';

class MemoryAttachmentStorage extends FeedAttachmentStoragePort {
  readonly files = new Map<string, Uint8Array>();

  override async write(
    _orgId: string,
    entryId: string,
    attachmentId: string,
    fileName: string,
    bytes: Uint8Array,
  ): Promise<string> {
    const path = `feeds/${entryId}/attachments/${attachmentId}/${fileName}`;
    this.files.set(path, new Uint8Array(bytes));
    return path;
  }

  override async read(_orgId: string, relPath: string): Promise<Uint8Array | undefined> {
    return this.files.get(relPath);
  }

  override async removeOne(_orgId: string, entryId: string, attachmentId: string): Promise<void> {
    const prefix = `feeds/${entryId}/attachments/${attachmentId}/`;
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(prefix)) {
        this.files.delete(key);
      }
    }
  }
}

describe('feed attachment author access', () => {
  test('agent author can attach to and remove from an entry in another user personal feed', async () => {
    const store = new MemoryFeedStore();
    const notifier = new RecordingNotifier();
    const storage = new MemoryAttachmentStorage();
    const createFeed = new CreateFeedUseCase(store, notifier);
    const publisher = new PublishFeedEntryUseCase(store, notifier);
    const upload = new UploadFeedAttachmentUseCase(store, storage, notifier);
    const remove = new DeleteFeedAttachmentUseCase(store, storage, notifier);
    const personal = await createFeed.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: false,
      body: feedBody('personal', ruleWith({ eventTypes: ['agent.post'] }), 'Alice reports'),
    });
    const posted = await publisher.execute({
      orgId: ORG,
      actorId: 'actor-agent-1',
      actorKind: 'agent',
      actorLabel: 'Agent One',
      eventType: 'agent.post',
      title: 'Private report',
      targetFeedIds: [personal.id],
    });
    expect(posted.deliveredFeedIds).toEqual([personal.id]);

    const attachment = await upload.execute({
      orgId: ORG,
      entryId: posted.entryId,
      name: 'evidence.txt',
      mediaType: 'text/plain',
      bytes: new TextEncoder().encode('hi'),
      actorId: 'actor-agent-1',
      canWrite: true,
      canManageShared: false,
    });
    expect(attachment.name).toBe('evidence.txt');
    expect(await store.listAttachments(ORG, [posted.entryId])).toHaveLength(1);

    await remove.execute({
      orgId: ORG,
      entryId: posted.entryId,
      attachmentId: attachment.id,
      actorId: 'actor-agent-1',
      canWrite: true,
      canManageShared: false,
    });
    expect(await store.listAttachments(ORG, [posted.entryId])).toHaveLength(0);
  });
});
