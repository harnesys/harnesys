import type { MachineOrgEntry, OrgNodeIdentity } from '@harnesys/contracts';
import { NodeIdentityStore } from '../../domain/fleet/node-identity-store.port.ts';
import type { NodeRecord } from '../../domain/fleet/node-repository.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import type {
  ActiveUserSessionRow,
  SessionRecord,
} from '../../domain/identity/session-store.port.ts';
import { SessionStore } from '../../domain/identity/session-store.port.ts';
import type { UserRecord } from '../../domain/identity/user-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgDataPackPort } from '../../domain/machine/org-data-pack.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { DeploymentStoragePort } from '../../domain/persistence/deployment-storage.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { StorageMode } from '../../domain/persistence/storage-mode.ts';
import {
  SourceBackupSelectionPort,
  type SourceBackupSelectionRecord,
} from '../../domain/source/source-backup-selection.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
export class FakeUsers extends UserRepository {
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

export class FakeMemberships extends MembershipRepository {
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

export class FakeIdentitySessions extends SessionStore {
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

export class FakeNodes extends NodeRepository {
  readonly rows: NodeRecord[] = [];
  readonly roleUpdates: Array<{ nodeId: string; role: 'relay' | 'worker' }> = [];
  readonly importedDbBytes: Uint8Array[] = [];

  async insert(
    _orgId: string,
    node: { id: string; name: string; role: 'relay' | 'worker' },
  ): Promise<void> {
    this.rows.push({
      id: node.id,
      name: node.name,
      role: node.role,
      tokenHash: null,
      lastSeenAt: null,
      status: 'offline',
      enrolledAt: '2026-12-02T00:00:00.000Z',
      diskFreeBytes: null,
      diskTotalBytes: null,
      dockerAvailable: null,
    });
  }
  async findById(_orgId: string, nodeId: string): Promise<NodeRecord | null> {
    return this.rows.find((row) => row.id === nodeId) ?? null;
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
  async updateRoleAndToken(
    _orgId: string,
    nodeId: string,
    patch: { role: 'relay' | 'worker'; tokenHash: string | null },
  ): Promise<void> {
    this.roleUpdates.push({ nodeId, role: patch.role });
    const row = this.rows.find((entry) => entry.id === nodeId);
    if (row) {
      row.role = patch.role;
    }
  }
  async remove(): Promise<void> {}
  async readOrgName(): Promise<string | null> {
    return 'Promoted org';
  }
  async exportDbBytes(): Promise<Uint8Array> {
    return new Uint8Array();
  }
  async importDbBytes(_orgId: string, bytes: Uint8Array): Promise<void> {
    this.importedDbBytes.push(bytes);
  }
}

export class FakeIdentities extends NodeIdentityStore {
  readonly removed: string[] = [];
  readonly records = new Map<string, OrgNodeIdentity>();
  read(orgId: string): OrgNodeIdentity | null {
    return this.records.get(orgId) ?? null;
  }
  write(identity: OrgNodeIdentity): void {
    this.records.set(identity.orgId, identity);
  }
  async remove(orgId: string): Promise<void> {
    this.removed.push(orgId);
    this.records.delete(orgId);
  }
  list(): OrgNodeIdentity[] {
    return [...this.records.values()];
  }
}

export class FakeStore extends OrgMachineStore {
  entry: MachineOrgEntry | undefined;
  readonly upserted: MachineOrgEntry[] = [];
  list(): MachineOrgEntry[] {
    return this.entry ? [this.entry] : [];
  }
  upsert(entry: MachineOrgEntry): void {
    this.entry = entry;
    this.upserted.push(entry);
  }
  async remove(): Promise<void> {}
  getActive(): null {
    return null;
  }
  setActive(): void {}
  get(orgId: string): MachineOrgEntry | undefined {
    return this.entry?.orgId === orgId ? this.entry : undefined;
  }
}

export class FakeMachineConfig extends MachineConfigPort {
  constructor(private readonly id = 'relay-node') {
    super();
  }
  get(): { id: string; name: string; listen: string; token: string } {
    return { id: this.id, name: this.id, listen: '127.0.0.1:0', token: '' };
  }
  set(): void {}
}

export class FakeDataPack extends OrgDataPackPort {
  readonly unpacked: string[] = [];
  async pack(
    _input: { orgId: string; includeSourceIds: ReadonlySet<string> },
    _outPath: string,
  ): Promise<null> {
    return null;
  }
  async unpack(
    orgId: string,
    _archivePath: string,
    _sources: unknown[],
    _originDataDir: string,
    _originHostId: string,
  ): Promise<void> {
    this.unpacked.push(orgId);
  }
}

export class FakeSources extends SourceRegistryPort {
  async list(): Promise<[]> {
    return [];
  }
  async findById(): Promise<null> {
    return null;
  }
  async findBySourceId(): Promise<null> {
    return null;
  }
  async findDefaultSource(): Promise<null> {
    return null;
  }
  async setDefaultSource(): Promise<void> {}
  async insert(): Promise<void> {}
  async updateVisibility(): Promise<void> {}
  async updateName(): Promise<void> {}
  async updateDistribution(): Promise<void> {}
  async updateVcs(): Promise<void> {}
  async updateAvailability(): Promise<void> {}
  async updateLspJson(): Promise<void> {}
  async updateFingerprint(): Promise<void> {}
  async remove(): Promise<void> {}
}

export class FakeBackupSelection extends SourceBackupSelectionPort {
  readonly rows: SourceBackupSelectionRecord[] = [];

  async listForOrg(orgId: string): Promise<SourceBackupSelectionRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  async setInclude(
    orgId: string,
    sourceId: string,
    include: boolean,
    updatedAt: string,
  ): Promise<void> {
    this.rows.push({ orgId, sourceId, include, updatedAt });
  }
  async ensureWorkspaceRow(): Promise<void> {}
  async removeForSource(): Promise<void> {}
}

export class FakeOrgDb extends OrgDbPort {
  readonly imported: Uint8Array[] = [];

  async bootstrap(): Promise<void> {}
  async bootstrapForImport(): Promise<void> {}
  async rename(): Promise<void> {}
  async remove(): Promise<void> {}
  async exists(): Promise<boolean> {
    return false;
  }
  async snapshot(): Promise<void> {}
  async restore(): Promise<void> {}
  teardown<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return Promise.resolve(work());
  }
}

export class FakeStorage extends DeploymentStoragePort {
  constructor(private readonly value: StorageMode = 'sqlite') {
    super();
  }
  mode(): StorageMode {
    return this.value;
  }
}

export class FakeTransactions extends OrgTransactionPort {
  runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return Promise.resolve(work());
  }
  afterCommit(): void {}
}

export function userRecord(id: string, updatedAt: string, isHostAdmin = false): UserRecord {
  return {
    id,
    login: `${id}@login`,
    name: id,
    avatar: null,
    color: null,
    passwordHash: `hash-${id}`,
    isHostAdmin,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt,
  };
}

export function sessionRecord(id: string, familyId: string, userId: string): SessionRecord {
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

export { FakePromoteSessions, FakeTicketKeys } from './promote-relay.session-fixtures.ts';
