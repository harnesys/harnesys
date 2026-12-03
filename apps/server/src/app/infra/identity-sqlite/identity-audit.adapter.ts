import { Injectable } from '@harnesys/brix';
import { IdentityAudit, type IdentityAuditRow } from '../../domain/identity/identity-audit.port.ts';
import { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import { withIdentityExecutor } from '../persistence/transaction/identity-transaction.store.ts';

@Injectable()
export class IdentityAuditAdapter extends IdentityAudit {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async append(row: IdentityAuditRow): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .insertInto('identity_audit')
        .values({
          id: row.id,
          at: row.at,
          actor_kind: row.actorKind,
          actor_id: row.actorId,
          action: row.action,
          result: row.result,
          reason: row.reason,
        })
        .execute();
    });
  }
}
