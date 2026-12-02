import { Injectable } from '@harnesys/brix';
import { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

@Injectable()
export class OrgConfigRevisionAdapter extends OrgConfigRevisionPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async get(orgId: string): Promise<{ revision: number; contentHash: string }> {
    const session = await this.provider.openOrg(orgId);
    const row = await session.kysely
      .selectFrom('org_config_revisions')
      .select(['revision', 'content_hash'])
      .where('org_id', '=', orgId)
      .executeTakeFirst();
    return {
      revision: row?.revision ?? 0,
      contentHash: row?.content_hash ?? '',
    };
  }

  async sync(orgId: string, contentHash: string): Promise<{ revision: number; bumped: boolean }> {
    let attempt = 0;
    while (true) {
      try {
        return await this.syncOnce(orgId, contentHash);
      } catch (error) {
        if (attempt === 0 && isUniqueViolation(error)) {
          attempt += 1;
          continue;
        }
        throw error;
      }
    }
  }

  private syncOnce(
    orgId: string,
    contentHash: string,
  ): Promise<{ revision: number; bumped: boolean }> {
    return this.transactions.runInTransaction(orgId, async () => {
      const session = await this.provider.openOrg(orgId);
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      const now = new Date().toISOString();
      const row = await rowLocked(
        executor.selectFrom('org_config_revisions').selectAll().where('org_id', '=', orgId),
        session.dialect,
      ).executeTakeFirst();
      if (!row) {
        await executor
          .insertInto('org_config_revisions')
          .values({ org_id: orgId, revision: 1, content_hash: contentHash, updated_at: now })
          .execute();
        return { revision: 1, bumped: true };
      }
      if (row.content_hash === contentHash) {
        return { revision: row.revision, bumped: false };
      }
      const revision = row.revision + 1;
      await executor
        .updateTable('org_config_revisions')
        .set({ revision, content_hash: contentHash, updated_at: now })
        .where('org_id', '=', orgId)
        .execute();
      return { revision, bumped: true };
    });
  }
}
