import { Injectable } from '@harnesys/brix';
import { OrgTransactionPort } from '../../../../domain/persistence/org-transaction.port.ts';
import { WorkflowConflict } from '../../../../domain/workflow/definition/workflow-definition.error.ts';
import { writeExecutorFor } from '../../../org-sqlite/org-executor.ts';
import { lockRow } from '../../../persistence/org-sql.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import {
  WorkflowDefinitionArchivePort,
  type WorkflowDefinitionArchiveStatus,
} from './workflow-definition-archive.port.ts';

@Injectable()
export class WorkflowDefinitionArchiveSqlAdapter extends WorkflowDefinitionArchivePort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  override async setStatus(
    orgId: string,
    workflowId: string,
    status: WorkflowDefinitionArchiveStatus,
    updatedAt: string,
    archivedAt?: string | null,
  ): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const row = await lockRow(
          executor
            .selectFrom('workflow_definitions')
            .select(['id', 'archived_at'])
            .where('org_id', '=', orgId)
            .where('id', '=', workflowId),
          session,
        ).executeTakeFirst();
        if (row === undefined) {
          throw new WorkflowConflict('workflow_not_found', { workflowId });
        }
        const nextArchivedAt =
          status === 'archived' ? (archivedAt ?? row.archived_at ?? updatedAt) : null;
        await executor
          .updateTable('workflow_definitions')
          .set({ status, archived_at: nextArchivedAt, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', workflowId)
          .execute();
      },
      'workflow definition archive',
    );
  }
}
