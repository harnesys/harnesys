import { Injectable } from '@harnesys/brix';
import { type EntityColorName, EntityColorSchema } from '@harnesys/contracts';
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

@Injectable()
export class UserRepositoryAdapter extends UserRepository {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async insert(user: InsertUserInput): Promise<void> {
    const { kysely } = await this.identity.openIdentity();
    await kysely
      .insertInto('users')
      .values({
        id: user.id,
        login: user.login,
        name: user.name,
        avatar: null,
        color: null,
        password_hash: user.passwordHash,
        created_at: user.createdAt,
        updated_at: user.createdAt,
      })
      .execute();
  }

  async findByLogin(login: string): Promise<UserRecord | null> {
    const { kysely } = await this.identity.openIdentity();
    const row = await kysely
      .selectFrom('users')
      .selectAll()
      .where('login', '=', login)
      .executeTakeFirst();
    return row ? mapUser(row) : null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const { kysely } = await this.identity.openIdentity();
    const row = await kysely
      .selectFrom('users')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    return row ? mapUser(row) : null;
  }

  async updatePasswordHash(id: string, passwordHash: string, updatedAt: string): Promise<void> {
    const { kysely } = await this.identity.openIdentity();
    await kysely
      .updateTable('users')
      .set({ password_hash: passwordHash, updated_at: updatedAt })
      .where('id', '=', id)
      .execute();
  }

  async updateProfile(input: UpdateUserProfileInput): Promise<void> {
    const { kysely } = await this.identity.openIdentity();
    await kysely
      .updateTable('users')
      .set({
        name: input.name,
        avatar: input.avatar,
        color: input.color,
        updated_at: input.updatedAt,
      })
      .where('id', '=', input.id)
      .execute();
  }

  async count(): Promise<number> {
    const { kysely } = await this.identity.openIdentity();
    const rows = await kysely.selectFrom('users').select('id').execute();
    return rows.length;
  }

  async upsertSync(user: UserRecord): Promise<void> {
    const { kysely } = await this.identity.openIdentity();
    const existing = await kysely
      .selectFrom('users')
      .selectAll()
      .where('id', '=', user.id)
      .executeTakeFirst();
    if (existing && existing.updated_at >= user.updatedAt) {
      return;
    }
    if (existing) {
      await kysely
        .updateTable('users')
        .set({
          login: user.login,
          name: user.name,
          avatar: user.avatar,
          color: user.color,
          password_hash: user.passwordHash,
          created_at: user.createdAt,
          updated_at: user.updatedAt,
        })
        .where('id', '=', user.id)
        .execute();
      return;
    }
    await kysely
      .insertInto('users')
      .values({
        id: user.id,
        login: user.login,
        name: user.name,
        avatar: user.avatar,
        color: user.color,
        password_hash: user.passwordHash,
        created_at: user.createdAt,
        updated_at: user.updatedAt,
      })
      .execute();
  }
}

@Injectable()
export class LoginAttemptStoreAdapter extends LoginAttemptStore {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async record(login: string, at: string): Promise<void> {
    const { kysely } = await this.identity.openIdentity();
    await kysely.insertInto('login_attempts').values({ login, at }).execute();
  }

  async listSince(login: string, sinceIso: string): Promise<LoginAttemptRow[]> {
    const { kysely } = await this.identity.openIdentity();
    const rows = await kysely
      .selectFrom('login_attempts')
      .selectAll()
      .where('login', '=', login)
      .where('at', '>', sinceIso)
      .orderBy('at', 'asc')
      .execute();
    return rows.map((row) => ({ login: row.login, at: row.at }));
  }

  async clear(login: string): Promise<void> {
    const { kysely } = await this.identity.openIdentity();
    await kysely.deleteFrom('login_attempts').where('login', '=', login).execute();
  }
}

function mapUser(row: UsersTable): UserRecord {
  return {
    id: row.id,
    login: row.login,
    name: row.name,
    avatar: row.avatar,
    color: userColorOf(row.color),
    passwordHash: row.password_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function userColorOf(value: string | null): EntityColorName | null {
  const parsed = EntityColorSchema.nullable().safeParse(value);
  return parsed.success ? parsed.data : null;
}
