import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { HostKeyEntry, HostTransport, HostView, UpdateHostBody } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import {
  HostConnectionException,
  HostNameTakenException,
  HostNotFoundException,
} from '../../domain/host/host.error.ts';
import {
  type HostConnectionRecord,
  HostConnectionRepositoryPort,
} from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { assertSafeSshDestination } from '../../domain/host/ssh-input.ts';
import { SshMasterPort } from '../../domain/host/ssh-master.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';
import { GetHostUseCase } from './get-host.use-case.ts';
import { assertHostCredentials } from './host-credentials.ts';

export interface UpdateHostInput {
  principal: Principal;
  orgId: string;
  hostId: string;
  body: UpdateHostBody;
}

@Injectable()
export class UpdateHostUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly master: SshMasterPort,
    private readonly secrets: SecretStorePort,
    private readonly events: HostEventsPort,
    private readonly audit: OrgAudit,
    private readonly getHost: GetHostUseCase,
  ) {}

  async execute(input: UpdateHostInput): Promise<HostView> {
    const connection = await this.requireConnection(input);
    const name = input.body.name?.trim();
    await this.assertNameAvailable(input.orgId, connection, name);
    this.assertHostKeyChangeConfirmed(connection, input.body);
    const nextTransport = input.body.transport;
    if (nextTransport !== undefined) {
      assertSafeSshDestination(nextTransport);
      await assertHostCredentials({
        orgId: input.orgId,
        auth: nextTransport.auth,
        secrets: this.secrets,
      });
    }
    const transportChanged =
      nextTransport !== undefined && !sameTransport(connection.transport, nextTransport);
    const keysProvided = input.body.hostKeys !== undefined;
    if (transportChanged && nextTransport !== undefined) {
      await this.master.close(input.orgId, input.hostId);
      const endpointChanged =
        nextTransport.host !== connection.transport.host ||
        nextTransport.port !== connection.transport.port;
      if (endpointChanged && !keysProvided) {
        throw new HostConnectionException(
          'HOST_KEY_UNTRUSTED',
          'The host changed. Scan and trust its key again.',
        );
      }
    } else if (keysProvided) {
      await this.master.close(input.orgId, input.hostId);
    }
    if (input.body.hostKeys !== undefined) {
      await this.connections.setHostKeys(input.orgId, input.hostId, input.body.hostKeys);
    }
    const now = new Date().toISOString();
    await this.connections.update(input.orgId, input.hostId, {
      updatedAt: now,
      ...(name === undefined ? {} : { name }),
      ...(input.body.description === undefined ? {} : { description: input.body.description }),
      ...(nextTransport === undefined ? {} : { transport: nextTransport }),
    });
    if (transportChanged) {
      await this.connections.setStatus(input.orgId, input.hostId, { state: 'idle' });
      await this.connections.setFacts(input.orgId, input.hostId, null);
    }
    this.events.emitHostsChanged(input.orgId);
    await this.audit.append(
      input.orgId,
      orgAuditRow(now, {
        actorKind: input.principal.kind,
        actorId: input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
        viaNodeId: null,
        action: 'host.updated',
        resource: input.hostId,
        result: 'ok',
      }),
    );
    return await this.getHost.execute({
      principal: input.principal,
      orgId: input.orgId,
      hostId: input.hostId,
    });
  }

  private async requireConnection(input: UpdateHostInput): Promise<HostConnectionRecord> {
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
    return connection;
  }

  private async assertNameAvailable(
    orgId: string,
    connection: HostConnectionRecord,
    name: string | undefined,
  ): Promise<void> {
    if (name === undefined || name === connection.name) {
      return;
    }
    const clash = await this.connections.findByName(orgId, name);
    if (clash !== null && clash.id !== connection.id) {
      throw new HostNameTakenException(name);
    }
  }

  private assertHostKeyChangeConfirmed(
    connection: HostConnectionRecord,
    body: UpdateHostBody,
  ): void {
    if (body.hostKeys === undefined || connection.hostKeys.length === 0) {
      return;
    }
    if (body.confirmChanged === true) {
      return;
    }
    if (fingerprintSet(connection.hostKeys) !== fingerprintSet(body.hostKeys)) {
      throw new HostConnectionException(
        'HOST_KEY_CHANGED',
        'The host key changed. Verify the new SHA256 fingerprint and confirm the change.',
      );
    }
  }
}

function fingerprintSet(keys: readonly HostKeyEntry[]): string {
  return keys
    .map((key) => key.fingerprint)
    .sort()
    .join('\n');
}

function sameTransport(left: HostTransport, right: HostTransport): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
