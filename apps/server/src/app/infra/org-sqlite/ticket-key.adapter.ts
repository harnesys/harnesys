import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import { mintOpaqueToken } from '../../application/identity/mint-token.ts';
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class TicketKeyStoreAdapter extends TicketKeyStore {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async get(orgId: string): Promise<string | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('org_ticket_keys')
      .select('key')
      .where('org_id', '=', orgId)
      .executeTakeFirst();
    return row?.key ?? null;
  }

  async ensure(orgId: string): Promise<string> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const existing = await executor
      .selectFrom('org_ticket_keys')
      .select('key')
      .where('org_id', '=', orgId)
      .executeTakeFirst();
    if (existing) {
      return existing.key;
    }
    const key = mintOpaqueToken();
    await executor
      .insertInto('org_ticket_keys')
      .values({
        org_id: orgId,
        key,
        created_at: new Date().toISOString(),
        rotated_at: null,
      })
      .execute();
    return key;
  }

  async rotate(orgId: string): Promise<string> {
    const session = await this.provider.openOrg(orgId);
    const now = new Date().toISOString();
    const key = mintOpaqueToken();
    await this.writeExecutor(orgId, session)
      .insertInto('org_ticket_keys')
      .values({
        org_id: orgId,
        key,
        created_at: now,
        rotated_at: null,
      })
      .onConflict((conflict) => conflict.column('org_id').doUpdateSet({ key, rotated_at: now }))
      .execute();
    return key;
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }
}
