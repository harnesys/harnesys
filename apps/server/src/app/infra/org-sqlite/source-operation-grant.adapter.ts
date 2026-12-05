import { Injectable } from '@harnesys/brix';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  type CreateSourceOperationGrantInput,
  SourceOperationGrantPort,
  type SourceOperationGrantRecord,
} from '../../domain/source/source-operation-grant.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';

@Injectable()
export class SourceOperationGrantAdapter extends SourceOperationGrantPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async create(input: CreateSourceOperationGrantInput): Promise<void> {
    await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        await writeExecutorFor(input.orgId)
          .insertInto('source_operation_grants')
          .values({
            org_id: input.orgId,
            operation_id: input.operationId,
            node_id: input.nodeId,
            source_id: input.sourceId,
            cred_ref: input.credRef,
            expires_at: input.expiresAt,
            consumed_at: null,
          })
          .execute();
      },
      'grant create',
    );
  }

  async consume(
    orgId: string,
    operationId: string,
    nodeId: string,
  ): Promise<SourceOperationGrantRecord | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const now = new Date().toISOString();
        const row = await writeExecutorFor(orgId)
          .updateTable('source_operation_grants')
          .set({ consumed_at: now })
          .where('org_id', '=', orgId)
          .where('operation_id', '=', operationId)
          .where('node_id', '=', nodeId)
          .where('consumed_at', 'is', null)
          .where('expires_at', '>', now)
          .returning([
            'operation_id',
            'org_id',
            'node_id',
            'source_id',
            'cred_ref',
            'expires_at',
            'consumed_at',
          ])
          .executeTakeFirst();
        if (!row) {
          return null;
        }
        return {
          operationId: row.operation_id,
          orgId: row.org_id,
          nodeId: row.node_id,
          sourceId: row.source_id,
          credRef: row.cred_ref,
          expiresAt: row.expires_at,
          consumedAt: row.consumed_at,
        };
      },
      'grant consume',
    );
  }
}
