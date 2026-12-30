import { describe, expect, test } from 'bun:test';
import type { MachineOrgEntry, NodeStatus } from '@harnesys/contracts';
import { CannotRemoveRelayException } from '../../domain/fleet/fleet.error.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { FleetHubPort, type FleetPresenceNode } from '../../domain/fleet/fleet-hub.port.ts';
import {
  type InsertNodeInput,
  type NodeRecord,
  NodeRepository,
} from '../../domain/fleet/node-repository.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { DisconnectFleetNodeUseCase } from './disconnect-fleet-node.use-case.ts';
import { ReconnectFleetNodeUseCase } from './reconnect-fleet-node.use-case.ts';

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
  statuses = new Map<string, NodeStatus>();
  constructor(private readonly node: NodeRecord | null) {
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
  async setStatus(_orgId: string, nodeId: string, status: NodeStatus): Promise<void> {
    this.statuses.set(nodeId, status);
  }
  async updateRoleAndToken(): Promise<void> {}
  async remove(): Promise<void> {}
  async readOrgName(): Promise<string | null> {
    return null;
  }
  async exportDbBytes(): Promise<Uint8Array> {
    return new Uint8Array();
  }
  async importDbBytes(): Promise<void> {}
}

class FakeHub extends FleetHubPort {
  detached: Array<{ orgId: string; nodeId: string }> = [];
  commands: Array<{ orgId: string; nodeId: string; command: WorkerCommand }> = [];
  constructor(private readonly online: Set<string> = new Set()) {
    super();
  }
  async listPresence(): Promise<FleetPresenceNode[]> {
    return [];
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
  detachPeer(orgId: string, nodeId: string): void {
    this.detached.push({ orgId, nodeId });
  }
  hasPeer(orgId: string, nodeId: string): boolean {
    return this.online.has(`${orgId}:${nodeId}`);
  }
  peerNodeIds(): string[] {
    return [...this.online];
  }
  broadcastToOrg(): number {
    return 0;
  }
  sendToPeer(): boolean {
    return false;
  }
  async routeCommand(orgId: string, nodeId: string, command: WorkerCommand): Promise<void> {
    this.commands.push({ orgId, nodeId, command });
  }
  requestHttpProxy(): Promise<{ status: number; body: string; contentType: string | null }> {
    return Promise.resolve({ status: 0, body: '', contentType: null });
  }
  resolveProxyResult(): boolean {
    return false;
  }
}

class FakeEvents extends FleetEventsPort {
  emit(): void {}
  subscribe(): () => void {
    return () => undefined;
  }
}

const relayOrg: MachineOrgEntry = {
  orgId: 'org-1',
  name: 'Org',
  description: '',
  role: 'relay',
};

function workerNode(overrides: Partial<NodeRecord> = {}): NodeRecord {
  return {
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
    ...overrides,
  };
}

describe('DisconnectFleetNodeUseCase', () => {
  test('sets draining and detaches peer', async () => {
    const nodes = new FakeNodes(workerNode());
    const hub = new FakeHub(new Set(['org-1:worker-1']));
    const useCase = new DisconnectFleetNodeUseCase(
      new FakeStore([relayOrg]),
      nodes,
      hub,
      new FakeEvents(),
    );
    await useCase.execute({ orgId: 'org-1', nodeId: 'worker-1' });
    expect(nodes.statuses.get('worker-1')).toBe('draining');
    expect(hub.detached).toEqual([{ orgId: 'org-1', nodeId: 'worker-1' }]);
    expect(hub.commands).toEqual([
      { orgId: 'org-1', nodeId: 'worker-1', command: { type: 'NODE_DRAIN' } },
    ]);
  });

  test('cannot disconnect relay node', async () => {
    const useCase = new DisconnectFleetNodeUseCase(
      new FakeStore([relayOrg]),
      new FakeNodes(workerNode({ id: 'relay-1', role: 'relay' })),
      new FakeHub(),
      new FakeEvents(),
    );
    await expect(useCase.execute({ orgId: 'org-1', nodeId: 'relay-1' })).rejects.toThrow(
      CannotRemoveRelayException,
    );
  });
});

describe('ReconnectFleetNodeUseCase', () => {
  test('clears draining and sends NODE_RESUME to a connected worker', async () => {
    const nodes = new FakeNodes(workerNode({ status: 'draining' }));
    const hub = new FakeHub(new Set(['org-1:worker-1']));
    const useCase = new ReconnectFleetNodeUseCase(
      new FakeStore([relayOrg]),
      nodes,
      hub,
      new FakeEvents(),
    );
    await useCase.execute({ orgId: 'org-1', nodeId: 'worker-1' });
    expect(nodes.statuses.get('worker-1')).toBe('online');
    expect(hub.commands).toEqual([
      { orgId: 'org-1', nodeId: 'worker-1', command: { type: 'NODE_RESUME' } },
    ]);
  });

  test('clears draining while the worker is offline without queueing a command', async () => {
    const nodes = new FakeNodes(workerNode({ status: 'draining' }));
    const hub = new FakeHub();
    const useCase = new ReconnectFleetNodeUseCase(
      new FakeStore([relayOrg]),
      nodes,
      hub,
      new FakeEvents(),
    );
    await useCase.execute({ orgId: 'org-1', nodeId: 'worker-1' });
    expect(nodes.statuses.get('worker-1')).toBe('online');
    expect(hub.commands).toEqual([]);
  });

  test('cannot reconnect relay node', async () => {
    const useCase = new ReconnectFleetNodeUseCase(
      new FakeStore([relayOrg]),
      new FakeNodes(workerNode({ id: 'relay-1', role: 'relay' })),
      new FakeHub(),
      new FakeEvents(),
    );
    await expect(useCase.execute({ orgId: 'org-1', nodeId: 'relay-1' })).rejects.toThrow(
      CannotRemoveRelayException,
    );
  });
});
