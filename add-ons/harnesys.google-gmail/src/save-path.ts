import { isAbsolute } from 'node:path';
import { AddonError } from '@harnesys/sdk';

/**
 * Destination the host already resolved. A relative path is expanded against the
 * run working directory before the tool runs. Anything still relative is rejected
 * so files.write cannot anchor it on the org workspace.
 */
export function absoluteSavePathOf(path: string): string {
  const trimmed = path.trim();
  if (trimmed === '' || trimmed.includes('\0') || trimmed.toLowerCase().startsWith('file:')) {
    throw new AddonError('invalid_params', {
      detail: `path must be an absolute filesystem path, received ${JSON.stringify(path)}`,
    });
  }
  if (!isAbsolute(trimmed)) {
    throw new AddonError('invalid_params', {
      detail: `path must already be absolute. A relative path is resolved against the project working directory by the host before this tool runs. Received ${JSON.stringify(path)}.`,
    });
  }
  return trimmed;
}
