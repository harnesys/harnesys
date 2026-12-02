import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { HostKeyEntry } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { HostConnectionException, HostNotFoundException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { HostKeyTrustPort } from '../../domain/host/host-key-trust.port.ts';
import { SshMasterPort } from '../../domain/host/ssh-master.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';

export interface TrustHostKeyInput {
  principal: Principal;
  orgId: string;
  connectionId: string;
  fingerprints: string[];
  confirmChanged?: boolean;
}

@Injectable()
export class TrustHostKeyUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly trust: HostKeyTrustPort,
    private readonly master: SshMasterPort,
    private readonly events: HostEventsPort,
    private readonly audit: OrgAudit,
  ) {}

  async execute(input: TrustHostKeyInput): Promise<HostKeyEntry[]> {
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
    const connection = await this.connections.findById(input.orgId, input.connectionId);
    if (connection === null) {
      throw new HostNotFoundException(input.connectionId);
    }
    if (input.fingerprints.length === 0) {
      throw new HostConnectionException(
        'HOST_KEY_UNTRUSTED',
        'Select at least one host key fingerprint to trust.',
      );
    }
    const transport = connection.transport;
    const scanned = await this.trust.scan(transport.host, transport.port);
    const requested = new Set(input.fingerprints);
    const selected = scanned.filter((key) => requested.has(key.fingerprint));
    if (selected.length === 0) {
      throw new HostConnectionException(
        'HOST_KEY_UNTRUSTED',
        `The selected fingerprints are not offered by ${transport.host}:${transport.port}. Scan the host key again.`,
      );
    }
    const changed =
      connection.hostKeys.length > 0 &&
      fingerprintSet(connection.hostKeys) !== fingerprintSet(selected);
    if (changed && input.confirmChanged !== true) {
      throw new HostConnectionException(
        'HOST_KEY_CHANGED',
        `The host key for ${transport.host} has changed. Verify the new SHA256 fingerprint and confirm the change.`,
      );
    }
    await this.connections.setHostKeys(input.orgId, input.connectionId, selected);
    await this.master.close(input.orgId, input.connectionId);
    this.events.emitHostsChanged(input.orgId);
    await this.audit.append(
      input.orgId,
      orgAuditRow(new Date().toISOString(), {
        actorKind: input.principal.kind,
        actorId: input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
        viaNodeId: null,
        action: changed ? 'host.key-changed' : 'host.key-trusted',
        resource: input.connectionId,
        result: 'ok',
      }),
    );
    return selected;
  }
}

function fingerprintSet(keys: readonly HostKeyEntry[]): string {
  return keys
    .map((key) => key.fingerprint)
    .sort()
    .join('\n');
}
