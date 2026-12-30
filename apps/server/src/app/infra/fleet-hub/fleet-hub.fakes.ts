import { hashNodeToken } from '../../application/fleet/hash-node-token.ts';
import {
  type FleetChangedListener,
  FleetEventsPort,
} from '../../domain/fleet/fleet-events.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { NodeRecord } from '../../domain/fleet/node-repository.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

export class MemoryHubNodes extends NodeRepository {
  private readonly rows = new Map<string, NodeRecord>();

  add(orgId: string, nodeId: string, token: string): void {
    this.rows.set(`${orgId}:${hashNodeToken(token)}`, {
      id: nodeId,
      name: nodeId,
      role: 'worker',
      tokenHash: hashNodeToken(token),
      lastSeenAt: null,
      status: 'online',
      enrolledAt: '2026-01-01T00:00:00.000Z',
      diskFreeBytes: null,
      diskTotalBytes: null,
      dockerAvailable: null,
      osSandboxAvailable: null,
    });
  }

  async insert(): Promise<void> {}
  async findById(orgId: string, nodeId: string): Promise<NodeRecord | null> {
    for (const [key, row] of this.rows) {
      if (key.startsWith(`${orgId}:`) && row.id === nodeId) {
        return row;
      }
    }
    return null;
  }
  async findByName(): Promise<NodeRecord | null> {
    return null;
  }
  async findByTokenHash(orgId: string, tokenHash: string): Promise<NodeRecord | null> {
    return this.rows.get(`${orgId}:${tokenHash}`) ?? null;
  }
  async list(): Promise<NodeRecord[]> {
    return [];
  }
  async updatePresence(): Promise<void> {}
  async setStatus(): Promise<void> {}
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

export class NoopHubStore extends OrgMachineStore {
  list() {
    return [];
  }
  upsert(): void {}
  remove(): void {}
  getActive(): string | null {
    return null;
  }
  setActive(): void {}
  get() {
    return undefined;
  }
}

export class NoopHubEvents extends FleetEventsPort {
  subscribe(_listener: FleetChangedListener): () => void {
    return () => {};
  }
  emit(): void {}
}

export class NoopHubCommands extends NodeCommandQueuePort {
  async enqueue(): Promise<void> {}
  async list(): Promise<Array<{ id: string; command: WorkerCommand }>> {
    return [];
  }
  async claim(): Promise<WorkerCommand | null> {
    return null;
  }
  async complete(): Promise<void> {}
  async release(): Promise<void> {}
  async remove(): Promise<void> {}
  async removeByRunPlace(): Promise<void> {}
  async drain(): Promise<void> {}
}
