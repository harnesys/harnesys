import type { Kysely, Transaction } from 'kysely';
import { OrgTransactionPort } from '../../../../domain/persistence/org-transaction.port.ts';
import { readExecutorFor, writeExecutorFor } from '../../../org-sqlite/org-executor.ts';
import type { OrgSession } from '../../../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import type { OrgDB } from '../../../persistence/schema/org-db.ts';

export type WorkflowSqlExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function readWorkflowSql<T>(
  provider: PersistenceProvider,
  orgId: string,
  work: (executor: WorkflowSqlExecutor, session: OrgSession) => Promise<T>,
): Promise<T> {
  const session = await provider.openOrg(orgId);
  return await work(readExecutorFor(orgId, session), session);
}

export async function writeWorkflowSql<T>(
  provider: PersistenceProvider,
  transactions: OrgTransactionPort,
  orgId: string,
  label: string,
  work: (executor: WorkflowSqlExecutor, session: OrgSession) => Promise<T>,
): Promise<T> {
  return await transactions.runInTransaction(
    orgId,
    async () => {
      const session = await provider.openOrg(orgId);
      return await work(writeExecutorFor(orgId), session);
    },
    label,
  );
}
