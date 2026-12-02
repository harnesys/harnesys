import { describe, expect, test } from 'bun:test';
import { NodeIdentityStore } from '../../domain/fleet/node-identity-store.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { PromoteSessionStore } from '../../domain/fleet/promote-session.port.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import type {
  ActiveUserSessionRow,
  SessionRecord,
} from '../../domain/identity/session-store.port.ts';
import { SessionStore } from '../../domain/identity/session-store.port.ts';
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';
import type { UserRecord } from '../../domain/identity/user-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgDataPackPort } from '../../domain/machine/org-data-pack.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { PromoteRelayUseCase, shouldImportDataArchive } from './promote-relay.use-case.ts';

describe('shouldImportDataArchive', () => {
  test('only 200 imports the archive, 404 and 500 skip it', () => {
    expect(shouldImportDataArchive(200)).toBe(true);
    expect(shouldImportDataArchive(404)).toBe(false);
    expect(shouldImportDataArchive(500)).toBe(false);
  });
});

class FakeUsers extends UserRepository {
  readonly rows: UserRecord[] = [];

  async insert(): Promise<void> {}
  async findByLogin(): Promise<UserRecord | null> {
    return null;
  }
  async findById(id: string): Promise<UserRecord | null> {
    return this.rows.find((row) => row.id === id) ?? null;
  }
  async updatePasswordHash(): Promise<void> {}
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

class FakeMemberships extends MembershipRepository {
  readonly rows: MembershipRecord[] = [];

  async upsert(membership: MembershipRecord): Promise<void> {
    await this.upsertSync(membership);
  }
  async upsertSync(membership: MembershipRecord): Promise<void> {
    const existing = this.rows.find(
      (row) => row.userId === membership.userId && row.orgId === membership.orgId,
    );
    if (existing && existing.updatedAt >= membership.updatedAt) {
      return;
    }
    if (existing) {
      Object.assign(existing, membership);
      return;
    }
    this.rows.push({ ...membership });
  }
  async findByUserAndOrg(): Promise<MembershipRecord | null> {
    return null;
  }
  async listByUser(): Promise<MembershipRecord[]> {
    return [];
  }
  async listByOrg(orgId: string): Promise<MembershipRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  async remove(): Promise<void> {}
}

class FakeIdentitySessions extends SessionStore {
  readonly rows: SessionRecord[] = [];

  async createFamily(): Promise<void> {}
  async rotate(): Promise<void> {}
  async consumeRefresh(): Promise<void> {}
  async revokeFamily(): Promise<void> {}
  async revokeUserFamilies(userId: string, revokedAt: string, reason: string): Promise<void> {
    for (const row of this.rows) {
      if (row.userId === userId && row.revokedAt === null) {
        row.revokedAt = revokedAt;
        row.revokedReason = reason;
      }
    }
  }
  async revokeUserFamiliesExcept(): Promise<void> {}
  async listActiveByUser(): Promise<ActiveUserSessionRow[]> {
    return [];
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
  async replaceAccessHash(): Promise<void> {}
}

class FakeTicketKeys extends TicketKeyStore {
  async get(): Promise<string | null> {
    return null;
  }
  async ensure(orgId: string): Promise<string> {
    return `key:${orgId}`;
  }
  async rotate(orgId: string): Promise<string> {
    return `rotated:${orgId}`;
  }
}

class FakePromoteSessions extends PromoteSessionStore {
  create(): void {}
  get(): null {
    return null;
  }
  consume(): null {
    return null;
  }
}

class FakeNodes extends NodeRepository {
  async insert(): Promise<void> {}
  async findById(): Promise<null> {
    return null;
  }
  async findByName(): Promise<null> {
    return null;
  }
  async findByTokenHash(): Promise<null> {
    return null;
  }
  async list(): Promise<never[]> {
    return [];
  }
  async updatePresence(): Promise<void> {}
  async setStatus(): Promise<void> {}
  async updateRoleAndToken(): Promise<void> {}
  async remove(): Promise<void> {}
  async readOrgName(): Promise<null> {
    return null;
  }
  async exportDbBytes(): Promise<Uint8Array> {
    return new Uint8Array();
  }
  async importDbBytes(_orgId: string, _bytes: Uint8Array): Promise<void> {}
}

class FakeIdentities extends NodeIdentityStore {
  read(): null {
    return null;
  }
  write(): void {}
  async remove(): Promise<void> {}
  list(): never[] {
    return [];
  }
}

class FakeStore extends OrgMachineStore {
  list(): never[] {
    return [];
  }
  upsert(): void {}
  async remove(): Promise<void> {}
  getActive(): null {
    return null;
  }
  setActive(): void {}
  get(): undefined {
    return undefined;
  }
}

class FakeMachineConfig extends MachineConfigPort {
  get(): { id: string; name: string; listen: string; token: string } {
    throw new Error('unused');
  }
  set(): void {}
}

class FakeDataPack extends OrgDataPackPort {
  async pack(_orgId: string, _outPath: string): Promise<boolean> {
    return false;
  }
  async unpack(_orgId: string, _archivePath: string): Promise<void> {}
}

class FakeOrgDb extends OrgDbPort {
  async bootstrap(): Promise<void> {}
  async rename(): Promise<void> {}
  async remove(): Promise<void> {}
  snapshot(): void {}
  teardown<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return Promise.resolve(work());
  }
}

function userRecord(id: string, updatedAt: string): UserRecord {
  return {
    id,
    login: `${id}@login`,
    name: id,
    avatar: null,
    color: null,
    passwordHash: `hash-${id}`,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt,
  };
}

function sessionRecord(id: string, familyId: string, userId: string): SessionRecord {
  return {
    id,
    familyId,
    userId,
    orgId: 'org-1',
    refreshHash: `refresh-${id}`,
    accessHash: `access-${id}`,
    createdAt: '2026-10-14T00:00:00.000Z',
    lastUsedAt: '2026-10-14T00:00:00.000Z',
    expiresAt: '2026-10-15T00:00:00.000Z',
    absoluteExpiresAt: '2026-11-14T00:00:00.000Z',
    revokedAt: null,
    revokedReason: null,
  };
}

describe('PromoteRelayUseCase identity slice', () => {
  test('export keeps org memberships + referenced users, import upserts and revokes their sessions', async () => {
    const users = new FakeUsers();
    users.rows.push(userRecord('u1', '2026-10-10T00:00:00.000Z'));
    users.rows.push(userRecord('u2', '2026-10-11T00:00:00.000Z'));
    users.rows.push(userRecord('u3', '2026-10-12T00:00:00.000Z'));
    const memberships = new FakeMemberships();
    memberships.rows.push({
      userId: 'u1',
      orgId: 'org-1',
      capabilities: ['desk.write'],
      updatedAt: '2026-10-10T00:00:00.000Z',
    });
    memberships.rows.push({
      userId: 'u2',
      orgId: 'org-1',
      capabilities: [],
      updatedAt: '2026-10-11T00:00:00.000Z',
    });
    memberships.rows.push({
      userId: 'u3',
      orgId: 'org-2',
      capabilities: ['fleet.read'],
      updatedAt: '2026-10-12T00:00:00.000Z',
    });
    const sessions = new FakeIdentitySessions();
    sessions.rows.push(sessionRecord('s-1', 'family-1', 'u1'));
    sessions.rows.push(sessionRecord('s-2', 'family-2', 'u3'));
    const useCase = new PromoteRelayUseCase(
      new FakePromoteSessions(),
      new FakeNodes(),
      new FakeIdentities(),
      new FakeStore(),
      new FakeMachineConfig(),
      new FakeDataPack(),
      users,
      memberships,
      sessions,
      new FakeTicketKeys(),
      new FakeOrgDb(),
    );

    const slice = await useCase.exportIdentitySlice('org-1');
    expect(slice.memberships).toEqual([
      {
        userId: 'u1',
        orgId: 'org-1',
        capabilities: ['desk.write'],
        updatedAt: '2026-10-10T00:00:00.000Z',
      },
      { userId: 'u2', orgId: 'org-1', capabilities: [], updatedAt: '2026-10-11T00:00:00.000Z' },
    ]);
    expect(slice.users.map((user) => user.id)).toEqual(['u1', 'u2']);

    await useCase.importIdentitySlice(slice);
    expect((await users.findById('u1'))?.id).toBe('u1');
    expect(sessions.rows.find((row) => row.id === 's-1')?.revokedReason).toBe('promote');
    expect(sessions.rows.find((row) => row.id === 's-1')?.revokedAt).not.toBeNull();
    expect(sessions.rows.find((row) => row.id === 's-1')?.revokedAt).not.toBeUndefined();
    expect(sessions.rows.find((row) => row.id === 's-2')?.revokedAt).toBeNull();
    expect(sessions.rows.find((row) => row.id === 's-2')?.revokedReason).toBeNull();
  });
});
