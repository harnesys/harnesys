import { Injectable } from '@harnesys/brix';
import {
  type InsertUserInviteInput,
  type UserInviteRecord,
  UserInviteStore,
} from '../../domain/identity/user-invite-repository.port.ts';
import { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import type { UserInvitesTable } from '../persistence/schema/identity-db.ts';
import { withIdentityExecutor } from '../persistence/transaction/identity-transaction.store.ts';

@Injectable()
export class UserInviteRepositoryAdapter extends UserInviteStore {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async insert(invite: InsertUserInviteInput): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .insertInto('user_invites')
        .values({
          id: invite.id,
          org_id: invite.orgId,
          code: invite.code,
          code_hash: invite.codeHash,
          capabilities_json: JSON.stringify(invite.capabilities),
          created_at: invite.createdAt,
          expires_at: invite.expiresAt,
          used_at: null,
          created_by: invite.createdBy,
        })
        .execute();
    });
  }

  async findByCodeHash(codeHash: string): Promise<UserInviteRecord | null> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('user_invites')
        .selectAll()
        .where('code_hash', '=', codeHash)
        .executeTakeFirst();
      return row ? mapInvite(row) : null;
    });
  }

  async markUsed(id: string, usedAt: string): Promise<boolean> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const claimed = await executor
        .updateTable('user_invites')
        .set({ used_at: usedAt })
        .where('id', '=', id)
        .where('used_at', 'is', null)
        .returning('id')
        .executeTakeFirst();
      return claimed !== undefined;
    });
  }

  async listByOrg(orgId: string): Promise<UserInviteRecord[]> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const rows = await executor
        .selectFrom('user_invites')
        .selectAll()
        .where('org_id', '=', orgId)
        .orderBy('created_at', 'desc')
        .execute();
      return rows.map(mapInvite);
    });
  }

  async remove(orgId: string, inviteId: string): Promise<boolean> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const removed = await executor
        .deleteFrom('user_invites')
        .where('id', '=', inviteId)
        .where('org_id', '=', orgId)
        .where('used_at', 'is', null)
        .returning('id')
        .execute();
      return removed.length > 0;
    });
  }

  async removePendingByOrg(orgId: string): Promise<number> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const removed = await executor
        .deleteFrom('user_invites')
        .where('org_id', '=', orgId)
        .where('used_at', 'is', null)
        .returning('id')
        .execute();
      return removed.length;
    });
  }
}

function mapInvite(row: UserInvitesTable): UserInviteRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    code: row.code,
    codeHash: row.code_hash,
    capabilities: parseCapabilities(row.capabilities_json),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    createdBy: row.created_by,
  };
}

function parseCapabilities(json: string): string[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((entry): entry is string => typeof entry === 'string');
}
