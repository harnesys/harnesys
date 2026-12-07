import { delimiter, join } from 'node:path';
import { ToolchainRuntimeInstallException } from '../../domain/toolchain/toolchain.error.ts';
import { isExecutable } from './effective-path.ts';
import type { RuntimeContext } from './runtime-types.ts';

const COMMAND_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_ERROR_DETAIL = 2000;

export function findRuntimeTool(
  context: RuntimeContext,
  names: readonly string[],
): string | undefined {
  const searchDirs = [
    ...new Set([
      ...context.pathEnv.split(delimiter).filter((dir) => dir.length > 0),
      join(context.home, '.local/bin'),
      join(context.home, '.pyenv/bin'),
      join(context.home, '.cargo/bin'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
    ]),
  ];
  for (const name of names) {
    for (const dir of searchDirs) {
      const candidate = join(dir, name);
      if (isExecutable(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

export async function runRuntimeCommand(
  command: string,
  args: readonly string[],
  context: RuntimeContext,
  timeoutMs = COMMAND_TIMEOUT_MS,
): Promise<string> {
  const proc = Bun.spawn([command, ...args], {
    env: {
      ...process.env,
      HOME: context.home,
      PATH: [context.pathEnv, process.env.PATH ?? '']
        .filter((value) => value.length > 0)
        .join(delimiter),
    },
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: 'ignore',
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, timeoutMs);
  try {
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (timedOut) {
      throw new ToolchainRuntimeInstallException(
        `${command} timed out after ${Math.round(timeoutMs / 1000)}s`,
      );
    }
    if (code !== 0) {
      const detail = (stderr.trim() || stdout.trim()).slice(-MAX_ERROR_DETAIL);
      throw new ToolchainRuntimeInstallException(
        `${command} ${args.join(' ')} failed (exit ${code})${detail.length > 0 ? `: ${detail}` : ''}`,
      );
    }
    return stdout.trim();
  } finally {
    clearTimeout(timer);
  }
}
