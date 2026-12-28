import type { EntityColorOrHex } from '@harnesys/contracts';

export interface UserRecord {
  id: string;
  login: string;
  name: string;
  avatar: string | null;
  color: EntityColorOrHex | null;
  passwordHash: string;
  isHostAdmin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InsertUserInput {
  id: string;
  login: string;
  name: string;
  passwordHash: string;
  isHostAdmin?: boolean;
  createdAt: string;
}

export interface UpsertMembershipInput {
  userId: string;
  orgId: string;
  capabilities: string[];
  updatedAt: string;
}

export interface UpdateUserProfileInput {
  id: string;
  name: string;
  avatar: string | null;
  color: EntityColorOrHex | null;
  updatedAt: string;
}

export abstract class UserRepository {
  abstract insert(user: InsertUserInput): Promise<void>;
  abstract findByLogin(login: string): Promise<UserRecord | null>;
  abstract findById(id: string): Promise<UserRecord | null>;
  async findByIds(userIds: readonly string[]): Promise<UserRecord[]> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) {
      return [];
    }
    const found = await Promise.all(unique.map((id) => this.findById(id)));
    return found.filter((user): user is UserRecord => user !== null);
  }
  abstract updatePasswordHash(id: string, passwordHash: string, updatedAt: string): Promise<void>;
  abstract updateProfile(input: UpdateUserProfileInput): Promise<void>;
  abstract count(): Promise<number>;
  abstract upsertSync(user: UserRecord): Promise<void>;
}

export interface LoginAttemptRow {
  login: string;
  at: string;
}

export abstract class LoginAttemptStore {
  abstract record(login: string, at: string): Promise<void>;
  abstract listSince(login: string, sinceIso: string): Promise<LoginAttemptRow[]>;
  abstract clear(login: string): Promise<void>;
}
