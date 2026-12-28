import type { NodeStatus } from '@harnesys/contracts';
import { FleetHubPort, type FleetPresenceNode } from '../../domain/fleet/fleet-hub.port.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import type { PendingPlacement } from '../../domain/fleet/pending-placement.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';

export class FakeHub extends FleetHubPort {
  closed: Array<{ orgId: string; nodeId: string }> = [];
  detached: Array<{ orgId: string; nodeId: string }> = [];
  commands: Array<{ orgId: string; nodeId: string; command: WorkerCommand }> = [];
  events: string[] = [];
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
    this.events.push(`detach:${orgId}:${nodeId}`);
  }
  override closePeer(orgId: string, nodeId: string): void {
    this.closed.push({ orgId, nodeId });
    this.events.push(`close:${orgId}:${nodeId}`);
  }
  hasPeer(orgId: string, nodeId: string): boolean {
    return this.online.has(`${orgId}:${nodeId}`);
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
  async routeCommand(orgId: string, nodeId: string, command: WorkerCommand): Promise<void> {
    this.commands.push({ orgId, nodeId, command });
    this.events.push(`cmd:${orgId}:${nodeId}:${command.type}`);
  }
  requestHttpProxy(): Promise<{ status: number; body: string; contentType: string | null }> {
    return Promise.resolve({ status: 0, body: '', contentType: null });
  }
  resolveProxyResult(): boolean {
    return false;
  }
}

export class FakePending extends PendingPlacementPort {
  async upsert(row: PendingPlacement): Promise<PendingPlacement> {
    return row;
  }
  async findByRun(): Promise<PendingPlacement | null> {
    return null;
  }
  async listByOrg(): Promise<PendingPlacement[]> {
    return [];
  }
  async listByProfile(): Promise<PendingPlacement[]> {
    return [];
  }
  async claim(): Promise<boolean> {
    return true;
  }
  async release(): Promise<void> {}
  async removeClaimed(): Promise<boolean> {
    return true;
  }
  async remove(): Promise<void> {}
  async updateReason(): Promise<void> {}
}
