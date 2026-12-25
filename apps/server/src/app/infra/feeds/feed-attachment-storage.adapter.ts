import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { FeedAttachmentStoragePort } from '../../domain/feeds/feed-attachment-storage.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { sanitizeFileName } from '../../domain/thread/attachment.ts';

@Injectable()
export class FeedAttachmentStorageAdapter extends FeedAttachmentStoragePort {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  override async write(
    orgId: string,
    entryId: string,
    attachmentId: string,
    fileName: string,
    bytes: Uint8Array,
  ): Promise<string> {
    const safeName = sanitizeFileName(fileName);
    const relPath = `feeds/${entryId}/attachments/${attachmentId}/${safeName}`;
    const absPath = join(this.layout.orgDataDir(orgId), relPath);
    await mkdir(dirname(absPath), { recursive: true });
    await writeFile(absPath, bytes);
    return relPath;
  }

  override async read(orgId: string, relPath: string): Promise<Uint8Array | undefined> {
    try {
      return new Uint8Array(await readFile(join(this.layout.orgDataDir(orgId), relPath)));
    } catch {
      return undefined;
    }
  }

  override async removeOne(orgId: string, entryId: string, attachmentId: string): Promise<void> {
    await rm(join(this.layout.orgDataDir(orgId), 'feeds', entryId, 'attachments', attachmentId), {
      recursive: true,
      force: true,
    });
  }
}
