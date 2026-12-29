import { Injectable } from '@harnesys/brix';
import { type EntityColorOrHex, EntityColorOrHexSchema } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import {
  type InsertUserInput,
  type LoginAttemptRow,
  LoginAttemptStore,
  type UpdateUserProfileInput,
  type UserRecord,
  UserRepository,
} from '../../domain/identity/user-repository.port.ts';
import { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import type { UsersTable } from '../persistence/schema/identity-db.ts';
import { chunkSqlValues } from '../persistence/sql-in-chunks.ts';
import {
  runIdentityTransaction,
  withIdentityExecutor,
  withIdentityReader,
} from '../persistence/transaction/identity-transaction.store.ts';

@Injectable()
export class UserRepositoryAdapter extends UserRepository {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async insert(user: InsertUserInput): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .insertInto('users')
        .values({
          id: user.id,
          login: user.login,
          name: user.name,
          avatar: null,
          color: null,
          password_hash: user.passwordHash,
          is_host_admin: user.isHostAdmin ? 1 : 0,
          created_at: user.createdAt,
          updated_at: user.createdAt,
        })
        .execute();
    });
  }

  async findByLogin(login: string): Promise<UserRecord | null> {
    return withIdentityReader(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('users')
        .selectAll()
        .where('login', '=', login)
        .executeTakeFirst();
      return row ? mapUser(row) : null;
    });
  }

  async findById(id: string): Promise<UserRecord | null> {
    return withIdentityReader(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('users')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      return row ? mapUser(row) : null;
    });
  }

  override async findByIds(userIds: readonly string[]): Promise<UserRecord[]> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) {
      return [];
    }
    return withIdentityReader(this.identity, async (executor) => {
      const rows: Selectable<UsersTable>[] = [];
      for (const batch of chunkSqlValues(unique)) {
        rows.push(
          ...(await executor.selectFrom('users').selectAll().where('id', 'in', batch).execute()),
        );
      }
      return rows.map(mapUser);
    });
  }

  async updatePasswordHash(id: string, passwordHash: string, updatedAt: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('users')
        .set({ password_hash: passwordHash, updated_at: updatedAt })
        .where('id', '=', id)
        .execute();
    });
  }

  async updateProfile(input: UpdateUserProfileInput): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('users')
        .set({
          name: input.name,
          avatar: input.avatar,
          color: input.color,
          updated_at: input.updatedAt,
        })
        .where('id', '=', input.id)
        .execute();
    });
  }

  async count(): Promise<number> {
    return withIdentityReader(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('users')
        .select((eb) => eb.fn.countAll<number | string>().as('count'))
        .executeTakeFirst();
      return Number(row?.count ?? 0);
    });
  }

  async upsertSync(user: UserRecord): Promise<void> {
    await runIdentityTransaction(this.identity, async (trx) => {
      const existing = await trx
        .selectFrom('users')
        .selectAll()
        .where('id', '=', user.id)
        .executeTakeFirst();
      if (existing && existing.updated_at >= user.updatedAt) {
        return;
      }
      if (existing) {
        // Sync must never overwrite local credentials or host-admin privileges.
        await trx
          .updateTable('users')
          .set({
            login: user.login,
            name: user.name,
            avatar: user.avatar,
            color: user.color,
            created_at: user.createdAt,
            updated_at: user.updatedAt,
          })
          .where('id', '=', user.id)
          .execute();
        return;
      }
      await trx
        .insertInto('users')
        .values({
          id: user.id,
          login: user.login,
          name: user.name,
          avatar: user.avatar,
          color: user.color,
          password_hash: user.passwordHash,
          is_host_admin: 0,
          created_at: user.createdAt,
          updated_at: user.updatedAt,
        })
        .execute();
    });
  }
}

@Injectable()
export class LoginAttemptStoreAdapter extends LoginAttemptStore {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async record(login: string, at: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor.insertInto('login_attempts').values({ login, at }).execute();
    });
  }

  async listSince(login: string, sinceIso: string): Promise<LoginAttemptRow[]> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const rows = await executor
        .selectFrom('login_attempts')
        .selectAll()
        .where('login', '=', login)
        .where('at', '>', sinceIso)
        .orderBy('at', 'asc')
        .execute();
      return rows.map((row) => ({ login: row.login, at: row.at }));
    });
  }

  async clear(login: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor.deleteFrom('login_attempts').where('login', '=', login).execute();
    });
  }
}

function mapUser(row: Selectable<UsersTable>): UserRecord {
  return {
    id: row.id,
    login: row.login,
    name: row.name,
    avatar: row.avatar,
    color: userColorOf(row.color),
    passwordHash: row.password_hash,
    isHostAdmin: row.is_host_admin !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function userColorOf(value: string | null): EntityColorOrHex | null {
  const parsed = EntityColorOrHexSchema.nullable().safeParse(value);
  return parsed.success ? parsed.data : null;
}
