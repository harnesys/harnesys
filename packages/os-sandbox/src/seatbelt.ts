import { existsSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

export function seatbeltAvailable(): boolean {
  return process.platform === 'darwin' && existsSync(SANDBOX_EXEC);
}

export function sandboxExecPath(): string {
  return SANDBOX_EXEC;
}

export interface SeatbeltProfileInput {
  writePaths: readonly string[];
  network: 'deny' | 'allow';
  allowExec: boolean;
  bunPath?: string;
  packageRoot?: string;
}

export function seatbeltProfile(input: SeatbeltProfileInput): string {
  const sub = (value: string): string => `(subpath ${quote(value)})`;
  const literal = (value: string): string => `(literal ${quote(value)})`;
  const writeEntries = uniqueRealPaths(input.writePaths).map((path) => sub(path));
  writeEntries.push(sub('/dev'), literal('/dev/null'), literal('/dev/tty'));
  const execRule = input.allowExec
    ? '(allow process-exec)'
    : `(allow process-exec ${input.bunPath ? literal(input.bunPath) : ''} ${
        input.packageRoot ? sub(input.packageRoot) : ''
      })`.replaceAll('  ', ' ');
  const networkRule = input.network === 'allow' ? '(allow network*)' : '(deny network*)';
  return [
    '(version 1)',
    '(deny default)',
    '(allow file-read*)',
    execRule,
    '(allow process-fork)',
    '(allow process-info*)',
    '(allow signal)',
    '(allow sysctl-read)',
    '(allow mach-lookup)',
    '(allow iokit-open)',
    '(allow file-ioctl)',
    `(allow file-write* (require-any ${writeEntries.join(' ')}))`,
    networkRule,
  ].join('\n');
}

export function writeSeatbeltProfile(input: SeatbeltProfileInput): string {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-seatbelt-'));
  const path = join(dir, 'profile.sb');
  writeFileSync(path, seatbeltProfile(input));
  return path;
}

export function wrapSeatbeltArgv(command: readonly string[], profilePath: string): string[] {
  return [SANDBOX_EXEC, '-f', profilePath, ...command];
}

function uniqueRealPaths(paths: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of paths) {
    for (const candidate of [value, tryRealpath(value)]) {
      if (candidate === null || seen.has(candidate)) {
        continue;
      }
      seen.add(candidate);
      result.push(candidate);
    }
  }
  return result;
}

function tryRealpath(value: string): string | null {
  try {
    return realpathSync(value);
  } catch {
    return null;
  }
}

function quote(value: string): string {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}
