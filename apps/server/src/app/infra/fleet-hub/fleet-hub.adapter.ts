import { randomUUID } from 'node:crypto';
import { Injectable, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { type NodeStatus, PRESENCE_OFFLINE_AFTER_MS } from '@harnesys/contracts';
import { CONSOLE_LOGGER } from 'harnesys';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import {
  FleetHubPort,
  type FleetPresenceNode,
  type PresencePingInput,
  type ProxyHttpRequest,
  type ProxyHttpResult,
} from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { ProxyRequestTracker } from './proxy-requests.ts';

const SWEEP_INTERVAL_MS = 30_000;

@Injectable()
export class FleetHubAdapter extends FleetHubPort implements ModuleInitHook, ModuleDestroyHook {
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private readonly peers = new Map<string, (data: string) => void>();
  private readonly peerClosers = new Map<string, () => void>();
  private readonly peerOrgs = new Map<string, string>();
  private readonly proxy = new ProxyRequestTracker();

  constructor(
    private readonly nodes: NodeRepository,
    private readonly store: OrgMachineStore,
    private readonly commands: NodeCommandQueuePort,
    private readonly events: FleetEventsPort,
  ) {
    super();
  }

  onModuleInit(): void {
    this.start();
  }

  onModuleDestroy(): void {
    this.stop();
  }

  start(): void {
    if (this.sweepTimer) {
      return;
    }
    this.sweepTimer = setInterval(() => {
      void this.sweepOffline().catch((error: unknown) => {
        CONSOLE_LOGGER.error(`fleet presence sweep failed: ${String(error)}`);
      });
    }, SWEEP_INTERVAL_MS);
  }

  stop(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.peers.clear();
    this.peerClosers.clear();
    this.peerOrgs.clear();
    this.proxy.failAll(new Error('proxy_failed'));
  }

  attachPeer(
    orgId: string,
    nodeId: string,
    send: (data: string) => void,
    close?: () => void,
  ): void {
    this.peers.set(nodeId, send);
    if (close === undefined) {
      this.peerClosers.delete(nodeId);
    } else {
      this.peerClosers.set(nodeId, close);
    }
    this.peerOrgs.set(nodeId, orgId);
    void this.drainQueued(orgId, nodeId).catch((error: unknown) => {
      CONSOLE_LOGGER.error(`fleet command drain failed: ${String(error)}`);
    });
  }

  private async drainQueued(orgId: string, nodeId: string): Promise<void> {
    for (const row of await this.commands.list(orgId, nodeId)) {
      const peer = this.peers.get(nodeId);
      if (!peer) {
        return;
      }
      const command = await this.commands.claim(orgId, nodeId, row.id);
      if (command === null) {
        continue;
      }
      try {
        peer(JSON.stringify({ kind: 'COMMAND', commandId: randomUUID(), command }));
      } catch {
        await this.commands.release(orgId, row.id);
        return;
      }
      if (command.type === 'RUN_PLACE') {
        await this.commands.release(orgId, row.id);
      } else {
        await this.commands.complete(orgId, row.id);
      }
    }
  }

  detachPeer(nodeId: string): void {
    this.peers.delete(nodeId);
    this.peerClosers.delete(nodeId);
    this.peerOrgs.delete(nodeId);
  }

  override closePeer(nodeId: string): void {
    const close = this.peerClosers.get(nodeId);
    this.detachPeer(nodeId);
    try {
      close?.();
    } catch {
      // socket already closed
    }
  }

  hasPeer(nodeId: string): boolean {
    return this.peers.has(nodeId);
  }

  peerNodeIds(orgId: string): string[] {
    const ids: string[] = [];
    for (const [nodeId, peerOrgId] of this.peerOrgs) {
      if (peerOrgId === orgId && this.peers.has(nodeId)) {
        ids.push(nodeId);
      }
    }
    return ids;
  }

  broadcastToOrg(orgId: string, payload: string): number {
    let sent = 0;
    for (const nodeId of this.peerNodeIds(orgId)) {
      if (this.sendToPeer(nodeId, payload)) {
        sent += 1;
      }
    }
    return sent;
  }

  sendToPeer(nodeId: string, payload: string): boolean {
    const send = this.peers.get(nodeId);
    if (!send) {
      return false;
    }
    try {
      send(payload);
      return true;
    } catch {
      return false;
    }
  }

  async routeCommand(nodeId: string, command: WorkerCommand): Promise<void> {
    const send = this.peers.get(nodeId);
    if (send) {
      try {
        send(JSON.stringify({ kind: 'COMMAND', commandId: randomUUID(), command }));
      } catch {
        // socket closed between attach and send: keep the durable queue path
        await this.enqueueCommand(nodeId, command);
        return;
      }
      return;
    }
    await this.enqueueCommand(nodeId, command);
  }

  private async enqueueCommand(nodeId: string, command: WorkerCommand): Promise<void> {
    const orgId = this.peerOrgs.get(nodeId) ?? (await this.orgIdForNode(nodeId));
    if (!orgId) {
      return;
    }
    if (command.type === 'RUN_PLACE' && (await this.hasQueuedRunPlace(orgId, nodeId, command))) {
      return;
    }
    await this.commands.enqueue(orgId, nodeId, command);
  }

  private async hasQueuedRunPlace(
    orgId: string,
    nodeId: string,
    command: Extract<WorkerCommand, { type: 'RUN_PLACE' }>,
  ): Promise<boolean> {
    return (await this.commands.list(orgId, nodeId)).some(
      (row) =>
        row.command.type === 'RUN_PLACE' &&
        row.command.envelope.runId === command.envelope.runId &&
        row.command.envelope.leaseEpoch === command.envelope.leaseEpoch,
    );
  }

  requestHttpProxy(
    nodeId: string,
    input: ProxyHttpRequest,
    timeoutMs: number,
  ): Promise<ProxyHttpResult> {
    return this.proxy.request(() => this.peers.get(nodeId), input, timeoutMs);
  }

  resolveProxyResult(requestId: string, result: ProxyHttpResult): void {
    this.proxy.resolve(requestId, result);
  }

  async listPresence(orgId: string): Promise<FleetPresenceNode[]> {
    const nowMs = Date.now();
    return (await this.nodes.list(orgId)).map((row) => {
      const status = resolveStatus(row.status, row.lastSeenAt, nowMs, row.role);
      return {
        id: row.id,
        name: row.name,
        role: row.role,
        status,
        lastSeenAt: row.lastSeenAt,
        enrolledAt: row.enrolledAt,
        diskFreeBytes: row.diskFreeBytes,
        diskTotalBytes: row.diskTotalBytes,
        dockerAvailable: row.dockerAvailable,
      };
    });
  }

  async notePing(input: PresencePingInput): Promise<NodeStatus | null> {
    const row = await this.nodes.findById(input.orgId, input.nodeId);
    if (!row) {
      return null;
    }
    const now = new Date().toISOString();
    const status: NodeStatus = row.status === 'draining' ? 'draining' : 'online';
    const changed = row.status !== status;
    await this.nodes.updatePresence(input.orgId, input.nodeId, {
      lastSeenAt: now,
      status,
      diskFreeBytes: input.diskFreeBytes,
      diskTotalBytes: input.diskTotalBytes,
      dockerAvailable: input.dockerAvailable,
    });
    if (changed) {
      this.events.emit(input.orgId);
    }
    return status;
  }

  async sweepOffline(nowIso?: string): Promise<void> {
    const nowMs = Date.parse(nowIso ?? new Date().toISOString());
    for (const entry of this.store.list()) {
      if (entry.role === 'relay') {
        await this.sweepOrgWorkers(entry.orgId, nowMs);
      }
    }
  }

  private async orgIdForNode(nodeId: string): Promise<string | null> {
    for (const entry of this.store.list()) {
      if (await this.nodes.findById(entry.orgId, nodeId)) {
        return entry.orgId;
      }
    }
    return null;
  }

  private async sweepOrgWorkers(orgId: string, nowMs: number): Promise<void> {
    let changed = false;
    for (const row of await this.nodes.list(orgId)) {
      if (shouldMarkOffline(row.role, row.status, row.lastSeenAt, nowMs)) {
        await this.nodes.setStatus(orgId, row.id, 'offline');
        changed = true;
      }
    }
    if (changed) {
      this.events.emit(orgId);
    }
  }
}

function isOnline(lastSeenAt: string | null, nowMs: number): boolean {
  if (lastSeenAt === null) {
    return false;
  }
  return nowMs - Date.parse(lastSeenAt) < PRESENCE_OFFLINE_AFTER_MS;
}

function shouldMarkOffline(
  role: 'relay' | 'worker',
  status: NodeStatus,
  lastSeenAt: string | null,
  nowMs: number,
): boolean {
  if (role === 'relay') {
    return false;
  }
  if (status !== 'online' && status !== 'draining') {
    return false;
  }
  return !isOnline(lastSeenAt, nowMs);
}

function resolveStatus(
  status: NodeStatus,
  lastSeenAt: string | null,
  nowMs: number,
  role: 'relay' | 'worker',
): NodeStatus {
  if (role === 'relay') {
    return 'online';
  }
  if (status === 'draining') {
    return isOnline(lastSeenAt, nowMs) ? 'draining' : 'offline';
  }
  return isOnline(lastSeenAt, nowMs) ? 'online' : 'offline';
}
