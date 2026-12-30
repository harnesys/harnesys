import { closeSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SandboxPolicy } from '@harnesys/contracts';
import { detectOsSandboxMechanism, osSandboxUnavailableMessage } from './availability.ts';
import { bwrapArgv, SECCOMP_SPAWN_FD } from './bwrap.ts';
import { resolveSpawnEnv } from './env.ts';
import { OsSandboxUnavailableError } from './errors.ts';
import { wrapSeatbeltArgv, writeSeatbeltProfile } from './seatbelt.ts';
import { buildKernelSeccompFilter, seccompArchFor } from './seccomp-filter.ts';

export type OsSandboxKind = 'addon' | 'agent';

export interface WrapOsSandboxInput {
  command: readonly string[];
  cwd: string;
  env: Record<string, string>;
  policy: SandboxPolicy | undefined | null;
  kind: OsSandboxKind;
  writePaths?: readonly string[];
  bunPath?: string;
  packageRoot?: string;
  /** Skip extra seccomp fd (PTY / transports that cannot attach extra stdio). */
  seccomp?: boolean;
}

export interface WrappedOsSandbox {
  argv: string[];
  cwd: string;
  env: Record<string, string>;
  extraStdio: Array<'socket-fd'>;
  applySeccomp?: (extraFds: readonly (number | null | undefined)[]) => void;
  warning?: string;
  mechanism: 'none' | 'seatbelt' | 'bubblewrap';
}

export function wrapOsSandbox(input: WrapOsSandboxInput): WrappedOsSandbox {
  const policy = input.policy;
  if (policy === undefined || policy === null || policy.mode === 'off') {
    return plainWrap(input);
  }
  const backend = policy.backend ?? 'auto';
  const mechanism = detectOsSandboxMechanism(backend);
  if (mechanism === null) {
    if (policy.allowFallback === true) {
      return {
        ...plainWrap(input),
        warning: osSandboxUnavailableMessage(backend),
      };
    }
    throw new OsSandboxUnavailableError(osSandboxUnavailableMessage(backend));
  }
  const writePaths = resolveWritePaths(input);
  const network = policy.network ?? 'deny';
  const envMode = policy.env ?? 'whitelist';
  const env = resolveSpawnEnv({ mode: envMode, overlay: input.env });
  if (mechanism === 'seatbelt') {
    const profilePath = writeSeatbeltProfile({
      writePaths,
      network,
      allowExec: input.kind === 'agent',
      bunPath: input.bunPath,
      packageRoot: input.packageRoot ?? input.cwd,
    });
    return {
      argv: wrapSeatbeltArgv(input.command, profilePath),
      cwd: input.cwd,
      env,
      extraStdio: [],
      mechanism,
    };
  }
  const useSeccomp = input.seccomp !== false;
  const argv = [
    ...bwrapArgv({
      writePaths,
      network,
      ...(useSeccomp ? { seccompFd: SECCOMP_SPAWN_FD } : {}),
    }),
    '--',
    ...input.command,
  ];
  const wrapped: WrappedOsSandbox = {
    argv,
    cwd: input.cwd,
    env,
    extraStdio: useSeccomp ? ['socket-fd'] : [],
    mechanism,
  };
  if (useSeccomp) {
    wrapped.applySeccomp = (extraFds) => applyKernelSeccomp(extraFds);
  }
  return wrapped;
}

function plainWrap(input: WrapOsSandboxInput): WrappedOsSandbox {
  return {
    argv: [...input.command],
    cwd: input.cwd,
    env: input.env,
    extraStdio: [],
    mechanism: 'none',
  };
}

function resolveWritePaths(input: WrapOsSandboxInput): string[] {
  const extras = input.policy?.mode === 'os' ? (input.policy.writePaths ?? []) : [];
  const paths = [input.cwd, tmpdir(), ...(input.writePaths ?? []), ...extras];
  return paths.map((value) => canonicalizePath(value, input.cwd));
}

export function canonicalizePath(value: string, workspace: string): string {
  const resolved = path.isAbsolute(value) ? value : path.resolve(workspace, value);
  return path.resolve(resolved);
}

function applyKernelSeccomp(extraFds: readonly (number | null | undefined)[]): void {
  const arch = seccompArchFor(process.arch);
  if (arch === null) {
    throw new OsSandboxUnavailableError(
      `sandbox_unavailable: no seccomp table for ${process.arch}`,
    );
  }
  const fd = extraFds[0];
  if (typeof fd !== 'number') {
    throw new OsSandboxUnavailableError('sandbox_unavailable: seccomp fd slot was not exposed');
  }
  const filter = buildKernelSeccompFilter(arch);
  try {
    let written = 0;
    while (written < filter.length) {
      written += writeSync(fd, filter, written);
    }
  } finally {
    closeSync(fd);
  }
}
