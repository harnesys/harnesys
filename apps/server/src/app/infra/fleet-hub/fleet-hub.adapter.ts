import { randomUUID } from 'node:crypto';
import { Injectable, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { type NodeStatus, PRESENCE_OFFLINE_AFTER_MS } from '@harnesys/contracts';
import { CONSOLE_LOGGER } from 'harnesys';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import {
  FleetHubPort,
  type FleetPresenceNode,
  type PeerRef,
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

interface PeerEntry {
  orgId: string;
  nodeId: string;
  connectionId: string;
  send: (data: string) => void;
  close?: () => void;
}

function peerKey(orgId: string, nodeId: string): string {
  return `${orgId}:${nodeId}`;
}

@Injectable()
export class FleetHubAdapter extends FleetHubPort implements ModuleInitHook, ModuleDestroyHook {
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private readonly peers = new Map<string, PeerEntry>();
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
    this.proxy.failAll(new Error('proxy_failed'));
  }

  attachPeer(
    orgId: string,
    nodeId: string,
    send: (data: string) => void,
    close?: () => void,
  ): string {
    const key = peerKey(orgId, nodeId);
    const previous = this.peers.get(key);
    const connectionId = randomUUID();
    const entry: PeerEntry =
      close === undefined
        ? { orgId, nodeId, connectionId, send }
        : { orgId, nodeId, connectionId, send, close };
    this.peers.set(key, entry);
    if (previous?.close !== undefined) {
      try {
        previous.close();
      } catch {
        // superseded socket already closed
      }
    }
    void this.drainQueued(orgId, nodeId, connectionId).catch((error: unknown) => {
      CONSOLE_LOGGER.error(`fleet command drain failed: ${String(error)}`);
    });
    return connectionId;
  }

  private async drainQueued(orgId: string, nodeId: string, connectionId: string): Promise<void> {
    const key = peerKey(orgId, nodeId);
    for (const row of await this.commands.list(orgId, nodeId)) {
      const peer = this.peers.get(key);
      if (!peer || peer.connectionId !== connectionId) {
        return;
      }
      const command = await this.commands.claim(orgId, nodeId, row.id);
      if (command === null) {
        continue;
      }
      const active = this.peers.get(key);
      if (!active || active.connectionId !== connectionId) {
        await this.commands.release(orgId, row.id);
        return;
      }
      try {
        active.send(JSON.stringify({ kind: 'COMMAND', commandId: randomUUID(), command }));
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

  detachPeer(orgId: string, nodeId: string, connectionId?: string): void {
    const key = peerKey(orgId, nodeId);
    const current = this.peers.get(key);
    if (!current) {
      return;
    }
    if (connectionId !== undefined && current.connectionId !== connectionId) {
      return;
    }
    this.peers.delete(key);
  }

  override closePeer(orgId: string, nodeId: string): void {
    const key = peerKey(orgId, nodeId);
    const current = this.peers.get(key);
    if (!current) {
      return;
    }
    this.peers.delete(key);
    try {
      current.close?.();
    } catch {
      // socket already closed
    }
  }

  hasPeer(orgId: string, nodeId: string): boolean {
    return this.peers.has(peerKey(orgId, nodeId));
  }

  peerNodeIds(orgId: string): string[] {
    const ids: string[] = [];
    for (const peer of this.peers.values()) {
      if (peer.orgId === orgId) {
        ids.push(peer.nodeId);
      }
    }
    return ids;
  }

  broadcastToOrg(orgId: string, payload: string): number {
    let sent = 0;
    for (const nodeId of this.peerNodeIds(orgId)) {
      if (this.sendToPeer(orgId, nodeId, payload)) {
        sent += 1;
      }
    }
    return sent;
  }

  sendToPeer(orgId: string, nodeId: string, payload: string): boolean {
    const peer = this.peers.get(peerKey(orgId, nodeId));
    if (!peer) {
      return false;
    }
    try {
      peer.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  async routeCommand(orgId: string, nodeId: string, command: WorkerCommand): Promise<void> {
    const peer = this.peers.get(peerKey(orgId, nodeId));
    if (peer) {
      try {
        peer.send(JSON.stringify({ kind: 'COMMAND', commandId: randomUUID(), command }));
      } catch {
        // socket closed between attach and send: keep the durable queue path
        await this.enqueueCommand(orgId, nodeId, command);
        return;
      }
      return;
    }
    await this.enqueueCommand(orgId, nodeId, command);
  }

  private async enqueueCommand(
    orgId: string,
    nodeId: string,
    command: WorkerCommand,
  ): Promise<void> {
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
    orgId: string,
    nodeId: string,
    input: ProxyHttpRequest,
    timeoutMs: number,
  ): Promise<ProxyHttpResult> {
    const key = peerKey(orgId, nodeId);
    return this.proxy.request({ orgId, nodeId }, () => this.peers.get(key)?.send, input, timeoutMs);
  }

  resolveProxyResult(requestId: string, result: ProxyHttpResult, sender: PeerRef): boolean {
    return this.proxy.resolve(requestId, result, sender);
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
        osSandboxAvailable: row.osSandboxAvailable,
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
      osSandboxAvailable: input.osSandboxAvailable,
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
