import { Injectable } from '@harnesys/brix';
import {
  CannotRemoveRelayException,
  FleetNodeMissingException,
  NotRelayOrgException,
} from '../../domain/fleet/fleet.error.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';

export interface ReconnectFleetNodeInput {
  orgId: string;
  nodeId: string;
}

@Injectable()
export class ReconnectFleetNodeUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly nodes: NodeRepository,
    private readonly hub: FleetHubPort,
    private readonly events: FleetEventsPort,
  ) {}

  async execute(input: ReconnectFleetNodeInput): Promise<void> {
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (entry.role !== 'relay') {
      throw new NotRelayOrgException(input.orgId);
    }
    const node = await this.nodes.findById(input.orgId, input.nodeId);
    if (!node) {
      throw new FleetNodeMissingException(input.nodeId);
    }
    if (node.role === 'relay') {
      throw new CannotRemoveRelayException();
    }
    await this.nodes.setStatus(input.orgId, input.nodeId, 'online');
    if (this.hub.hasPeer(input.orgId, input.nodeId)) {
      await this.hub.routeCommand(input.orgId, input.nodeId, { type: 'NODE_RESUME' });
    }
    this.events.emit(input.orgId);
  }
}
