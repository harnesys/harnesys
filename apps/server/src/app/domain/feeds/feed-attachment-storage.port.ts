export abstract class FeedAttachmentStoragePort {
  abstract write(
    orgId: string,
    entryId: string,
    attachmentId: string,
    fileName: string,
    bytes: Uint8Array,
  ): Promise<string>;
  abstract read(orgId: string, relPath: string): Promise<Uint8Array | undefined>;
  abstract removeOne(orgId: string, entryId: string, attachmentId: string): Promise<void>;
}
