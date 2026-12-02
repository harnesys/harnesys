import { Injectable } from '@harnesys/brix';
import type { HostView } from '@harnesys/contracts';
import { HostNotFoundException } from '../../domain/host/host.error.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ListHostsUseCase } from './list-hosts.use-case.ts';

export interface GetHostInput {
  principal: Principal;
  orgId: string;
  hostId: string;
}

@Injectable()
export class GetHostUseCase {
  constructor(private readonly listHosts: ListHostsUseCase) {}

  async execute(input: GetHostInput): Promise<HostView> {
    const host = (
      await this.listHosts.execute({ principal: input.principal, orgId: input.orgId })
    ).find((view) => view.id === input.hostId);
    if (host === undefined) {
      throw new HostNotFoundException(input.hostId);
    }
    return host;
  }
}
