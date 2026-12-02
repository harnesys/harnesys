import type { AttachmentInsert, AttachmentRecord } from './attachment.ts';

export abstract class AttachmentRepositoryPort {
  abstract listByThread(orgId: string, threadId: string): Promise<AttachmentRecord[]>;
  abstract findById(orgId: string, id: string): Promise<AttachmentRecord | undefined>;
  abstract insert(orgId: string, rec: AttachmentInsert): Promise<AttachmentRecord>;
  abstract removeByThread(orgId: string, threadId: string): Promise<void>;
}
