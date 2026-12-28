import { readdir, stat, unlink } from 'node:fs/promises';
import type { ProcessJobRecord } from '../../domain/process-job.ts';
import type { ProcessSpawnBackend } from './process-job-backend.ts';
import { pumpStream, shouldDetachProcessGroup } from './process-job-backend.ts';
import {
  execArgs,
  masterArgs,
  masterCheckArgs,
  ptyExecArgs,
  remoteKillArgs,
  type SshEndpointInput,
  sshSocketPath,
} from './ssh-argv.ts';

export interface SshProcessBackendOptions {
  runtimeDir?: string;
}
export function defaultSshRuntimeDir(): string {
  const home = process.env.HARNESYS_HOME ?? `${process.env.HOME ?? ''}/.harnesys`;
  return `${home}/run/ssh`;
}

function decodeOutput(data: unknown): string {
  if (typeof data === 'string') {
    return data;
  }
  if (data instanceof Uint8Array) {
    return new TextDecoder().decode(data);
  }
  return '';
}

function remoteEnvOf(env: Record<string, string> | undefined): Record<string, string> | undefined {
  if (env === undefined) {
    return undefined;
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    // Local PATH/SHELL describe the Harnesys host, not the remote machine.
    if (key === 'PATH' || key === 'SHELL') {
      continue;
    }
    out[key] = value;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

function ensureMasterSync(target: SshEndpointInput, socketPath: string, owned: boolean): void {
  const check = Bun.spawnSync(masterCheckArgs(target, socketPath), {
    stdout: 'ignore',
    stderr: 'pipe',
  });
  if (check.exitCode === 0) {
    return;
  }
  if (!owned) {
    const detail = decodeOutput(check.stderr).trim();
    throw new Error(
      `[harnesys] ssh control socket is not alive for ${target.host}${detail.length > 0 ? `: ${detail}` : ''}`,
    );
  }
  const start = Bun.spawnSync(masterArgs(target, socketPath), {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (start.exitCode === 0) {
    return;
  }
  const recheck = Bun.spawnSync(masterCheckArgs(target, socketPath), {
    stdout: 'ignore',
    stderr: 'pipe',
  });
  if (recheck.exitCode === 0) {
    return;
  }
  const detail =
    decodeOutput(start.stderr).trim() || decodeOutput(recheck.stderr).trim() || 'ssh master failed';
  throw new Error(`[harnesys] ssh master failed for ${target.host}: ${detail}`);
}

function spawnSsh(args: string[], cwd?: string): Bun.Subprocess<'pipe', 'pipe', 'pipe'> {
  try {
    return Bun.spawn(args, {
      ...(cwd === undefined ? {} : { cwd }),
      stdout: 'pipe',
      stderr: 'pipe',
      stdin: 'pipe',
      detached: shouldDetachProcessGroup(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`ssh could not start: ${message}`);
  }
}

export function createSshProcessBackend(
  options: SshProcessBackendOptions = {},
): ProcessSpawnBackend {
  const runtimeDir = options.runtimeDir ?? defaultSshRuntimeDir();
  return {
    start(input): Bun.Subprocess {
      const target = input.record.target;
      if (target?.kind !== 'ssh') {
        throw new Error('ssh backend requires an ssh target');
      }
      const socketPath = target.controlPath ?? sshSocketPath(runtimeDir, target);
      ensureMasterSync(target, socketPath, target.controlPath === undefined);
      const env = remoteEnvOf(input.env);
      if (input.mode === 'pty') {
        const args = ptyExecArgs({
          target,
          socketPath,
          command: input.command,
          ...(env === undefined ? {} : { env }),
        });
        return Bun.spawn(args, {
          env: { ...process.env, ...input.env },
          terminal: {
            cols: input.cols ?? 80,
            rows: input.rows ?? 24,
            name: 'xterm-256color',
            data: (_terminal, data) => {
              input.onData(
                typeof data === 'string' ? data : new TextDecoder().decode(data),
                'stdout',
              );
            },
          },
          onExit: (_subprocess, exitCode) => {
            input.onExit(typeof exitCode === 'number' ? exitCode : null);
          },
        });
      }
      const args = execArgs({
        target,
        socketPath,
        command: input.command,
        jobId: input.record.id,
        ...(env === undefined ? {} : { env }),
      });
      const proc = spawnSsh(args, input.record.cwd);
      void Promise.all([
        pumpStream(proc.stdout, (chunk) => input.onData(chunk, 'stdout')),
        pumpStream(proc.stderr, (chunk) => input.onData(chunk, 'stderr')),
        proc.exited,
      ]).then(([, , code]) => {
        if (code === 255) {
          input.onData(`[harnesys] ssh exec failed (ssh exit 255)\n`, 'stderr');
        }
        input.onExit(typeof code === 'number' ? code : null);
      });
      return proc;
    },
    kill(record: ProcessJobRecord, proc: Bun.Subprocess): void {
      const target = record.target;
      if (target?.kind !== 'ssh') {
        return;
      }
      if (record.mode === 'pty') {
        if (!proc.killed) {
          proc.kill();
        }
        return;
      }
      const socketPath = target.controlPath ?? sshSocketPath(runtimeDir, target);
      try {
        const remote = Bun.spawn(remoteKillArgs({ target, socketPath, jobId: record.id }), {
          stdout: 'ignore',
          stderr: 'ignore',
        });
        void remote.exited.then((code) => {
          if (code !== 0 && !proc.killed) {
            try {
              proc.kill();
            } catch {}
          }
        });
      } catch {
        if (!proc.killed) {
          try {
            proc.kill();
          } catch {}
        }
      }
    },
  };
}

export async function sweepSshSockets(runtimeDir: string, maxAgeMs: number): Promise<number> {
  let entries: string[];
  try {
    entries = await readdir(runtimeDir);
  } catch {
    return 0;
  }
  const cutoff = Date.now() - maxAgeMs;
  let removed = 0;
  for (const entry of entries) {
    if (!entry.endsWith('.sock')) {
      continue;
    }
    const full = `${runtimeDir}/${entry}`;
    try {
      if ((await stat(full)).mtimeMs < cutoff) {
        await unlink(full);
        removed += 1;
      }
    } catch {}
  }
  return removed;
}
