import { tmpdir } from 'node:os';
import type { SandboxPolicy } from '@harnesys/contracts';
import {
  OsSandboxUnavailableError,
  type WrappedOsSandbox,
  wrapOsSandbox,
} from '@harnesys/os-sandbox';
import { type Subprocess, spawn } from 'bun';

export type SpawnStdioKind = 'pipe' | 'ignore';

export interface WrapHostAgentCommandInput {
  command: readonly string[];
  cwd: string;
  env: Record<string, string>;
  policy?: SandboxPolicy | null;
  writePaths?: readonly string[];
  seccomp?: boolean;
}

export type HostOsSandboxWrap = WrappedOsSandbox;

export interface SpawnHostAgentPipesInput extends WrapHostAgentCommandInput {
  stdin?: SpawnStdioKind;
  stdout?: SpawnStdioKind;
  stderr?: SpawnStdioKind;
  detached?: boolean;
}

export function hostAgentWritePaths(input: {
  cwd: string;
  write?: readonly string[];
  threadDir?: string;
}): string[] {
  return [...(input.write ?? []), ...(input.threadDir === undefined ? [] : [input.threadDir])];
}

export function compactSpawnEnv(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env ?? {})) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

export function wrapHostAgentCommand(input: WrapHostAgentCommandInput): HostOsSandboxWrap {
  try {
    return wrapOsSandbox({
      command: input.command,
      cwd: input.cwd,
      env: compactSpawnEnv(input.env),
      policy: input.policy,
      kind: 'agent',
      writePaths: [input.cwd, tmpdir(), ...(input.writePaths ?? [])],
      ...(input.seccomp === undefined ? {} : { seccomp: input.seccomp }),
    });
  } catch (error) {
    throw mapOsSandboxError(error);
  }
}

export function spawnHostAgentPipes(
  input: SpawnHostAgentPipesInput,
): Subprocess<SpawnStdioKind, 'pipe', 'pipe'> {
  const wrapped = wrapHostAgentCommand(input);
  const stdin = input.stdin ?? 'pipe';
  const stdout = input.stdout ?? 'pipe';
  const stderr = input.stderr ?? 'pipe';
  const extra = wrapped.extraStdio;
  const proc = spawn([...wrapped.argv], {
    cwd: wrapped.cwd,
    env: wrapped.env,
    stdio: extra.length > 0 ? [stdin, stdout, stderr, ...extra] : [stdin, stdout, stderr],
    ...(input.detached === undefined ? {} : { detached: input.detached }),
  }) as Subprocess<SpawnStdioKind, 'pipe', 'pipe'>;
  wrapped.applySeccomp?.(extra.map((_, index) => proc.stdio[3 + index] ?? null));
  return proc;
}

export function mapOsSandboxError(error: unknown): Error {
  if (error instanceof OsSandboxUnavailableError) {
    return Object.assign(new Error(error.message), { code: error.code });
  }
  return error instanceof Error ? error : new Error(String(error));
}
