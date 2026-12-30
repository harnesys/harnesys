import { Injectable } from '@harnesys/brix';
import type { ExecutionProfile, UpdateExecutionProfileBody } from '@harnesys/contracts';
import { ExecutionProfileValidationException } from '../../domain/execution-profile/execution-profile.error.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { UpdateExecutionProfileInput } from '../../domain/execution-profile/execution-profile.ts';

export interface UpdateExecutionProfileRequest {
  orgId: string;
  profileId: string;
  body: UpdateExecutionProfileBody;
}

function normalizeDockerImage(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

@Injectable()
export class UpdateExecutionProfileUseCase {
  constructor(private readonly profiles: ExecutionProfilePort) {}

  async execute(request: UpdateExecutionProfileRequest): Promise<ExecutionProfile> {
    const name = request.body.name?.trim();
    if (name === '') {
      throw new ExecutionProfileValidationException('profile name cannot be empty');
    }
    const input: UpdateExecutionProfileInput = {};
    if (name !== undefined) {
      input.name = name;
    }
    if (request.body.isolation !== undefined) {
      input.isolation = request.body.isolation;
    }
    if (request.body.isolation === 'host') {
      input.dockerImage = null;
    } else if (request.body.dockerImage !== undefined) {
      input.dockerImage = normalizeDockerImage(request.body.dockerImage);
    }
    if (request.body.sandboxPolicy !== undefined) {
      input.sandboxPolicy = request.body.sandboxPolicy;
    }
    return this.profiles.update(request.orgId, request.profileId, input);
  }
}
