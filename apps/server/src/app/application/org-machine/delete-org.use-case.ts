import { Inject, Injectable, Logger } from '@harnesys/brix';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';

export interface DeleteOrgInput {
  orgId: string;
}

@Injectable()
export class DeleteOrgUseCase {
  private readonly logger: Logger;

  constructor(
    private readonly store: OrgMachineStore,
    private readonly layout: HostFsLayoutPort,
    private readonly hub: FleetHubPort,
    private readonly orgDb: OrgDbPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('org-delete');
  }

  async execute(input: DeleteOrgInput): Promise<void> {
    const existing = this.store.get(input.orgId);
    if (!existing) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (existing.role === 'relay') {
      for (const nodeId of this.hub.peerNodeIds(input.orgId)) {
        try {
          await this.hub.routeCommand(nodeId, { type: 'ORG_DELETED', orgId: input.orgId });
        } catch {
          // best-effort notify
        }
      }
    }
    await this.orgDb.remove(input.orgId);
    try {
      await this.orgDb.teardown(input.orgId, () => {
        this.store.remove(input.orgId);
        this.layout.removeOrgDir(input.orgId);
        this.layout.removeOrgDataDir(input.orgId);
      });
    } catch (error) {
      this.logger.error(
        { orgId: input.orgId, error },
        'org registry rows removed but local teardown failed',
      );
      throw error;
    }
  }
}
