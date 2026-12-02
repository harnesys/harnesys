import { Injectable } from '@harnesys/brix';
import { type Kysely, type Selectable, type Transaction } from 'kysely';
import type { ThreadPlanRow } from '../../domain/threads/thread-plan-row.ts';
import { ThreadPlanStorePort } from '../../domain/threads/thread-plan-store.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB, ThreadPlansTable } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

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

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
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
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const values = {
      org_id: orgId,
      thread_id: threadId,
      snapshot_json: snapshotJson,
      created_at: now,
      updated_at: now,
    };
    const row =
      session.dialect === 'postgres'
        ? await executor
            .insertInto('thread_plans')
            .values(values)
            .onConflict((oc) =>
              oc
                .columns(['org_id', 'thread_id'])
                .doUpdateSet({ snapshot_json: snapshotJson, updated_at: now }),
            )
            .returningAll()
            .executeTakeFirst()
        : await executor
            .insertInto('thread_plans')
            .values(values)
            .onConflict((oc) =>
              oc.column('thread_id').doUpdateSet({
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
  }

  async updateSnapshot(
    orgId: string,
    threadId: string,
    snapshotJson: string,
    now: string,
  ): Promise<ThreadPlanRow | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.writeExecutor(orgId, session)
      .updateTable('thread_plans')
      .set({ snapshot_json: snapshotJson, updated_at: now })
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .returningAll()
      .executeTakeFirst();
    return row === undefined ? null : toThreadPlanRow(row);
  }

  async delete(orgId: string, threadId: string): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.writeExecutor(orgId, session)
      .deleteFrom('thread_plans')
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .returning('thread_id')
      .executeTakeFirst();
    return row !== undefined;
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
