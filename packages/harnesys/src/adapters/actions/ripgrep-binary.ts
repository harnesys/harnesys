import { existsSync, statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const RIPGREP_BIN_ENV = 'HARNESYS_RIPGREP_BIN';
const BUNDLED_ASSETS_ENV = 'HARNESYS_BUNDLED_ASSETS';

function envValue(env: Record<string, string> | undefined, key: string): string | undefined {
  const value = env !== undefined ? env[key] : process.env[key];
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

function isFileSync(target: string): boolean {
  try {
    return existsSync(target) && statSync(target).isFile();
  } catch {
    return false;
  }
}

async function isFile(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile();
  } catch {
    return false;
  }
}

export function ripgrepPlatformKey(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string | null {
  const os = platform === 'win32' ? 'windows' : platform;
  if (os !== 'darwin' && os !== 'linux' && os !== 'windows') {
    return null;
  }
  if (arch !== 'x64' && arch !== 'arm64') {
    return null;
  }
  return `${os}-${arch}`;
}

function explicitCandidates(explicit: string): string[] {
  const resolved = resolve(explicit);
  if (process.platform === 'win32' && !resolved.toLowerCase().endsWith('.exe')) {
    return [resolved, `${resolved}.exe`];
  }
  return [resolved];
}

function candidatePaths(env?: Record<string, string>): string[] {
  const explicit = envValue(env, RIPGREP_BIN_ENV);
  const candidates = explicit === undefined ? [] : explicitCandidates(explicit);
  const platformKey = ripgrepPlatformKey();
  if (platformKey === null) {
    return candidates;
  }
  const windows = process.platform === 'win32';
  const binary = windows ? 'rg.exe' : 'rg';
  const sidecar = windows ? 'harnesys-rg.exe' : 'harnesys-rg';
  const execDir = dirname(process.execPath);
  candidates.push(join(execDir, sidecar));
  const roots: string[] = [];
  const assets = envValue(env, BUNDLED_ASSETS_ENV);
  if (assets !== undefined) {
    roots.push(resolve(assets));
  }
  roots.push(join(execDir, 'assets'));
  for (const root of roots) {
    candidates.push(join(root, 'bin', platformKey, binary));
  }
  candidates.push(join(execDir, binary));
  return candidates;
}

function firstFileSync(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (isFileSync(candidate)) {
      return resolve(candidate);
    }
  }
  return null;
}

async function firstFile(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (await isFile(candidate)) {
      return resolve(candidate);
    }
  }
  return null;
}

export function resolveBundledRipgrep(env?: Record<string, string>): string | null {
  return firstFileSync(candidatePaths(env));
}

export async function resolveRipgrep(env?: Record<string, string>): Promise<string | null> {
  const bundled = await firstFile(candidatePaths(env));
  if (bundled !== null) {
    return bundled;
  }
  return Bun.which('rg', env?.PATH === undefined ? undefined : { PATH: env.PATH });
}
