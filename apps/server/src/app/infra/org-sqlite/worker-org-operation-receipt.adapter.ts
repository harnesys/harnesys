import { Injectable } from '@harnesys/brix';
import { WorkerOrgOperationReceiptPort } from '../../domain/fleet/worker-org-operation-receipt.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

@Injectable()
export class WorkerOrgOperationReceiptAdapter extends WorkerOrgOperationReceiptPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async find(orgId: string, runId: string, operationId: string): Promise<unknown | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('worker_org_operation_receipts')
      .select('result_json')
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .where('operation_id', '=', operationId)
      .executeTakeFirst();
    return row === undefined ? null : parseResult(row.result_json);
  }

  async save(orgId: string, runId: string, operationId: string, result: unknown): Promise<unknown> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const resultJson = JSON.stringify(result ?? null);
        const inserted = await executor
          .insertInto('worker_org_operation_receipts')
          .values({
            org_id: orgId,
            run_id: runId,
            operation_id: operationId,
            result_json: resultJson,
            created_at: new Date().toISOString(),
          })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'run_id', 'operation_id']).doNothing(),
          )
          .returning('result_json')
          .executeTakeFirst();
        if (inserted !== undefined) {
          return parseResult(inserted.result_json);
        }
        const existing = await executor
          .selectFrom('worker_org_operation_receipts')
          .select('result_json')
          .where('org_id', '=', orgId)
          .where('run_id', '=', runId)
          .where('operation_id', '=', operationId)
          .executeTakeFirst();
        if (existing === undefined) {
          throw new Error(`worker org operation receipt vanished: ${runId}/${operationId}`);
        }
        return parseResult(existing.result_json);
      },
      'worker receipt save',
    );
  }
}

function parseResult(json: string): unknown {
  return JSON.parse(json) as unknown;
}
