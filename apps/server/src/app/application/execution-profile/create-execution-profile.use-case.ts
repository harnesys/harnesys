import { Injectable } from '@harnesys/brix';
import {
  type CreateExecutionProfileBody,
  defaultSandboxPolicyForMode,
  type ExecutionProfile,
} from '@harnesys/contracts';
import { ExecutionProfileValidationException } from '../../domain/execution-profile/execution-profile.error.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';

export interface CreateExecutionProfileRequest {
  orgId: string;
  body: CreateExecutionProfileBody;
}

@Injectable()
export class CreateExecutionProfileUseCase {
  constructor(private readonly profiles: ExecutionProfilePort) {}

  async execute(request: CreateExecutionProfileRequest): Promise<ExecutionProfile> {
    const name = request.body.name.trim();
    if (!name) {
      throw new ExecutionProfileValidationException('profile name cannot be empty');
    }
    const mode = await this.profiles.getDefaultHostSandboxMode(request.orgId);
    return this.profiles.insert(request.orgId, {
      name,
      sandboxPolicy: defaultSandboxPolicyForMode(mode),
    });
  }
}
