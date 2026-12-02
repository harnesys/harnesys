import { randomUUID } from 'node:crypto';
import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { CreateHostBody, HostView } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { HostNameTakenException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { assertSafeSshDestination } from '../../domain/host/ssh-input.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';
import { GetHostUseCase } from './get-host.use-case.ts';
import { assertHostCredentials } from './host-credentials.ts';

export interface CreateHostInput {
  principal: Principal;
  orgId: string;
  body: CreateHostBody;
}

@Injectable()
export class CreateHostUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly secrets: SecretStorePort,
    private readonly events: HostEventsPort,
    private readonly audit: OrgAudit,
    private readonly getHost: GetHostUseCase,
  ) {}

  async execute(input: CreateHostInput): Promise<HostView> {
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
    const name = input.body.name.trim();
    if ((await this.connections.findByName(input.orgId, name)) !== null) {
      throw new HostNameTakenException(name);
    }
    const transport = input.body.transport;
    assertSafeSshDestination(transport);
    await assertHostCredentials({
      orgId: input.orgId,
      auth: transport.auth,
      secrets: this.secrets,
    });
    const now = new Date().toISOString();
    const created = await this.connections.insert(input.orgId, {
      id: randomUUID(),
      name,
      description: input.body.description ?? '',
      transport,
      hostKeys: input.body.hostKeys,
      nodeId: null,
      createdAt: now,
      updatedAt: now,
    });
    this.events.emitHostsChanged(input.orgId);
    await this.audit.append(
      input.orgId,
      orgAuditRow(now, {
        actorKind: input.principal.kind,
        actorId: input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
        viaNodeId: null,
        action: 'host.created',
        resource: created.id,
        result: 'ok',
      }),
    );
    return await this.getHost.execute({
      principal: input.principal,
      orgId: input.orgId,
      hostId: created.id,
    });
  }
}
