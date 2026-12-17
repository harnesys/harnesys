import type { ExternalCliExit } from './external-cli-driver.ts';
import {
  cancelDetachedProcess,
  collectStderrBounded,
  spawnDetached,
  waitForDetachedExit,
} from './isolated-cli-home.ts';

export const EVAL_CLI_MODELS_MAX_BYTES = 8 * 1024 * 1024;
export const EVAL_CLI_MODELS_TIMEOUT_MS = 15_000;

export interface BoundedCliCommandOptions {
  argv: readonly string[];
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number;
  maxStdoutBytes: number;
  maxStderrBytes: number;
}

export interface BoundedCliCommandResult {
  exit: ExternalCliExit;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export async function runBoundedCliCommand(
  opts: BoundedCliCommandOptions,
): Promise<BoundedCliCommandResult> {
  const proc = spawnDetached(opts.argv, { cwd: opts.cwd, env: opts.env, stdin: 'ignore' });
  const exitPromise = waitForDetachedExit(proc);
  const stdoutPromise = collectStderrBounded(proc.stdout, opts.maxStdoutBytes);
  const stderrPromise = collectStderrBounded(proc.stderr, opts.maxStderrBytes);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void cancelDetachedProcess(proc, exitPromise, 1_000);
  }, opts.timeoutMs);
  try {
    const exit = await exitPromise;
    const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
    return { exit, stdout, stderr, timedOut };
  } finally {
    clearTimeout(timer);
  }
}
