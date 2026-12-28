import type { IdentityAuditRow } from '../../domain/identity/identity-audit.port.ts';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import {
  type MembershipRecord,
  MembershipRepository,
} from '../../domain/identity/membership-repository.port.ts';
import { PasswordHasher } from '../../domain/identity/password-hasher.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  type ActiveUserSessionRow,
  type SessionRecord,
  SessionStore,
} from '../../domain/identity/session-store.port.ts';
import {
  type InsertUserInviteInput,
  type UserInviteRecord,
  UserInviteStore,
} from '../../domain/identity/user-invite-repository.port.ts';
import {
  type InsertUserInput,
  type UserRecord,
  UserRepository,
} from '../../domain/identity/user-repository.port.ts';
import { RemoveMembershipUseCase } from './remove-membership.use-case.ts';
import { UpdateMembershipUseCase } from './update-membership.use-case.ts';

export const ORG_A = 'org-a';
export const ORG_B = 'org-b';
export const NOW = '2026-10-15T12:00:00.000Z';
export const EXPIRES = '2026-10-16T12:00:00.000Z';

export class MemoryMemberships extends MembershipRepository {
  readonly rows: MembershipRecord[];

  constructor(initial: MembershipRecord[] = []) {
    super();
    this.rows = initial.map((row) => ({ ...row, capabilities: [...row.capabilities] }));
  }

  async upsert(input: MembershipRecord): Promise<void> {
    const index = this.rows.findIndex(
      (row) => row.userId === input.userId && row.orgId === input.orgId,
    );
    const copy = { ...input, capabilities: [...input.capabilities] };
    if (index === -1) {
      this.rows.push(copy);
      return;
    }
    this.rows[index] = copy;
  }

  async upsertSync(input: MembershipRecord): Promise<void> {
    await this.upsert(input);
  }

  async findByUserAndOrg(userId: string, orgId: string): Promise<MembershipRecord | null> {
    return this.rows.find((row) => row.userId === userId && row.orgId === orgId) ?? null;
  }

  async listByUser(userId: string): Promise<MembershipRecord[]> {
    return this.rows.filter((row) => row.userId === userId);
  }

  async listByOrg(orgId: string): Promise<MembershipRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }

  async remove(userId: string, orgId: string): Promise<void> {
    const index = this.rows.findIndex((row) => row.userId === userId && row.orgId === orgId);
    if (index !== -1) {
      this.rows.splice(index, 1);
    }
  }
}

export class MemoryUsers extends UserRepository {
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
    this.rows.push({ ...user });
  }
}

export class MemoryInvites extends UserInviteStore {
  readonly rows: UserInviteRecord[] = [];

  async insert(invite: InsertUserInviteInput): Promise<void> {
    this.rows.push({ ...invite, capabilities: [...invite.capabilities], usedAt: null });
  }

  async findByCodeHash(codeHash: string): Promise<UserInviteRecord | null> {
    return this.rows.find((row) => row.codeHash === codeHash) ?? null;
  }

  async listByOrg(orgId: string): Promise<UserInviteRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }

  async markUsed(id: string, usedAt: string): Promise<boolean> {
    const row = this.rows.find((item) => item.id === id && item.usedAt === null);
    if (!row) {
      return false;
    }
    row.usedAt = usedAt;
    return true;
  }

  async remove(orgId: string, inviteId: string): Promise<boolean> {
    const index = this.rows.findIndex((item) => item.orgId === orgId && item.id === inviteId);
    if (index === -1) {
      return false;
    }
    this.rows.splice(index, 1);
    return true;
  }

  async removePendingByOrg(orgId: string): Promise<number> {
    let removed = 0;
    for (let i = this.rows.length - 1; i >= 0; i -= 1) {
      const row = this.rows[i];
      if (row !== undefined && row.orgId === orgId && row.usedAt === null) {
        this.rows.splice(i, 1);
        removed += 1;
      }
    }
    return removed;
  }
}

export class MemorySessions extends SessionStore {
  readonly rows: SessionRecord[] = [];

  record(id: string, userId: string): void {
    this.rows.push({
      id,
      familyId: `family-${id}`,
      userId,
      orgId: ORG_A,
      refreshHash: `refresh-${id}`,
      accessHash: `access-${id}`,
      createdAt: NOW,
      lastUsedAt: NOW,
      expiresAt: NOW,
      absoluteExpiresAt: NOW,
      revokedAt: null,
      revokedReason: null,
    });
  }

  async createFamily(): Promise<void> {
    throw new Error('not used');
  }

  async rotate(): Promise<void> {
    throw new Error('not used');
  }

  async consumeRefresh(): Promise<void> {
    throw new Error('not used');
  }

  async revokeFamily(): Promise<void> {
    throw new Error('not used');
  }

  async revokeUserFamiliesExcept(): Promise<void> {
    throw new Error('not used');
  }

  async listActiveByUser(): Promise<ActiveUserSessionRow[]> {
    return [];
  }

  async revokeUserFamilies(userId: string, revokedAt: string, reason: string): Promise<void> {
    for (const row of this.rows) {
      if (row.userId === userId && row.revokedAt === null) {
        row.revokedAt = revokedAt;
        row.revokedReason = reason;
      }
    }
  }

  async findByAccessHash(): Promise<SessionRecord | null> {
    return null;
  }

  async findByRefreshHash(): Promise<SessionRecord | null> {
    return null;
  }

  async findConsumedRefresh(): Promise<null> {
    return null;
  }

  async replaceAccessHash(): Promise<void> {
    throw new Error('not used');
  }
}

export class RollbackTransaction extends IdentityTransactionPort {
  constructor(
    private readonly invites: MemoryInvites,
    private readonly users: MemoryUsers,
    private readonly memberships: MemoryMemberships,
  ) {
    super();
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    const inviteSnap = this.invites.rows.map((r) => ({ ...r, capabilities: [...r.capabilities] }));
    const userSnap = this.users.rows.map((r) => ({ ...r }));
    const memSnap = this.memberships.rows.map((r) => ({ ...r, capabilities: [...r.capabilities] }));
    try {
      return await work();
    } catch (error) {
      this.invites.rows.splice(0, this.invites.rows.length, ...inviteSnap);
      this.users.rows.splice(0, this.users.rows.length, ...userSnap);
      this.memberships.rows.splice(0, this.memberships.rows.length, ...memSnap);
      throw error;
    }
  }
}

export class PlainHasher extends PasswordHasher {
  async hash(password: string): Promise<string> {
    return `pw$${password}`;
  }

  async verify(password: string, hash: string): Promise<boolean> {
    return hash === `pw$${password}`;
  }
}

export function makePrincipal(
  userId: string,
  capabilities: readonly string[],
  isHostAdmin = false,
  orgId = ORG_A,
): Principal {
  return { kind: 'user', userId, orgId, capabilities: [...capabilities], isHostAdmin };
}

export function makeUpdateUseCase(memberships: MemoryMemberships, audit: IdentityAuditRow[] = []) {
  return new UpdateMembershipUseCase(
    memberships,
    {
      append: async (row) => {
        audit.push(row);
      },
    },
    { afterUserWrite: async () => {} } as never,
  );
}

export function makeRemoveUseCase(memberships: MemoryMemberships) {
  return new RemoveMembershipUseCase(
    memberships,
    { revokeUserFamilies: async () => {} } as never,
    { append: async () => {} } as never,
    { afterUserRemoval: async () => {} } as never,
    { findByRef: async () => null } as never,
    { removeActor: async () => {} } as never,
    { departActor: async () => ({ actorId: 'actor', issueIds: [] }) } as never,
    {
      departActor: async () => ({ actorId: 'actor', threadIds: [], promotedThreadIds: [] }),
    } as never,
    {
      compute: async () => ({
        actorId: 'actor',
        units: [],
        openAssignments: 0,
        ownedAgents: [],
        chatThreads: 0,
        ownedChatThreads: 0,
        escalationSteps: [],
      }),
    } as never,
    { deleteByActor: async () => 0 } as never,
    { deleteByActor: async () => 0 } as never,
    { deleteByActor: async () => 0 } as never,
    { child: () => ({ warn: () => {} }) } as never,
  );
}
