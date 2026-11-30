import { Injectable } from '@harnesys/brix';
import type { HostTestResult } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { TestHostConnectionUseCase } from './test-host-connection.use-case.ts';

export interface CheckHostInput {
  principal: Principal;
  orgId: string;
  hostId: string;
}

@Injectable()
export class CheckHostUseCase {
  constructor(private readonly testConnection: TestHostConnectionUseCase) {}

  execute(input: CheckHostInput): Promise<HostTestResult> {
    return this.testConnection.execute({
      principal: input.principal,
      orgId: input.orgId,
      connectionId: input.hostId,
    });
  }
}
