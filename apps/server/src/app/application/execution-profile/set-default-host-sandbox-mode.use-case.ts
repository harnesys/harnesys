import { Injectable } from '@harnesys/brix';
import type { SetDefaultHostSandboxModeBody } from '@harnesys/contracts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';

export interface SetDefaultHostSandboxModeRequest {
  orgId: string;
  body: SetDefaultHostSandboxModeBody;
}

@Injectable()
export class SetDefaultHostSandboxModeUseCase {
  constructor(private readonly profiles: ExecutionProfilePort) {}

  async execute(request: SetDefaultHostSandboxModeRequest): Promise<void> {
    await this.profiles.setDefaultHostSandboxMode(request.orgId, request.body.mode);
  }
}
