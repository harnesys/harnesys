import { DEFAULT_PATH_BLOCKLIST } from '../../constants.ts';
import { firstBlockingPattern } from './path-blocklist.ts';
import { resolveWorkdirPath, resolveWorkdirPathAsync } from './path-resolve.ts';

export function resolveWorkspaceFilePath(root: string, target: string): string {
  const resolved = resolveWorkdirPath(root, target, root);
  const blocking = firstBlockingPattern(resolved, DEFAULT_PATH_BLOCKLIST);
  if (blocking !== undefined) {
    throw new Error(`Path is blocked (${blocking}): ${target}`);
  }
  return resolved;
}

export async function resolveWorkspaceFilePathAsync(root: string, target: string): Promise<string> {
  const resolved = await resolveWorkdirPathAsync(root, target, root);
  const blocking = firstBlockingPattern(resolved, DEFAULT_PATH_BLOCKLIST);
  if (blocking !== undefined) {
    throw new Error(`Path is blocked (${blocking}): ${target}`);
  }
  return resolved;
}
