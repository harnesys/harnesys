import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  FleetNode,
  HostCapabilities,
  HostConnectionStatus,
  HostFleetState,
  HostTunnelState,
  HostView,
  HostViewNode,
  HostViewTunnel,
} from '@harnesys/contracts';
import { APP_VERSION } from '../../../const.ts';
import { FleetHubPort, type FleetPresenceNode } from '../../domain/fleet/fleet-hub.port.ts';
import {
  type HostConnectionRecord,
  HostConnectionRepositoryPort,
} from '../../domain/host/host-connection-repository.port.ts';
import { HostJobStorePort } from '../../domain/host/host-job-store.port.ts';
import { SshMasterPort } from '../../domain/host/ssh-master.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ListFleetNodesUseCase } from '../fleet/list-fleet-nodes.use-case.ts';

const ALL_CAPABILITIES: HostCapabilities = { terminal: true, files: true, agentRuns: true };

export interface ListHostsInput {
  principal: Principal;
  orgId: string;
}

interface HostsContext {
  orgId: string;
  fleetById: ReadonlyMap<string, FleetNode>;
  presence: ReadonlyMap<string, FleetPresenceNode>;
  sources: readonly SourceRecord[];
}

interface LocalViewInput {
  id: string;
  name: string;
  role: 'relay' | 'worker';
  presence: FleetPresenceNode | undefined;
  sources: readonly SourceRecord[];
  node: HostViewNode | null;
}

@Injectable()
export class ListHostsUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly machineConfig: MachineConfigPort,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly jobs: HostJobStorePort,
    private readonly master: SshMasterPort,
    private readonly hub: FleetHubPort,
    private readonly sources: SourceRegistryPort,
    private readonly listNodes: ListFleetNodesUseCase,
  ) {}

  async execute(input: ListHostsInput): Promise<HostView[]> {
    if (!authorize(input.principal, 'fleet.read', { orgId: input.orgId })) {
      throw new ForbiddenException('fleet.read capability is required');
    }
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    const machine = this.machineConfig.get();
    const presence = new Map(
      (await this.hub.listPresence(input.orgId)).map((node) => [node.id, node] as const),
    );
    const sources = await this.sources.list(input.orgId);
    if (entry.role !== 'relay') {
      return [
        localView({
          id: machine.id,
          name: machine.name,
          role: entry.role,
          presence: presence.get(machine.id),
          sources,
          node: null,
        }),
      ];
    }
    const fleet = (await this.listNodes.execute(input.orgId)).nodes;
    const fleetById = new Map(fleet.map((node) => [node.id, node] as const));
    const records = await this.withoutStaleNodes(input.orgId, fleetById);
    const context: HostsContext = { orgId: input.orgId, fleetById, presence, sources };
    const linked = new Set(
      records.map((record) => record.nodeId).filter((nodeId): nodeId is string => nodeId !== null),
    );
    const localNode = fleetById.get(machine.id);
    const local = localView({
      id: machine.id,
      name: machine.name,
      role: entry.role,
      presence: presence.get(machine.id),
      sources,
      node: localNode === undefined ? null : toNodeView(localNode, presence.get(localNode.id)),
    });
    const connectionViews = await Promise.all(
      records.map((record) => this.connectionView(context, record)),
    );
    const nodeViews = fleet
      .filter((node) => node.id !== machine.id && node.role === 'worker' && !linked.has(node.id))
      .map((node) => fleetNodeView(node, context));
    return [local, ...connectionViews, ...nodeViews];
  }

  private async withoutStaleNodes(
    orgId: string,
    fleetById: ReadonlyMap<string, FleetNode>,
  ): Promise<HostConnectionRecord[]> {
    return (await this.connections.list(orgId)).map((record) =>
      record.nodeId !== null && !fleetById.has(record.nodeId)
        ? { ...record, nodeId: null }
        : record,
    );
  }

  private async connectionView(
    context: HostsContext,
    record: HostConnectionRecord,
  ): Promise<HostView> {
    const node = record.nodeId === null ? undefined : context.fleetById.get(record.nodeId);
    const status = await this.master.status(context.orgId, record.id);
    const tunnel = tunnelOf(record, status);
    const job = await this.jobs.latestForHost(context.orgId, record.id);
    return {
      id: record.id,
      kind: 'ssh',
      name: record.name,
      description: record.description,
      connection: {
        id: record.id,
        summary: {
          host: record.transport.host,
          port: record.transport.port,
          username: record.transport.username,
          authMethod: record.transport.auth.method,
        },
        transport: record.transport,
        status,
        facts: record.facts,
        hostKeys: record.hostKeys,
      },
      ...(node === undefined ? {} : { node: toNodeView(node, context.presence.get(node.id)) }),
      fleet:
        node === undefined && job?.state === 'running' && job.kind === 'provision'
          ? 'provisioning'
          : fleetStateOf(node),
      ...(tunnel === null ? {} : { tunnel }),
      capabilities: { terminal: true, files: true, agentRuns: node !== undefined },
      sourceCount: countSshSources(context.sources, record.id),
      ...(record.fleet?.installedVersion === undefined
        ? {}
        : { installedVersion: record.fleet.installedVersion }),
      relayVersion: APP_VERSION,
      ...(job !== null && job.state !== 'succeeded' ? { jobId: job.id } : {}),
    };
  }
}

function localView(input: LocalViewInput): HostView {
  return {
    id: input.id,
    kind: 'local',
    name: input.name,
    description: '',
    node: input.node ?? localNodeView(input.id, input.role, input.presence),
    fleet: 'linked',
    capabilities: ALL_CAPABILITIES,
    sourceCount: countHostBoundSources(input.sources, input.id),
    installedVersion: APP_VERSION,
    relayVersion: APP_VERSION,
  };
}

function fleetNodeView(node: FleetNode, context: HostsContext): HostView {
  return {
    id: node.id,
    kind: 'fleet-node',
    name: node.name,
    description: '',
    node: toNodeView(node, context.presence.get(node.id)),
    fleet: 'linked',
    capabilities: { terminal: false, files: true, agentRuns: true },
    sourceCount: countHostBoundSources(context.sources, node.id),
    relayVersion: APP_VERSION,
  };
}

function localNodeView(
  id: string,
  role: 'relay' | 'worker',
  presence: FleetPresenceNode | undefined,
): HostViewNode {
  return {
    id,
    role,
    status: presence?.status ?? 'online',
    sync: role === 'relay' ? 'ready' : null,
    activeRuns: 0,
    diskFreeBytes: presence?.diskFreeBytes ?? null,
    dockerAvailable: presence?.dockerAvailable ?? null,
    lastSeenAt: presence?.lastSeenAt ?? null,
  };
}

function toNodeView(node: FleetNode, presence: FleetPresenceNode | undefined): HostViewNode {
  return {
    id: node.id,
    role: node.role,
    status: node.status,
    sync: node.configSync ?? null,
    activeRuns: node.activeClaims,
    diskFreeBytes: node.diskFreeBytes ?? null,
    dockerAvailable: presence?.dockerAvailable ?? null,
    lastSeenAt: node.lastSeenAt,
  };
}

function fleetStateOf(node: FleetNode | undefined): HostFleetState {
  if (node === undefined) {
    return 'none';
  }
  if (node.configSync === 'incompatible') {
    return 'incompatible';
  }
  return 'linked';
}

function tunnelOf(
  record: HostConnectionRecord,
  status: HostConnectionStatus,
): HostViewTunnel | null {
  const fleet = record.fleet;
  if (fleet?.connectivity !== 'tunnel' || fleet.tunnelPort === undefined) {
    return null;
  }
  return { state: tunnelStateOf(status), remotePort: fleet.tunnelPort };
}

function tunnelStateOf(status: HostConnectionStatus): HostTunnelState {
  if (status.state === 'connected') {
    return 'up';
  }
  if (status.state === 'connecting') {
    return 'connecting';
  }
  if (status.state === 'error') {
    return 'error';
  }
  return 'off';
}

function countHostBoundSources(sources: readonly SourceRecord[], hostId: string): number {
  return sources.filter(
    (source) => source.distribution.kind === 'host-bound' && source.distribution.hostId === hostId,
  ).length;
}

function countSshSources(sources: readonly SourceRecord[], connectionId: string): number {
  return sources.filter(
    (source) =>
      source.distribution.kind === 'ssh' && source.distribution.connectionId === connectionId,
  ).length;
}
