import { join } from 'node:path';
import type { ResolvedLspSpec } from './server-resolution.ts';

export function diagnosticsDisabled(spec: ResolvedLspSpec): boolean {
  return 'diagnostics' in spec && spec.diagnostics === false;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function pathExtension(path: string): string {
  const base = join('', path).split('/').pop() ?? path;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot) : '';
}
