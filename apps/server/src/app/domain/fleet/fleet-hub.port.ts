import type { NodeStatus } from '@harnesys/contracts';
import type { WorkerCommand } from './worker-command.ts';

export interface PresencePingInput {
  orgId: string;
  nodeId: string;
  diskFreeBytes?: number | null;
  diskTotalBytes?: number | null;
  dockerAvailable?: boolean | null;
  osSandboxAvailable?: boolean | null;
}

export interface ProxyHttpRequest {
  method: string;
  path: string;
  body?: string | null;
  contentType?: string | null;
}

export interface ProxyHttpResult {
  status: number;
  body: string;
  contentType: string | null;
  headers?: Record<string, string> | null;
}

export interface FleetPresenceNode {
  id: string;
  name: string;
  role: 'relay' | 'worker';
  status: NodeStatus;
  lastSeenAt: string | null;
  enrolledAt: string;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  dockerAvailable: boolean | null;
  osSandboxAvailable: boolean | null;
}

export interface PeerRef {
  orgId: string;
  nodeId: string;
}

export abstract class FleetHubPort {
  abstract listPresence(orgId: string): Promise<FleetPresenceNode[]>;
  abstract notePing(input: PresencePingInput): Promise<NodeStatus | null>;
  abstract sweepOffline(nowIso?: string): Promise<void>;
  abstract start(): void;
  abstract stop(): void;
  abstract attachPeer(
    orgId: string,
    nodeId: string,
    send: (data: string) => void,
    close?: () => void,
  ): string;
  abstract detachPeer(orgId: string, nodeId: string, connectionId?: string): void;
  closePeer(orgId: string, nodeId: string): void {
    this.detachPeer(orgId, nodeId);
  }
  abstract hasPeer(orgId: string, nodeId: string): boolean;
  abstract peerNodeIds(orgId: string): string[];
  abstract broadcastToOrg(orgId: string, payload: string): number;
  abstract sendToPeer(orgId: string, nodeId: string, payload: string): boolean;
  abstract routeCommand(orgId: string, nodeId: string, command: WorkerCommand): Promise<void>;
  abstract requestHttpProxy(
    orgId: string,
    nodeId: string,
    input: ProxyHttpRequest,
    timeoutMs: number,
  ): Promise<ProxyHttpResult>;
  abstract resolveProxyResult(requestId: string, result: ProxyHttpResult, sender: PeerRef): boolean;
}
