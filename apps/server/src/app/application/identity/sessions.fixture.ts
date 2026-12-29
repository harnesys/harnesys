import { SessionRotationLostException } from '../../domain/identity/identity.error.ts';
import { IdentityAudit, type IdentityAuditRow } from '../../domain/identity/identity-audit.port.ts';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import { OwnerInitStore } from '../../domain/identity/owner-init-store.port.ts';
import { PasswordHasher } from '../../domain/identity/password-hasher.port.ts';
import {
  type ActiveUserSessionRow,
  type ConsumedRefreshRecord,
  type CreateFamilyInput,
  type RotatedSessionInput,
  type SessionRecord,
  SessionStore,
} from '../../domain/identity/session-store.port.ts';
import {
  type InsertUserInput,
  type LoginAttemptRow,
  LoginAttemptStore,
  type UserRecord,
  UserRepository,
} from '../../domain/identity/user-repository.port.ts';
import { createMemoryActorDirectory } from '../actors/actor-directory.fixture.ts';
import { FakeSecurity } from './fake-user-security.ts';
import { InitOwnerUseCase } from './init-owner.use-case.ts';
import { isTwoFactorChallenge, type LoginInput, LoginUseCase } from './login.use-case.ts';
import { LogoutUseCase } from './logout.use-case.ts';
import { RefreshSessionUseCase } from './refresh-session.use-case.ts';
import type { SessionTokens } from './session-tokens.ts';

class FakeUsers extends UserRepository {
  readonly rows: UserRecord[] = [];

  async insert(user: InsertUserInput): Promise<void> {
    this.rows.push({
      ...user,
      avatar: null,
      color: null,
      isHostAdmin: user.isHostAdmin ?? false,
      updatedAt: user.createdAt,
    });
  }

  async findByLogin(login: string): Promise<UserRecord | null> {
    return this.rows.find((row) => row.login === login) ?? null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.rows.find((row) => row.id === id) ?? null;
  }

  async updatePasswordHash(id: string, passwordHash: string, updatedAt: string): Promise<void> {
    const user = this.rows.find((row) => row.id === id);
    if (user) {
      user.passwordHash = passwordHash;
      user.updatedAt = updatedAt;
    }
  }

  async updateProfile(): Promise<void> {}

  async count(): Promise<number> {
    return this.rows.length;
  }

  async upsertSync(user: UserRecord): Promise<void> {
    const existing = this.rows.find((row) => row.id === user.id);
    if (existing && existing.updatedAt >= user.updatedAt) {
      return;
    }
    if (existing) {
      Object.assign(existing, user);
      return;
    }
    this.rows.push({ ...user });
  }
}

class FakeAttempts extends LoginAttemptStore {
  readonly rows: LoginAttemptRow[] = [];

  async record(login: string, at: string): Promise<void> {
    this.rows.push({ login, at });
  }

  async listSince(login: string, sinceIso: string): Promise<LoginAttemptRow[]> {
    return this.rows.filter((row) => row.login === login && row.at > sinceIso);
  }

  countFor(login: string): number {
    return this.rows.filter((row) => row.login === login).length;
  }

  async clear(login: string): Promise<void> {
    this.rows.splice(0, this.rows.length, ...this.rows.filter((row) => row.login !== login));
  }
}

class FakeSessions extends SessionStore {
  readonly rows: SessionRecord[] = [];
  readonly consumed = new Map<string, ConsumedRefreshRecord>();

  async createFamily(input: CreateFamilyInput): Promise<void> {
    this.rows.push({ ...input, revokedAt: null, revokedReason: null });
  }

  async rotate(input: RotatedSessionInput, oldRefreshHash: string): Promise<void> {
    const old = this.rows.find((row) => row.refreshHash === oldRefreshHash);
    if (!old) {
      throw new SessionRotationLostException();
    }
    this.consumed.set(old.refreshHash, {
      refreshHash: old.refreshHash,
      familyId: old.familyId,
      consumedAt: input.lastUsedAt,
    });
    this.rows.splice(this.rows.indexOf(old), 1);
    this.rows.push({ ...input, createdAt: input.lastUsedAt, revokedAt: null, revokedReason: null });
  }

  async consumeRefresh(refreshHash: string, familyId: string, consumedAt: string): Promise<void> {
    this.consumed.set(refreshHash, { refreshHash, familyId, consumedAt });
  }

  async revokeFamily(familyId: string, revokedAt: string, reason: string): Promise<void> {
    for (const row of this.rows) {
      if (row.familyId === familyId && row.revokedAt === null) {
        row.revokedAt = revokedAt;
        row.revokedReason = reason;
      }
    }
  }

  async revokeUserFamilies(userId: string, revokedAt: string, reason: string): Promise<void> {
    for (const row of this.rows) {
      if (row.userId === userId && row.revokedAt === null) {
        row.revokedAt = revokedAt;
        row.revokedReason = reason;
      }
    }
  }

  async revokeUserFamiliesExcept(
    userId: string,
    exceptFamilyId: string,
    revokedAt: string,
    reason: string,
  ): Promise<void> {
    for (const row of this.rows) {
      if (row.userId === userId && row.familyId !== exceptFamilyId && row.revokedAt === null) {
        row.revokedAt = revokedAt;
        row.revokedReason = reason;
      }
    }
  }

  async listActiveByUser(userId: string): Promise<ActiveUserSessionRow[]> {
    return this.rows
      .filter((row) => row.userId === userId && row.revokedAt === null)
      .map((row) => ({
        familyId: row.familyId,
        userId: row.userId,
        createdAt: row.createdAt,
        lastUsedAt: row.lastUsedAt,
        expiresAt: row.expiresAt,
        absoluteExpiresAt: row.absoluteExpiresAt,
      }));
  }

  async findByAccessHash(accessHash: string): Promise<SessionRecord | null> {
    return this.rows.find((row) => row.accessHash === accessHash) ?? null;
  }

  async findByRefreshHash(refreshHash: string): Promise<SessionRecord | null> {
    return this.rows.find((row) => row.refreshHash === refreshHash) ?? null;
  }

  async findConsumedRefresh(refreshHash: string): Promise<ConsumedRefreshRecord | null> {
    return this.consumed.get(refreshHash) ?? null;
  }

  async replaceAccessHash(sessionId: string, accessHash: string): Promise<void> {
    const row = this.rows.find((entry) => entry.id === sessionId);
    if (row) {
      row.accessHash = accessHash;
    }
  }
}

class FakeAudit extends IdentityAudit {
  readonly rows: IdentityAuditRow[] = [];

  async append(row: IdentityAuditRow): Promise<void> {
    this.rows.push(row);
  }
}

class FakeHasher extends PasswordHasher {
  async hash(password: string): Promise<string> {
    return `pw$${password}`;
  }

  async verify(password: string, hash: string): Promise<boolean> {
    return hash === `pw$${password}`;
  }
}

class FakeTransactions extends IdentityTransactionPort {
  async run<T>(work: () => Promise<T>): Promise<T> {
    return await work();
  }
}

class FakeOwnerInit extends OwnerInitStore {
  private claimed = false;

  async claim(): Promise<boolean> {
    if (this.claimed) {
      return false;
    }
    this.claimed = true;
    return true;
  }
}

export function build() {
  const users = new FakeUsers();
  const attempts = new FakeAttempts();
  const sessions = new FakeSessions();
  const audit = new FakeAudit();
  const hasher = new FakeHasher();
  const transactions = new FakeTransactions();
  const security = new FakeSecurity();
  const actorDirectory = createMemoryActorDirectory().directory;
  const loginUseCase = new LoginUseCase(
    users,
    attempts,
    sessions,
    hasher,
    audit,
    actorDirectory,
    security,
  );
  return {
    users,
    attempts,
    sessions,
    audit,
    hasher,
    security,
    loginUseCase,
    login: {
      execute: async (input: LoginInput): Promise<SessionTokens> => {
        const outcome = await loginUseCase.execute(input);
        if (isTwoFactorChallenge(outcome)) {
          throw new Error('unexpected two-factor challenge');
        }
        return outcome;
      },
    },
    refresh: new RefreshSessionUseCase(sessions, audit, transactions, actorDirectory),
    logout: new LogoutUseCase(sessions, audit),
    owner: new InitOwnerUseCase(users, hasher, audit, new FakeOwnerInit(), transactions),
  };
}
