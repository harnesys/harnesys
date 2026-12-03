import {
  FleetHubPort,
  type FleetPresenceNode,
  type PresencePingInput,
  type ProxyHttpRequest,
  type ProxyHttpResult,
} from '../../domain/fleet/fleet-hub.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';

export class StubFleetHub extends FleetHubPort {
  readonly routed: Array<{ nodeId: string; command: WorkerCommand }> = [];

  async listPresence(): Promise<FleetPresenceNode[]> {
    return [];
  }

  async notePing(_input: PresencePingInput) {
    return null;
  }

  async sweepOffline(): Promise<void> {}

  start(): void {}

  stop(): void {}

  attachPeer(): void {}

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

  async routeCommand(nodeId: string, command: WorkerCommand): Promise<void> {
    this.routed.push({ nodeId, command });
  }

  requestHttpProxy(_nodeId: string, _input: ProxyHttpRequest): Promise<ProxyHttpResult> {
    return Promise.reject(new Error('not used'));
  }

  resolveProxyResult(): void {}
}
