import { ExecutionProfileSystemException } from './execution-profile.error.ts';
import type {
  ExecutionProfileIsolation,
  ExecutionProfileRecord,
  SandboxPolicy,
  UpdateExecutionProfileInput,
} from './execution-profile.ts';

export function assertProfileUpdatable(
  existing: ExecutionProfileRecord,
  input: UpdateExecutionProfileInput,
): void {
  if (!existing.system) {
    return;
  }
  if (input.isolation === 'container') {
    throw new ExecutionProfileSystemException('system profile cannot use container isolation');
  }
  if (input.name !== undefined) {
    throw new ExecutionProfileSystemException('cannot rename system profile');
  }
}

export function resolveProfileUpdate(
  existing: ExecutionProfileRecord,
  input: UpdateExecutionProfileInput,
): {
  name: string;
  isolation: ExecutionProfileIsolation;
  dockerImage: string | null;
  sandboxPolicy: SandboxPolicy;
} {
  const name = input.name !== undefined ? input.name.trim() : existing.name;
  const isolation = input.isolation ?? existing.isolation;
  let dockerImage: string | null = null;
  if (isolation === 'container') {
    dockerImage = input.dockerImage !== undefined ? input.dockerImage : existing.dockerImage;
  }
  return {
    name,
    isolation,
    dockerImage,
    sandboxPolicy: input.sandboxPolicy ?? existing.sandboxPolicy,
  };
}

export function normalizeProfileName(name: string): string {
  return name.trim().toLowerCase();
}
