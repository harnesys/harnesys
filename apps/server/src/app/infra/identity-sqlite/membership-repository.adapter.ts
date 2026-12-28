import { Injectable } from '@harnesys/brix';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import type { UpsertMembershipInput } from '../../domain/identity/user-repository.port.ts';
import { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import type { MembershipsTable } from '../persistence/schema/identity-db.ts';
import {
  runIdentityTransaction,
  withIdentityExecutor,
  withIdentityReader,
} from '../persistence/transaction/identity-transaction.store.ts';

@Injectable()
export class MembershipRepositoryAdapter extends MembershipRepository {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async upsert(membership: UpsertMembershipInput): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      const capabilities = JSON.stringify(membership.capabilities);
      await executor
        .insertInto('memberships')
        .values({
          user_id: membership.userId,
          org_id: membership.orgId,
          capabilities_json: capabilities,
          updated_at: membership.updatedAt,
        })
        .onConflict((conflict) =>
          conflict.columns(['user_id', 'org_id']).doUpdateSet({
            capabilities_json: capabilities,
            updated_at: membership.updatedAt,
          }),
        )
        .execute();
    });
  }

  async findByUserAndOrg(userId: string, orgId: string): Promise<MembershipRecord | null> {
    return withIdentityReader(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('memberships')
        .selectAll()
        .where('user_id', '=', userId)
        .where('org_id', '=', orgId)
        .executeTakeFirst();
      return row ? mapMembership(row) : null;
    });
  }

  async listByUser(userId: string): Promise<MembershipRecord[]> {
    return withIdentityReader(this.identity, async (executor) => {
      const rows = await executor
        .selectFrom('memberships')
        .selectAll()
        .where('user_id', '=', userId)
        .execute();
      return rows.map(mapMembership);
    });
  }

  async listByOrg(orgId: string): Promise<MembershipRecord[]> {
    return withIdentityReader(this.identity, async (executor) => {
      const rows = await executor
        .selectFrom('memberships')
        .selectAll()
        .where('org_id', '=', orgId)
        .execute();
      return rows.map(mapMembership);
    });
  }

  async remove(userId: string, orgId: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .deleteFrom('memberships')
        .where('user_id', '=', userId)
        .where('org_id', '=', orgId)
        .execute();
    });
  }

  async upsertSync(membership: MembershipRecord): Promise<void> {
    await runIdentityTransaction(this.identity, async (trx) => {
      const existing = await trx
        .selectFrom('memberships')
        .selectAll()
        .where('user_id', '=', membership.userId)
        .where('org_id', '=', membership.orgId)
        .executeTakeFirst();
      if (existing && existing.updated_at >= membership.updatedAt) {
        return;
      }
      await this.upsert(membership);
    });
  }
}

function mapMembership(row: MembershipsTable): MembershipRecord {
  return {
    userId: row.user_id,
    orgId: row.org_id,
    capabilities: parseCapabilities(row.capabilities_json),
    updatedAt: row.updated_at,
  };
}

function parseCapabilities(json: string): string[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((entry): entry is string => typeof entry === 'string');
}
