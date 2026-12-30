import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import type { NodeStatus } from '@harnesys/contracts';
import { FleetNodeMissingException } from '../../domain/fleet/fleet.error.ts';
import { FleetHubPort, type FleetPresenceNode } from '../../domain/fleet/fleet-hub.port.ts';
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
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';
import { hashNodeToken } from './hash-node-token.ts';
import { RotateNodeTokenUseCase } from './rotate-node-token.use-case.ts';

class FakeNodes extends NodeRepository {
  updated: Array<{ orgId: string; nodeId: string; tokenHash: string | null }> = [];
  constructor(
    private node: NodeRecord | null,
    private readonly events: string[],
  ) {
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
    orgId: string,
    nodeId: string,
    patch: { role: 'relay' | 'worker'; tokenHash: string | null },
  ): Promise<void> {
    this.events.push('token_updated');
    this.updated.push({ orgId, nodeId, tokenHash: patch.tokenHash });
    if (this.node && this.node.id === nodeId) {
      this.node = { ...this.node, role: patch.role, tokenHash: patch.tokenHash };
    }
  }
  async remove(): Promise<void> {}
  async readOrgName(): Promise<string | null> {
    return null;
  }
  async exportDbBytes(): Promise<Uint8Array> {
    return new Uint8Array();
  }
  async importDbBytes(): Promise<void> {}
}

class FakeKeys extends TicketKeyStore {
  rotated: string[] = [];
  constructor(private readonly events: string[]) {
    super();
  }
  async get(): Promise<string | null> {
    return null;
  }
  async ensure(orgId: string): Promise<string> {
    return `key:${orgId}`;
  }
  async rotate(orgId: string): Promise<string> {
    this.events.push('ticket_key_rotated');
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

class FakeHub extends FleetHubPort {
  closed: Array<{ orgId: string; nodeId: string }> = [];
  constructor(private readonly events: string[]) {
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
  detachPeer(): void {}
  override closePeer(orgId: string, nodeId: string): void {
    this.events.push('peer_closed');
    this.closed.push({ orgId, nodeId });
  }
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

const workerNode: NodeRecord = {
  id: 'worker-1',
  name: 'Worker',
  role: 'worker',
  tokenHash: 'old-hash',
  lastSeenAt: null,
  status: 'online',
  enrolledAt: '2026-01-01T00:00:00.000Z',
  diskFreeBytes: null,
  diskTotalBytes: null,
  dockerAvailable: null,
  osSandboxAvailable: null,
};

const managerPrincipal = {
  kind: 'user' as const,
  userId: 'user-1',
  orgId: 'org-1',
  capabilities: ['fleet.manage' as const],
  isHostAdmin: false,
};

describe('RotateNodeTokenUseCase', () => {
  test('rotates token hash and ticket key and closes active peer WebSocket', async () => {
    const events: string[] = [];
    const nodes = new FakeNodes({ ...workerNode }, events);
    const keys = new FakeKeys(events);
    const audit = new FakeAudit();
    const hub = new FakeHub(events);
    const useCase = new RotateNodeTokenUseCase(nodes, keys, audit, hub);

    const res = await useCase.execute({
      principal: managerPrincipal,
      orgId: 'org-1',
      nodeId: 'worker-1',
    });

    expect(res.nodeId).toBe('worker-1');
    expect(res.token.length).toBeGreaterThan(20);
    expect(res.ticketKey).toBe('rotated:org-1');
    expect(nodes.updated).toEqual([
      { orgId: 'org-1', nodeId: 'worker-1', tokenHash: hashNodeToken(res.token) },
    ]);
    expect(keys.rotated).toEqual(['org-1']);
    expect(hub.closed).toEqual([{ orgId: 'org-1', nodeId: 'worker-1' }]);
    expect(events).toEqual(['token_updated', 'ticket_key_rotated', 'peer_closed']);
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({
      orgId: 'org-1',
      row: { action: 'node_rotated', resource: 'worker-1', result: 'ok' },
    });
  });

  test('does not close peer when caller lacks fleet.manage capability', async () => {
    const events: string[] = [];
    const hub = new FakeHub(events);
    const useCase = new RotateNodeTokenUseCase(
      new FakeNodes({ ...workerNode }, events),
      new FakeKeys(events),
      new FakeAudit(),
      hub,
    );

    await expect(
      useCase.execute({
        principal: { ...managerPrincipal, capabilities: [] },
        orgId: 'org-1',
        nodeId: 'worker-1',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(hub.closed).toEqual([]);
  });

  test('does not close peer when node is missing', async () => {
    const events: string[] = [];
    const hub = new FakeHub(events);
    const useCase = new RotateNodeTokenUseCase(
      new FakeNodes(null, events),
      new FakeKeys(events),
      new FakeAudit(),
      hub,
    );

    await expect(
      useCase.execute({
        principal: managerPrincipal,
        orgId: 'org-1',
        nodeId: 'missing-node',
      }),
    ).rejects.toThrow(FleetNodeMissingException);
    expect(hub.closed).toEqual([]);
  });
});
