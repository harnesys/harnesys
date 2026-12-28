import { expect } from 'bun:test';
import { createGuardContext, ForbiddenException, type GuardContext } from '@harnesys/brix';
import {
  type MembershipRecord,
  MembershipRepository,
} from '../../domain/identity/membership-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { type SessionRecord, SessionStore } from '../../domain/identity/session-store.port.ts';
import {
  type InsertUserInput,
  type UserRecord,
  UserRepository,
} from '../../domain/identity/user-repository.port.ts';
import { PRINCIPAL_CONTEXT_KEY } from './session.guard.ts';

export const USER_ID = 'user-1';
export const ORG_A = '11111111-1111-4111-8111-111111111111';
export const ORG_B = '22222222-2222-4222-8222-222222222222';

export function principal(
  orgId: string,
  role: keyof typeof ROLE_PRESETS = 'owner',
  isHostAdmin = false,
): Principal {
  const base = [...ROLE_PRESETS[role]];
  return {
    kind: 'user',
    userId: USER_ID,
    orgId,
    capabilities: isHostAdmin ? [...base, 'host.promote'] : base,
    isHostAdmin,
  };
}

export function context(
  path: string,
  init: {
    method?: string;
    headers?: Headers | Record<string, string>;
    orgId?: string;
    role?: keyof typeof ROLE_PRESETS;
    isHostAdmin?: boolean;
  } = {},
): GuardContext {
  const ctx = createGuardContext(
    new Request(`http://localhost${path}`, { method: init.method, headers: init.headers }),
  );
  if (init.orgId !== undefined) {
    ctx.set(
      PRINCIPAL_CONTEXT_KEY,
      principal(init.orgId, init.role ?? 'owner', init.isHostAdmin ?? false),
    );
  }
  return ctx;
}

class FakeMemberships extends MembershipRepository {
  constructor(
    private readonly records: MembershipRecord[],
    private readonly calls: string[] = [],
  ) {
    super();
  }

  async findByUserAndOrg(userId: string, orgId: string): Promise<MembershipRecord | null> {
    this.calls.push(`${userId}:${orgId}`);
    return (
      this.records.find((record) => record.userId === userId && record.orgId === orgId) ?? null
    );
  }

  async upsert(): Promise<void> {}

  async upsertSync(): Promise<void> {}

  async listByUser(): Promise<MembershipRecord[]> {
    return [];
  }

  async listByOrg(): Promise<MembershipRecord[]> {
    return [];
  }

  async remove(): Promise<void> {}
}

export function membershipsFor(
  records: MembershipRecord[],
  calls: string[] = [],
): MembershipRepository {
  return new FakeMemberships(records, calls);
}

export function membership(orgId: string, role: keyof typeof ROLE_PRESETS): MembershipRecord {
  return {
    userId: USER_ID,
    orgId,
    capabilities: [...ROLE_PRESETS[role]],
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export function expectForbidden(run: () => unknown, message?: string): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).errorCode).toBe('FORBIDDEN');
    if (message !== undefined) {
      expect((error as Error).message).toBe(message);
    }
    return;
  }
  throw new Error('Expected ForbiddenException');
}

export async function expectForbiddenAsync(
  run: () => Promise<unknown>,
  message?: string,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).errorCode).toBe('FORBIDDEN');
    if (message !== undefined) {
      expect((error as Error).message).toBe(message);
    }
    return;
  }
  throw new Error('Expected ForbiddenException');
}

export class FakeSessions extends SessionStore {
  constructor(private readonly session: SessionRecord | null) {
    super();
  }

  async findByAccessHash(accessHash: string): Promise<SessionRecord | null> {
    return this.session?.accessHash === accessHash ? this.session : null;
  }

  async createFamily(): Promise<void> {}

  async rotate(): Promise<void> {}

  async consumeRefresh(): Promise<void> {}

  async revokeFamily(): Promise<void> {}

  async revokeUserFamilies(): Promise<void> {}

  async revokeUserFamiliesExcept(): Promise<void> {}

  async listActiveByUser() {
    return [];
  }

  async findByRefreshHash() {
    return null;
  }

  async findConsumedRefresh() {
    return null;
  }

  async replaceAccessHash(): Promise<void> {}
}

class FakeUsers extends UserRepository {
  constructor(private readonly records: UserRecord[]) {
    super();
  }

  async insert(user: InsertUserInput): Promise<void> {
    this.records.push({
      ...user,
      avatar: null,
      color: null,
      isHostAdmin: user.isHostAdmin ?? false,
      updatedAt: user.createdAt,
    });
  }

  async findByLogin(login: string): Promise<UserRecord | null> {
    return this.records.find((record) => record.login === login) ?? null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.records.find((record) => record.id === id) ?? null;
  }

  async updatePasswordHash(): Promise<void> {}

  async updateProfile(): Promise<void> {}

  async count(): Promise<number> {
    return this.records.length;
  }

  async upsertSync(): Promise<void> {}
}

export function userRecord(id = USER_ID, isHostAdmin = false): UserRecord {
  return {
    id,
    login: `${id}@example.test`,
    name: id,
    avatar: null,
    color: null,
    passwordHash: 'hash',
    isHostAdmin,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export function usersFor(records: UserRecord[]): UserRepository {
  return new FakeUsers(records);
}
