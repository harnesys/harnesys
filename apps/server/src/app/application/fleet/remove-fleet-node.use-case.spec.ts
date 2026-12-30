import { describe, expect, test } from 'bun:test';
import type { MachineOrgEntry } from '@harnesys/contracts';
import { RuntimeSnapshotSchema } from '@harnesys/contracts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type {
  ExecutionProfileRecord,
  ProfileUsage,
} from '../../domain/execution-profile/execution-profile.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import {
  type InsertNodeInput,
  type NodeRecord,
  NodeRepository,
} from '../../domain/fleet/node-repository.port.ts';
import {
  OrgAudit,
  type OrgAuditPage,
  type OrgAuditRow,
} from '../../domain/fleet/org-audit.port.ts';
import { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { BuildOrgExecutionSnapshotUseCase } from './build-org-execution-snapshot.use-case.ts';
import { FakeHub, FakePending } from './remove-fleet-node.fakes.ts';
import { RemoveFleetNodeUseCase } from './remove-fleet-node.use-case.ts';

class FakeStore extends OrgMachineStore {
  constructor(private readonly entries: MachineOrgEntry[]) {
    super();
  }
  list(): MachineOrgEntry[] {
    return this.entries;
  }
  upsert(): void {}
  async remove(): Promise<void> {}
  getActive(): string | null {
    return this.entries[0]?.orgId ?? null;
  }
  setActive(): void {}
  get(orgId: string): MachineOrgEntry | undefined {
    return this.entries.find((entry) => entry.orgId === orgId);
  }
}
class FakeNodes extends NodeRepository {
  removed: string[] = [];
  cleared: string[] = [];
  constructor(private node: NodeRecord | null) {
    super();
  }
  async insert(_orgId: string, _node: InsertNodeInput): Promise<void> {}
  async findById(): Promise<NodeRecord | null> {
    return this.node;
  }
  async findByName(): Promise<NodeRecord | null> {
    return this.node;
  }
  async findByTokenHash(): Promise<NodeRecord | null> {
    return this.node;
  }
  async list(): Promise<NodeRecord[]> {
    return this.node ? [this.node] : [];
  }
  async updatePresence(): Promise<void> {}
  async setStatus(): Promise<void> {}
  async updateRoleAndToken(
    _orgId: string,
    nodeId: string,
    patch: { role: 'relay' | 'worker'; tokenHash: string | null },
  ): Promise<void> {
    if (patch.tokenHash === null) {
      this.cleared.push(nodeId);
    }
    if (this.node && this.node.id === nodeId) {
      this.node = { ...this.node, tokenHash: patch.tokenHash, role: patch.role };
    }
  }
  async remove(_orgId: string, nodeId: string): Promise<void> {
    this.removed.push(nodeId);
    this.node = null;
  }
  async readOrgName(): Promise<string | null> {
    return null;
  }
  async exportDbBytes(): Promise<Uint8Array> {
    return new Uint8Array();
  }
  async importDbBytes(): Promise<void> {}
}
function profileRecord(profileId: string, nodeIds: string[]): ExecutionProfileRecord {
  return {
    id: profileId,
    orgId: 'org-1',
    name: profileId,
    system: false,
    nodeIds,
    isolation: 'host',
    dockerImage: null,
    sandboxPolicy: { mode: 'off' },
  };
}
class FakeProfiles extends ExecutionProfilePort {
  stripped: string[] = [];
  constructor(private readonly membership: Map<string, string[]>) {
    super();
  }
  async list(): Promise<ExecutionProfileRecord[]> {
    return [...this.membership.entries()].map(([id, nodeIds]) => profileRecord(id, nodeIds));
  }
  async findById(_orgId: string, profileId: string): Promise<ExecutionProfileRecord | undefined> {
    const nodeIds = this.membership.get(profileId);
    if (!nodeIds) {
      return undefined;
    }
    return profileRecord(profileId, nodeIds);
  }
  async findByName(): Promise<ExecutionProfileRecord | undefined> {
    return undefined;
  }
  async insert(): Promise<ExecutionProfileRecord> {
    throw new Error('unused');
  }
  update(): Promise<ExecutionProfileRecord> {
    throw new Error('unused');
  }
  async setNodes(
    _orgId: string,
    profileId: string,
    nodeIds: string[],
  ): Promise<ExecutionProfileRecord> {
    this.membership.set(profileId, nodeIds);
    return profileRecord(profileId, nodeIds);
  }
  async removeNodeFromAll(_orgId: string, nodeId: string): Promise<void> {
    this.stripped.push(nodeId);
    for (const [profileId, nodeIds] of this.membership) {
      this.membership.set(
        profileId,
        nodeIds.filter((id) => id !== nodeId),
      );
    }
  }
  async getDefault(): Promise<string | undefined> {
    return undefined;
  }
  async setDefault(): Promise<void> {}
  async getDefaultHostSandboxMode(): Promise<'off'> {
    return 'off';
  }
  async setDefaultHostSandboxMode(): Promise<void> {}
  async delete(): Promise<void> {}
  async ensureLocalDefault(): Promise<ExecutionProfileRecord> {
    throw new Error('unused');
  }
  async countUsage(): Promise<ProfileUsage> {
    return { orgDefault: false, agents: 0, boardRules: 0 };
  }
}
class FakeEvents extends FleetEventsPort {
  emit(): void {}
  subscribe(): () => void {
    return () => undefined;
  }
}

class FakeKeys extends TicketKeyStore {
  rotated: string[] = [];
  async get(): Promise<string | null> {
    return null;
  }
  async ensure(orgId: string): Promise<string> {
    return `key:${orgId}`;
  }
  async rotate(orgId: string): Promise<string> {
    this.rotated.push(orgId);
    return `rotated:${orgId}`;
  }
}

class FakeAudit extends OrgAudit {
  rows: Array<{ orgId: string; row: OrgAuditRow }> = [];
  async append(orgId: string, row: OrgAuditRow): Promise<void> {
    this.rows.push({ orgId, row });
  }
  async list(): Promise<OrgAuditPage> {
    return { items: [], total: 0 };
  }
}

class FakeRevisions extends OrgConfigRevisionPort {
  private revision = 1;
  private contentHash = 'hash';
  async get(): Promise<{ revision: number; contentHash: string }> {
    return { revision: this.revision, contentHash: this.contentHash };
  }
  async sync(_orgId: string, contentHash: string): Promise<{ revision: number; bumped: boolean }> {
    if (contentHash === this.contentHash) {
      return { revision: this.revision, bumped: false };
    }
    this.revision += 1;
    this.contentHash = contentHash;
    return { revision: this.revision, bumped: true };
  }
}

function fakeBuildSnapshot(): BuildOrgExecutionSnapshotUseCase {
  const fake = Object.create(
    BuildOrgExecutionSnapshotUseCase.prototype,
  ) as BuildOrgExecutionSnapshotUseCase;
  fake.execute = async () => ({
    schemaVersion: 2,
    revision: 1,
    agents: [],
    sources: [],
    repositoryWorktrees: [],
    hosts: [],
    connections: [],
    providers: [],
    models: [],
    fileAccessRules: [],
    runtime: RuntimeSnapshotSchema.parse({}),
  });
  return fake;
}

function fakeExecutor(): LocalExecutorPort {
  const fake = Object.create(LocalExecutorPort.prototype) as LocalExecutorPort;
  fake.lifecycle = () => Promise.reject(new Error('unused'));
  return fake;
}

const relayOrg: MachineOrgEntry = {
  orgId: 'org-1',
  name: 'Org',
  description: '',
  role: 'relay',
};

describe('RemoveFleetNodeUseCase', () => {
  test('removes node and strips profile membership', async () => {
    const node: NodeRecord = {
      id: 'worker-1',
      name: 'Worker',
      role: 'worker',
      tokenHash: 'hash',
      lastSeenAt: null,
      status: 'online',
      enrolledAt: new Date().toISOString(),
      diskFreeBytes: null,
      diskTotalBytes: null,
      dockerAvailable: null,
      osSandboxAvailable: null,
    };
    const nodes = new FakeNodes(node);
    const profiles = new FakeProfiles(new Map([['profile-a', ['worker-1', 'worker-2']]]));
    const hub = new FakeHub();
    const keys = new FakeKeys();
    const audit = new FakeAudit();
    const useCase = new RemoveFleetNodeUseCase(
      new FakeStore([relayOrg]),
      nodes,
      profiles,
      new FakePending(),
      hub,
      new FakeEvents(),
      fakeExecutor(),
      new FakeRevisions(),
      keys,
      audit,
      fakeBuildSnapshot(),
    );
    await useCase.execute({
      principal: {
        kind: 'user',
        userId: 'user-1',
        orgId: 'org-1',
        capabilities: ['fleet.manage'],
        isHostAdmin: false,
      },
      orgId: 'org-1',
      nodeId: 'worker-1',
    });
    expect(profiles.stripped).toEqual(['worker-1']);
    expect((await profiles.findById('org-1', 'profile-a'))?.nodeIds).toEqual(['worker-2']);
    expect(nodes.cleared).toEqual(['worker-1']);
    expect(nodes.removed).toEqual(['worker-1']);
    expect(hub.closed).toEqual([{ orgId: 'org-1', nodeId: 'worker-1' }]);
    expect(hub.detached).toEqual([]);
    expect(keys.rotated).toEqual(['org-1']);
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({
      orgId: 'org-1',
      row: { actorKind: 'user', actorId: 'user-1', action: 'node_removed', resource: 'worker-1' },
    });
  });

  test('closes active worker socket after sending NODE_REMOVED', async () => {
    const node: NodeRecord = {
      id: 'worker-1',
      name: 'Worker',
      role: 'worker',
      tokenHash: 'hash',
      lastSeenAt: null,
      status: 'online',
      enrolledAt: new Date().toISOString(),
      diskFreeBytes: null,
      diskTotalBytes: null,
      dockerAvailable: null,
      osSandboxAvailable: null,
    };
    const hub = new FakeHub(new Set(['org-1:worker-1']));
    const useCase = new RemoveFleetNodeUseCase(
      new FakeStore([relayOrg]),
      new FakeNodes(node),
      new FakeProfiles(new Map()),
      new FakePending(),
      hub,
      new FakeEvents(),
      fakeExecutor(),
      new FakeRevisions(),
      new FakeKeys(),
      new FakeAudit(),
      fakeBuildSnapshot(),
    );
    await useCase.execute({
      principal: {
        kind: 'user',
        userId: 'user-1',
        orgId: 'org-1',
        capabilities: ['fleet.manage'],
        isHostAdmin: false,
      },
      orgId: 'org-1',
      nodeId: 'worker-1',
    });
    expect(hub.commands).toEqual([
      {
        orgId: 'org-1',
        nodeId: 'worker-1',
        command: { type: 'NODE_REMOVED', orgId: 'org-1' },
      },
    ]);
    expect(hub.closed).toEqual([{ orgId: 'org-1', nodeId: 'worker-1' }]);
    expect(hub.events).toEqual(['cmd:org-1:worker-1:NODE_REMOVED', 'close:org-1:worker-1']);
  });
});
