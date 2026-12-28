import { spawnSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { HarnessProbeResult } from '../driver.ts';

export function baseEnv(input: Record<string, string>): Record<string, string> {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '',
    USER: process.env.USER ?? '',
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    TERM: 'dumb',
    ...input,
  };
}

export function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) {
      return false;
    }
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveExecutable(binary: string, env: Record<string, string>): string | null {
  if (binary.includes('/')) {
    return isExecutableFile(binary) ? binary : null;
  }
  const pathValue = env.PATH ?? process.env.PATH ?? '';
  for (const dir of pathValue.split(delimiter)) {
    if (dir.length === 0) {
      continue;
    }
    const candidate = join(dir, binary);
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function parseVersion(text: string): string | undefined {
  const match = text.match(/\b(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\b/);
  return match?.[1];
}

export function runSyncCommand(
  argv: string[],
  env: Record<string, string>,
  timeoutMs = 5000,
): { exitCode: number | null; stdout: string; stderr: string } {
  try {
    const result = spawnSync(argv[0] ?? '', argv.slice(1), {
      env,
      encoding: 'utf8',
      timeout: timeoutMs,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return {
      exitCode: result.status,
      stdout: typeof result.stdout === 'string' ? result.stdout : '',
      stderr: typeof result.stderr === 'string' ? result.stderr : '',
    };
  } catch (error) {
    return {
      exitCode: null,
      stdout: '',
      stderr: error instanceof Error ? error.message : String(error),
    };
  }
}

export function probeVersionBinary(
  environment: { pathEnv: string; binaryPath: string | null },
  binaryName: string,
  env: Record<string, string> = {},
): { result: HarnessProbeResult; binary: string | null } {
  const envWithPath = baseEnv({ ...env, PATH: environment.pathEnv || (env.PATH ?? '') });
  const requested = environment.binaryPath?.trim() || binaryName;
  const binary = resolveExecutable(requested, envWithPath);
  if (binary === null) {
    return { result: { available: false, unavailableReason: 'binary_missing' }, binary: null };
  }
  const versionRun = runSyncCommand([binary, '--version'], envWithPath);
  if (versionRun.exitCode !== 0) {
    return { result: { available: false, unavailableReason: 'failed' }, binary };
  }
  const installedVersion = parseVersion(`${versionRun.stdout}\n${versionRun.stderr}`);
  return {
    result: {
      available: true,
      ...(installedVersion === undefined ? {} : { installedVersion }),
    },
    binary,
  };
}

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  if (timeoutMs <= 0) {
    return promise;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  });
}

export function randomRequestId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
