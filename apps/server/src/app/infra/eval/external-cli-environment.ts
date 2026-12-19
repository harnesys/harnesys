import { isAbsolute, join } from 'node:path';
import type { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { isExecutable } from '../toolchain/effective-path.ts';
import type { ExternalCliEnvironment } from './external-cli-driver.ts';

export function resolveExternalCliEnvironment(
  toolchain: Pick<ToolchainPort, 'resolve' | 'overrides'>,
  orgId: string,
  command: string,
): ExternalCliEnvironment {
  const resolution = toolchain.resolve(orgId);
  const pathEnv = resolution.pathEnv.length > 0 ? resolution.pathEnv : (process.env.PATH ?? '');
  const override = toolchain.overrides(orgId)[command]?.trim();
  if (override !== undefined && override.length > 0 && isAbsolute(override)) {
    return { pathEnv, binaryPath: isExecutable(override) ? override : null };
  }
  for (const dir of resolution.dirs) {
    if (dir.length === 0) {
      continue;
    }
    const candidate = join(dir, command);
    if (isExecutable(candidate)) {
      return { pathEnv, binaryPath: candidate };
    }
  }
  return { pathEnv, binaryPath: null };
}
