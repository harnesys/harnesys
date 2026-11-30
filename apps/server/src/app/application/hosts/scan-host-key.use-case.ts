import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { HostKeyEntry } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { HostKeyTrustPort } from '../../domain/host/host-key-trust.port.ts';
import { assertSafeSshHost, assertSafeSshPort } from '../../domain/host/ssh-input.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';

export interface ScanHostKeyInput {
  principal: Principal;
  orgId: string;
  host: string;
  port?: number;
}

@Injectable()
export class ScanHostKeyUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly trust: HostKeyTrustPort,
  ) {}

  async execute(input: ScanHostKeyInput): Promise<HostKeyEntry[]> {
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
    const host = assertSafeSshHost(input.host);
    const port = assertSafeSshPort(input.port ?? 22);
    return this.trust.scan(host, port);
  }
}
