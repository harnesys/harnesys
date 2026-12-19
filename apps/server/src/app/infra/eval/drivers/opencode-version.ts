import { homedir } from 'node:os';
import { runBoundedCliCommand } from '../bounded-cli-command.ts';
import type { ExternalCliEnvironment } from '../external-cli-driver.ts';

export const OPENCODE_MIN_VERSION = '2.6.1';
const OPENCODE_VERSION_TIMEOUT_MS = 5_000;
const OPENCODE_VERSION_MAX_BYTES = 4 * 1024;
const OPENCODE_VERSION_PATTERN = /(\d+)\.(\d+)\.(\d+)/;

export function parseOpencodeVersion(output: string): string | null {
  const match = OPENCODE_VERSION_PATTERN.exec(output);
  if (match === null) {
    return null;
  }
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
}

export function isOpencodeVersionSupported(
  version: string,
  minimum: string = OPENCODE_MIN_VERSION,
): boolean {
  const parsedVersion = parseOpencodeVersion(version);
  const parsedMinimum = parseOpencodeVersion(minimum);
  if (parsedVersion === null || parsedMinimum === null) {
    return false;
  }
  const current = parsedVersion.split('.').map(Number);
  const required = parsedMinimum.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    const currentPart = current[index] ?? 0;
    const requiredPart = required[index] ?? 0;
    if (currentPart !== requiredPart) {
      return currentPart > requiredPart;
    }
  }
  return true;
}

export async function detectOpencodeVersion(
  environment?: ExternalCliEnvironment,
): Promise<string | null> {
  try {
    const result = await runBoundedCliCommand({
      argv: [environment?.binaryPath ?? 'opencode', '--version'],
      cwd: homedir(),
      env: {
        PATH:
          environment?.pathEnv ??
          process.env.PATH ??
          '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
        HOME: homedir(),
        TERM: 'dumb',
      },
      timeoutMs: OPENCODE_VERSION_TIMEOUT_MS,
      maxStdoutBytes: OPENCODE_VERSION_MAX_BYTES,
      maxStderrBytes: OPENCODE_VERSION_MAX_BYTES,
    });
    if (result.timedOut || result.exit.code !== 0 || result.exit.signal !== null) {
      return null;
    }
    return parseOpencodeVersion(result.stdout) ?? parseOpencodeVersion(result.stderr);
  } catch {
    return null;
  }
}
