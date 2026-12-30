import path from 'node:path';
import type { SandboxPolicy } from '@harnesys/contracts';
import { spawnHostAgentPipes } from '../os-sandbox-spawn.ts';
import { shouldDetachProcessGroup } from '../process-jobs/process-job-backend.ts';

export type HookKillSource = 'timeout' | 'abort' | 'close';

export interface HookProcessEntry {
  pid: number;
  kill(source: HookKillSource): void;
  done: Promise<unknown>;
}

export interface HookProcessRegistry {
  add(entry: HookProcessEntry): void;
  remove(entry: HookProcessEntry): void;
}

export type ShellProcessShell = 'bash' | 'zsh' | 'sh' | 'powershell';

export interface ShellProcessInput {
  command: string;
  argv?: string[];
  shell?: ShellProcessShell;
  cwd: string;
  env: Record<string, string>;
  stdin?: string;
  timeoutS: number;
  signal?: AbortSignal;
  registry?: HookProcessRegistry;
  onOutput?: (stream: 'stdout' | 'stderr', chunk: string) => void;
  /** Keeps only the most recent characters in the returned text; the stream itself is untouched. */
  captureLimitChars?: number;
  osSandbox?: SandboxPolicy;
  writePaths?: readonly string[];
}

export interface ShellProcessResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  spawnError?: string;
  durationMs: number;
}

const BASH_FAMILY = new Set(['bash', 'zsh', 'sh']);

export async function runShellProcess(input: ShellProcessInput): Promise<ShellProcessResult> {
  const startedAt = Date.now();
  if (input.signal?.aborted === true) {
    return {
      exitCode: null,
      stdout: '',
      stderr: '',
      timedOut: false,
      aborted: true,
      durationMs: 0,
    };
  }
  let proc: Bun.Subprocess<'pipe', 'pipe', 'pipe'>;
  try {
    proc = spawn(input);
  } catch (error) {
    return {
      exitCode: null,
      stdout: '',
      stderr: '',
      timedOut: false,
      aborted: false,
      spawnError: errorMessage(error),
      durationMs: Date.now() - startedAt,
    };
  }
  let killSource: HookKillSource | undefined;
  const kill = (source: HookKillSource): void => {
    killSource = source;
    killProcessGroup(proc.pid);
  };
  const entry: HookProcessEntry = { pid: proc.pid, kill, done: proc.exited };
  input.registry?.add(entry);
  const onAbort = (): void => kill('abort');
  input.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => kill('timeout'), input.timeoutS * 1000);
  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      collectStream(
        proc.stdout,
        (chunk) => input.onOutput?.('stdout', chunk),
        input.captureLimitChars,
      ),
      collectStream(
        proc.stderr,
        (chunk) => input.onOutput?.('stderr', chunk),
        input.captureLimitChars,
      ),
      writeStdinAndAwaitExit(proc, input.stdin),
    ]);
    return {
      exitCode,
      stdout,
      stderr,
      timedOut: killSource === 'timeout',
      aborted: killSource === 'abort' || killSource === 'close',
      durationMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener('abort', onAbort);
    input.registry?.remove(entry);
    await proc.exited;
  }
}

function spawn(input: ShellProcessInput): Bun.Subprocess<'pipe', 'pipe', 'pipe'> {
  const command =
    input.argv !== undefined ? input.argv : shellArgv(input.shell ?? 'bash', input.command);
  try {
    return spawnPipes(input, command);
  } catch (error) {
    if (input.argv === undefined || !isExecFormatError(error)) {
      throw error;
    }
    return spawnPipes(input, [resolveBashBin(), ...input.argv]);
  }
}

function spawnPipes(
  input: ShellProcessInput,
  command: readonly string[],
): Bun.Subprocess<'pipe', 'pipe', 'pipe'> {
  return spawnHostAgentPipes({
    command,
    cwd: input.cwd,
    env: input.env,
    policy: input.osSandbox,
    writePaths: input.writePaths,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
    detached: shouldDetachProcessGroup(),
  }) as Bun.Subprocess<'pipe', 'pipe', 'pipe'>;
}

function shellArgv(shell: ShellProcessShell, command: string): string[] {
  if (shell === 'powershell') {
    return ['pwsh', '-NoProfile', '-Command', command];
  }
  if (shell === 'bash') {
    return [bashBin(), '-c', command];
  }
  return [shell, '-c', command];
}

export function bashBin(): string {
  return Bun.which('bash') ?? '/bin/bash';
}

export function resolveBashBin(): string {
  const shell = process.env.SHELL;
  if (shell !== undefined && shell.length > 0) {
    const base = path.basename(shell);
    if (BASH_FAMILY.has(base)) {
      return shell;
    }
  }
  return 'bash';
}

function isExecFormatError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOEXEC' || code === 'EACCES' || error.message.startsWith('ENOEXEC');
}

async function writeStdinAndAwaitExit(
  proc: Bun.Subprocess<'pipe', 'pipe', 'pipe'>,
  stdin: string | undefined,
): Promise<number | null> {
  try {
    if (stdin !== undefined && stdin.length > 0) {
      proc.stdin.write(stdin);
    }
    await proc.stdin.end();
  } catch {}
  return await proc.exited;
}

async function collectStream(
  stream: ReadableStream<Uint8Array>,
  onChunk: ((chunk: string) => void) | undefined,
  captureLimitChars: number | undefined,
): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let captured = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    const chunk = decoder.decode(value, { stream: true });
    if (chunk.length === 0) {
      continue;
    }
    chunks.push(chunk);
    captured += chunk.length;
    onChunk?.(chunk);
    while (captureLimitChars !== undefined && captured > captureLimitChars && chunks.length > 1) {
      const removed = chunks.shift();
      if (removed === undefined) {
        break;
      }
      captured -= removed.length;
    }
  }
  const rest = decoder.decode();
  if (rest.length > 0) {
    chunks.push(rest);
  }
  const text = chunks.join('');
  return captureLimitChars !== undefined && text.length > captureLimitChars
    ? text.slice(text.length - captureLimitChars)
    : text;
}

function killProcessGroup(pid: number): void {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      return;
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}
