import { ForbiddenException, Injectable } from '@harnesys/brix';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import {
  HostHasSourcesException,
  HostNotFoundException,
  HostUninstallRequiredException,
} from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { HostJobStorePort } from '../../domain/host/host-job-store.port.ts';
import { SshMasterPort } from '../../domain/host/ssh-master.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';

export interface DeleteHostInput {
  principal: Principal;
  orgId: string;
  hostId: string;
  mode?: 'connection' | 'full';
}

@Injectable()
export class DeleteHostUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly jobs: HostJobStorePort,
    private readonly master: SshMasterPort,
    private readonly sources: SourceRegistryPort,
    private readonly events: HostEventsPort,
    private readonly audit: OrgAudit,
  ) {}

  async execute(input: DeleteHostInput): Promise<void> {
    if (!authorize(input.principal, 'fleet.manage', { orgId: input.orgId })) {
      throw new ForbiddenException('fleet.manage capability is required');
    }
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (entry.role !== 'relay') {
      throw new NotRelayOrgException(input.orgId);
    }
    const connection = await this.connections.findById(input.orgId, input.hostId);
    if (connection === null) {
      throw new HostNotFoundException(input.hostId);
    }
    const sshSources = (await this.sources.list(input.orgId)).filter(
      (source) =>
        source.distribution.kind === 'ssh' && source.distribution.connectionId === connection.id,
    );
    if (sshSources.length > 0) {
      throw new HostHasSourcesException(connection.id, sshSources.length);
    }
    if (input.mode === 'full' && connection.nodeId !== null) {
      throw new HostUninstallRequiredException(connection.id);
    }
    await this.master.close(input.orgId, input.hostId);
    await this.connections.remove(input.orgId, input.hostId);
    await this.jobs.removeForHost(input.orgId, input.hostId);
    this.events.emitHostsChanged(input.orgId);
    await this.audit.append(
      input.orgId,
      orgAuditRow(new Date().toISOString(), {
        actorKind: input.principal.kind,
        actorId: input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
        viaNodeId: null,
        action: 'host.deleted',
        resource: input.hostId,
        result: 'ok',
      }),
    );
  }
}
