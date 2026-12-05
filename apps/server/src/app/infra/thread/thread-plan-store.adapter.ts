import { Injectable } from '@harnesys/brix';
import { type Kysely, type Selectable, type Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type { ThreadPlanRow } from '../../domain/threads/thread-plan-row.ts';
import { ThreadPlanStorePort } from '../../domain/threads/thread-plan-store.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { conflictColumns } from '../persistence/org-sql.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB, ThreadPlansTable } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type ThreadPlanDbRow = Selectable<ThreadPlansTable>;

@Injectable()
export class ThreadPlanStoreAdapter extends ThreadPlanStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  async get(orgId: string, threadId: string): Promise<ThreadPlanRow | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('thread_plans')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .executeTakeFirst();
    return row === undefined ? null : toThreadPlanRow(row);
  }

  async upsert(
    orgId: string,
    threadId: string,
    snapshotJson: string,
    now: string,
  ): Promise<ThreadPlanRow> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const values = {
          org_id: orgId,
          thread_id: threadId,
          snapshot_json: snapshotJson,
          created_at: now,
          updated_at: now,
        };
        const row = await executor
          .insertInto('thread_plans')
          .values(values)
          .onConflict((oc) =>
            oc.columns(conflictColumns(session, ['thread_id'] as const)).doUpdateSet({
              org_id: orgId,
              snapshot_json: snapshotJson,
              updated_at: now,
            }),
          )
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`thread plan for ${threadId} was not stored`);
        }
        return toThreadPlanRow(row);
      },
      'thread plan upsert',
    );
  }

  async updateSnapshot(
    orgId: string,
    threadId: string,
    snapshotJson: string,
    now: string,
  ): Promise<ThreadPlanRow | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('thread_plans')
          .set({ snapshot_json: snapshotJson, updated_at: now })
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : toThreadPlanRow(row);
      },
      'thread plan snapshot update',
    );
  }

  async delete(orgId: string, threadId: string): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .deleteFrom('thread_plans')
          .where('org_id', '=', orgId)
          .where('thread_id', '=', threadId)
          .returning('thread_id')
          .executeTakeFirst();
        return row !== undefined;
      },
      'thread plan delete',
    );
  }
}

function toThreadPlanRow(row: ThreadPlanDbRow): ThreadPlanRow {
  return {
    orgId: row.org_id,
    threadId: row.thread_id,
    snapshotJson: row.snapshot_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
