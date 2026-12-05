import type { Kysely, Transaction } from 'kysely';
import { BareOrgWriteException } from '../../domain/persistence/transaction.error.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export function readExecutorFor(
  orgId: string,
  session: { readonly kyselyReader: Kysely<OrgDB> },
): OrgExecutor {
  return kyselyExecutorFor(orgId, session);
}

export function writeExecutorFor(orgId: string): OrgExecutor {
  const transaction = transactionExecutorOf(orgId);
  if (transaction !== undefined) {
    return transaction;
  }
  throw new BareOrgWriteException(orgId);
}
