import { Injectable } from '@harnesys/brix';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  SourceBackupSelectionPort,
  type SourceBackupSelectionRecord,
} from '../../domain/source/source-backup-selection.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

@Injectable()
export class SourceBackupSelectionAdapter extends SourceBackupSelectionPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listForOrg(orgId: string): Promise<SourceBackupSelectionRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('source_backup_selection')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map((row) => ({
      orgId: row.org_id,
      sourceId: row.source_id,
      include: row.include === 1,
      updatedAt: row.updated_at,
    }));
  }

  async setInclude(
    orgId: string,
    sourceId: string,
    include: boolean,
    updatedAt: string,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .insertInto('source_backup_selection')
          .values({
            org_id: orgId,
            source_id: sourceId,
            include: include ? 1 : 0,
            updated_at: updatedAt,
          })
          .onConflict((conflict) =>
            conflict
              .columns(['org_id', 'source_id'])
              .doUpdateSet({ include: include ? 1 : 0, updated_at: updatedAt }),
          )
          .execute();
      },
      'source backup selection set',
    );
  }

  async ensureWorkspaceRow(orgId: string, sourceId: string, updatedAt: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .insertInto('source_backup_selection')
          .values({
            org_id: orgId,
            source_id: sourceId,
            include: 1,
            updated_at: updatedAt,
          })
          .onConflict((conflict) =>
            conflict
              .columns(['org_id', 'source_id'])
              .doUpdateSet({ include: 1, updated_at: updatedAt }),
          )
          .execute();
      },
      'source backup selection workspace',
    );
  }

  async removeForSource(orgId: string, sourceId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('source_backup_selection')
          .where('org_id', '=', orgId)
          .where('source_id', '=', sourceId)
          .execute();
      },
      'source backup selection remove',
    );
  }
}
