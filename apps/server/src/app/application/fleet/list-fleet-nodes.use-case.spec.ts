import { describe, expect, test } from 'bun:test';
import type { MachineOrgEntry, NodeStatus, SnapshotAckStatus } from '@harnesys/contracts';
import { EventClaimPort, type EventClaimRecord } from '../../domain/fleet/event-claim.port.ts';
import { FleetHubPort, type FleetPresenceNode } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeSnapshotAckPort } from '../../domain/fleet/node-snapshot-ack.port.ts';
import { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { ListFleetNodesUseCase } from './list-fleet-nodes.use-case.ts';

class FakeOrgMachineStore extends OrgMachineStore {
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

class FakeFleetHubPort extends FleetHubPort {
  constructor(private readonly nodes: FleetPresenceNode[]) {
    super();
  }

  async listPresence(): Promise<FleetPresenceNode[]> {
    return this.nodes;
  }

  async notePing(): Promise<NodeStatus | null> {
    return null;
  }

  async sweepOffline(): Promise<void> {}

  start(): void {}

  stop(): void {}

  attachPeer(): string {
    return 'conn';
  }

  detachPeer(): void {}

  hasPeer(): boolean {
    return false;
  }

  peerNodeIds(): string[] {
    return [];
  }

  broadcastToOrg(): number {
    return 0;
  }

  sendToPeer(): boolean {
    return false;
  }

  async routeCommand(): Promise<void> {}

  requestHttpProxy(): Promise<{ status: number; body: string; contentType: string | null }> {
    return Promise.resolve({ status: 0, body: '', contentType: null });
  }

  resolveProxyResult(): boolean {
    return false;
  }
}

class FakeEventClaimPort extends EventClaimPort {
  constructor(private readonly counts: Record<string, number>) {
    super();
  }

  async grant(): Promise<EventClaimRecord | null> {
    return null;
  }

  async findByRun(): Promise<EventClaimRecord | null> {
    return null;
  }

  async findActiveByNode(): Promise<EventClaimRecord[]> {
    return [];
  }

  async countActiveByNode(_orgId: string, nodeId: string): Promise<number> {
    return this.counts[nodeId] ?? 0;
  }

  async renew(): Promise<boolean> {
    return false;
  }

  async markDone(): Promise<boolean> {
    return false;
  }

  async findExpired(): Promise<[]> {
    return [];
  }

  async releaseExpired(): Promise<number> {
    return 0;
  }
}

const baseNode = (overrides?: Partial<FleetPresenceNode>): FleetPresenceNode => ({
  id: 'node-1',
  name: 'relay',
  role: 'relay',
  status: 'online',
  lastSeenAt: new Date().toISOString(),
  enrolledAt: new Date().toISOString(),
  diskFreeBytes: 100,
  diskTotalBytes: 200,
  dockerAvailable: null,
  osSandboxAvailable: null,
  ...overrides,
});

const relayEntry: MachineOrgEntry = {
  orgId: 'org-1',
  name: 'Org',
  description: '',
  role: 'relay',
  relayUrl: 'http://localhost:47474',
};

class FakeNodeSnapshotAckPort extends NodeSnapshotAckPort {
  constructor(
    private readonly acks: Record<string, { revision: number; status: SnapshotAckStatus }> = {},
  ) {
    super();
  }

  async record(): Promise<void> {}

  async find(
    _orgId: string,
    nodeId: string,
  ): Promise<{ revision: number; status: SnapshotAckStatus } | null> {
    return this.acks[nodeId] ?? null;
  }

  async isReadyForRevision(orgId: string, nodeId: string, revision: number): Promise<boolean> {
    const ack = await this.find(orgId, nodeId);
    return ack !== null && ack.status === 'accepted' && ack.revision === revision;
  }
}

class FakeOrgConfigRevisionPort extends OrgConfigRevisionPort {
  async get(): Promise<{ revision: number; contentHash: string }> {
    return { revision: 2, contentHash: 'hash' };
  }

  async sync(): Promise<{ revision: number; bumped: boolean }> {
    return { revision: 2, bumped: false };
  }
}

function createUseCase(
  nodes: FleetPresenceNode[],
  entries: MachineOrgEntry[],
  claims: Record<string, number>,
  acks?: Record<string, { revision: number; status: SnapshotAckStatus }>,
) {
  return new ListFleetNodesUseCase(
    new FakeFleetHubPort(nodes),
    new FakeOrgMachineStore(entries),
    new FakeEventClaimPort(claims),
    new FakeNodeSnapshotAckPort(acks),
    new FakeOrgConfigRevisionPort(),
  );
}

describe('ListFleetNodesUseCase', () => {
  test('returns nodes with active claims and accepts work', async () => {
    const useCase = createUseCase(
      [
        baseNode({ id: 'node-1', role: 'relay', status: 'online' }),
        baseNode({ id: 'node-2', role: 'worker', status: 'online' }),
        baseNode({ id: 'node-3', role: 'worker', status: 'draining' }),
        baseNode({ id: 'node-4', role: 'worker', status: 'offline' }),
      ],
      [relayEntry],
      { 'node-2': 3, 'node-3': 1 },
      { 'node-2': { revision: 2, status: 'accepted' } },
    );

    const { nodes } = await useCase.execute('org-1');

    expect(nodes).toHaveLength(4);
    expect(nodes[0]).toMatchObject({
      id: 'node-1',
      activeClaims: 0,
      acceptsWork: true,
      configSync: 'ready',
    });
    expect(nodes[1]).toMatchObject({
      id: 'node-2',
      activeClaims: 3,
      acceptsWork: true,
      configSync: 'ready',
    });
    expect(nodes[2]).toMatchObject({ id: 'node-3', activeClaims: 1, acceptsWork: false });
    expect(nodes[3]).toMatchObject({ id: 'node-4', activeClaims: 0, acceptsWork: false });
  });

  test('rejects non-relay orgs', async () => {
    const useCase = createUseCase([], [{ ...relayEntry, role: 'worker' }], {});

    await expect(useCase.execute('org-1')).rejects.toThrow(
      'Organization is not a relay on this machine: org-1',
    );
  });

  test('rejects unknown orgs', async () => {
    const useCase = createUseCase([], [], {});

    await expect(useCase.execute('org-missing')).rejects.toThrow(
      'Organization not found: org-missing',
    );
  });
});
