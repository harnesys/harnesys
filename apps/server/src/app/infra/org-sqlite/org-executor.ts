import type { Kysely, Transaction } from 'kysely';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export function readExecutorFor(orgId: string, session: OrgSession): OrgExecutor {
  return kyselyExecutorFor(orgId, session);
}

export function writeExecutorFor(orgId: string, session: OrgSession): OrgExecutor {
  return transactionExecutorOf(orgId) ?? session.kysely;
}
