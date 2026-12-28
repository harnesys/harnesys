import { Injectable } from '@harnesys/brix';
import { SessionRotationLostException } from '../../domain/identity/identity.error.ts';
import {
  type ActiveAuthContext,
  type ActiveUserSessionRow,
  type ConsumedRefreshRecord,
  type CreateFamilyInput,
  type RotatedSessionInput,
  type SessionRecord,
  SessionStore,
} from '../../domain/identity/session-store.port.ts';
import { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import type { ConsumedRefreshesTable, SessionsTable } from '../persistence/schema/identity-db.ts';
import {
  runIdentityTransaction,
  withIdentityExecutor,
  withIdentityReader,
} from '../persistence/transaction/identity-transaction.store.ts';

@Injectable()
export class SessionStoreAdapter extends SessionStore {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async createFamily(input: CreateFamilyInput): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .insertInto('sessions')
        .values({
          id: input.id,
          family_id: input.familyId,
          user_id: input.userId,
          org_id: input.orgId,
          refresh_hash: input.refreshHash,
          access_hash: input.accessHash,
          created_at: input.createdAt,
          last_used_at: input.lastUsedAt,
          expires_at: input.expiresAt,
          absolute_expires_at: input.absoluteExpiresAt,
          revoked_at: null,
          revoked_reason: null,
        })
        .onConflict((conflict) => conflict.column('id').doNothing())
        .execute();
    });
  }

  async rotate(session: RotatedSessionInput, oldRefreshHash: string): Promise<void> {
    await runIdentityTransaction(this.identity, async (trx) => {
      const previous = await trx
        .deleteFrom('sessions')
        .where('refresh_hash', '=', oldRefreshHash)
        .where('revoked_at', 'is', null)
        .returning(['id', 'family_id'])
        .executeTakeFirst();
      if (!previous) {
        throw new SessionRotationLostException();
      }
      await trx
        .insertInto('consumed_refreshes')
        .values({
          refresh_hash: oldRefreshHash,
          family_id: previous.family_id,
          consumed_at: session.lastUsedAt,
        })
        .onConflict((conflict) => conflict.column('refresh_hash').doNothing())
        .execute();
      await trx
        .insertInto('sessions')
        .values({
          id: session.id,
          family_id: session.familyId,
          user_id: session.userId,
          org_id: session.orgId,
          refresh_hash: session.refreshHash,
          access_hash: session.accessHash,
          created_at: session.lastUsedAt,
          last_used_at: session.lastUsedAt,
          expires_at: session.expiresAt,
          absolute_expires_at: session.absoluteExpiresAt,
          revoked_at: null,
          revoked_reason: null,
        })
        .onConflict((conflict) => conflict.column('id').doNothing())
        .execute();
    });
  }

  async consumeRefresh(refreshHash: string, familyId: string, consumedAt: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .insertInto('consumed_refreshes')
        .values({ refresh_hash: refreshHash, family_id: familyId, consumed_at: consumedAt })
        .onConflict((conflict) => conflict.column('refresh_hash').doNothing())
        .execute();
    });
  }

  async revokeFamily(familyId: string, revokedAt: string, reason: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('sessions')
        .set({ revoked_at: revokedAt, revoked_reason: reason })
        .where('family_id', '=', familyId)
        .where('revoked_at', 'is', null)
        .execute();
    });
  }

  async revokeUserFamilies(userId: string, revokedAt: string, reason: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('sessions')
        .set({ revoked_at: revokedAt, revoked_reason: reason })
        .where('user_id', '=', userId)
        .where('revoked_at', 'is', null)
        .execute();
    });
  }

  async revokeUserFamiliesExcept(
    userId: string,
    exceptFamilyId: string,
    revokedAt: string,
    reason: string,
  ): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('sessions')
        .set({ revoked_at: revokedAt, revoked_reason: reason })
        .where('user_id', '=', userId)
        .where('revoked_at', 'is', null)
        .where('family_id', '!=', exceptFamilyId)
        .execute();
    });
  }

  async listActiveByUser(userId: string): Promise<ActiveUserSessionRow[]> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const rows = await executor
        .selectFrom('sessions')
        .selectAll()
        .where('user_id', '=', userId)
        .where('revoked_at', 'is', null)
        .orderBy('last_used_at', 'desc')
        .orderBy('created_at', 'desc')
        .execute();
      return rows.map((row) => {
        const session = mapSession(row);
        return {
          familyId: session.familyId,
          userId: session.userId,
          createdAt: session.createdAt,
          lastUsedAt: session.lastUsedAt,
          expiresAt: session.expiresAt,
          absoluteExpiresAt: session.absoluteExpiresAt,
        };
      });
    });
  }

  async findByAccessHash(accessHash: string): Promise<SessionRecord | null> {
    return withIdentityReader(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('sessions')
        .selectAll()
        .where('access_hash', '=', accessHash)
        .limit(1)
        .executeTakeFirst();
      return row ? mapSession(row) : null;
    });
  }

  override async findActiveAuthContext(
    accessHash: string,
    orgId: string,
  ): Promise<ActiveAuthContext | null> {
    return withIdentityReader(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('sessions')
        .innerJoin('users', 'users.id', 'sessions.user_id')
        .leftJoin('memberships', (join) =>
          join.onRef('memberships.user_id', '=', 'users.id').on('memberships.org_id', '=', orgId),
        )
        .select([
          'sessions.id',
          'sessions.family_id',
          'sessions.user_id',
          'sessions.org_id',
          'sessions.refresh_hash',
          'sessions.access_hash',
          'sessions.created_at',
          'sessions.last_used_at',
          'sessions.expires_at',
          'sessions.absolute_expires_at',
          'sessions.revoked_at',
          'sessions.revoked_reason',
          'users.is_host_admin',
          'memberships.capabilities_json as membership_capabilities_json',
        ])
        .where('sessions.access_hash', '=', accessHash)
        .limit(1)
        .executeTakeFirst();
      if (!row) {
        return null;
      }
      return {
        session: mapSession(row),
        userIsHostAdmin: row.is_host_admin !== 0,
        membershipCapabilities:
          orgId !== '' && row.membership_capabilities_json !== null
            ? parseCapabilities(row.membership_capabilities_json)
            : null,
      };
    });
  }

  async findByRefreshHash(refreshHash: string): Promise<SessionRecord | null> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('sessions')
        .selectAll()
        .where('refresh_hash', '=', refreshHash)
        .limit(1)
        .executeTakeFirst();
      return row ? mapSession(row) : null;
    });
  }

  async findConsumedRefresh(refreshHash: string): Promise<ConsumedRefreshRecord | null> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('consumed_refreshes')
        .selectAll()
        .where('refresh_hash', '=', refreshHash)
        .limit(1)
        .executeTakeFirst();
      return row ? mapConsumed(row) : null;
    });
  }

  async replaceAccessHash(sessionId: string, accessHash: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('sessions')
        .set({ access_hash: accessHash })
        .where('id', '=', sessionId)
        .execute();
    });
  }
}

function mapSession(row: SessionsTable): SessionRecord {
  return {
    id: row.id,
    familyId: row.family_id,
    userId: row.user_id,
    orgId: row.org_id,
    refreshHash: row.refresh_hash,
    accessHash: row.access_hash,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    absoluteExpiresAt: row.absolute_expires_at,
    revokedAt: row.revoked_at,
    revokedReason: row.revoked_reason,
  };
}

function mapConsumed(row: ConsumedRefreshesTable): ConsumedRefreshRecord {
  return {
    refreshHash: row.refresh_hash,
    familyId: row.family_id,
    consumedAt: row.consumed_at,
  };
}

function parseCapabilities(json: string): string[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((entry): entry is string => typeof entry === 'string');
}
