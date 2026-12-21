import { statSync } from 'node:fs';
import path from 'node:path';

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}

export function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

export function composePath(base: string, cwd: string | undefined, remote: boolean): string {
  if (cwd === undefined || cwd.length === 0) {
    return base;
  }
  const absolute = remote ? cwd.startsWith('/') : path.isAbsolute(cwd);
  if (absolute) {
    return cwd;
  }
  if (remote) {
    return path.posix.join(base, cwd);
  }
  return path.join(base, cwd);
}

export function plainRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
