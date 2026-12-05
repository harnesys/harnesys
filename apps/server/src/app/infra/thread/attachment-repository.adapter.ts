import { Injectable } from '@harnesys/brix';
import type { Selectable } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type {
  AttachmentInsert,
  AttachmentKind,
  AttachmentRecord,
} from '../../domain/thread/attachment.ts';
import { AttachmentRepositoryPort } from '../../domain/thread/attachment-repository.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { AttachmentsTable } from '../persistence/schema/org-db.ts';

type AttachmentRow = Selectable<AttachmentsTable>;

@Injectable()
export class AttachmentRepositoryAdapter extends AttachmentRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listByThread(orgId: string, threadId: string): Promise<AttachmentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('attachments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .orderBy('created_at', 'asc')
      .execute();
    return rows.map(toAttachment);
  }

  async findById(orgId: string, id: string): Promise<AttachmentRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('attachments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toAttachment(row);
  }

  async insert(orgId: string, rec: AttachmentInsert): Promise<AttachmentRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .insertInto('attachments')
          .values({
            id: rec.id,
            org_id: orgId,
            thread_id: rec.threadId,
            name: rec.name,
            media_type: rec.mediaType,
            kind: rec.kind,
            size_bytes: rec.sizeBytes,
            path: rec.path ?? null,
            created_at: rec.createdAt,
          })
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`attachment ${rec.id} was not stored`);
        }
        return toAttachment(row);
      },
      'attachment insert',
    );
  }

  async removeByThread(orgId: string, threadId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('attachments')
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .execute();
      },
      'attachment remove by thread',
    );
  }
}

function toAttachment(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    threadId: row.thread_id,
    name: row.name,
    mediaType: row.media_type,
    kind: row.kind as AttachmentKind,
    sizeBytes: row.size_bytes,
    path: row.path ?? null,
    createdAt: row.created_at,
  };
}
