import { readdir, stat, unlink } from 'node:fs/promises';
import type { ProcessJobRecord } from '../../domain/process-job.ts';
import type { ProcessSpawnBackend } from './process-job-backend.ts';
import { pumpStream } from './process-job-backend.ts';
import {
  argvToShellCommand,
  escapeShSingleQuoted,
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

function masterGuardScript(target: SshEndpointInput, socketPath: string, owned: boolean): string {
  const check = argvToShellCommand(masterCheckArgs(target, socketPath));
  if (!owned) {
    const message = `[harnesys] ssh control socket is not alive for ${target.host}\n`;
    return `if ! ${check} >/dev/null 2>&1; then printf '%s' ${escapeShSingleQuoted(message)} >&2; exit 255; fi`;
  }
  const start = argvToShellCommand(masterArgs(target, socketPath));
  return `if ! ${check} >/dev/null 2>&1; then status=0; out=$(${start} 2>&1) || status=$?; if [ "$status" -ne 0 ]; then if ! ${check} >/dev/null 2>&1; then printf '%s\\n' "$out" >&2; exit "$status"; fi; fi; fi`;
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
      const guard = masterGuardScript(target, socketPath, target.controlPath === undefined);
      if (input.mode === 'pty') {
        const script = `${guard}; exec ${argvToShellCommand(
          ptyExecArgs({
            target,
            socketPath,
            command: input.command,
            env: input.env,
          }),
        )}`;
        return Bun.spawn(['/bin/sh', '-c', script], {
          env: { ...process.env, ...input.env },
          terminal: {
            cols: input.cols ?? 80,
            rows: input.rows ?? 24,
            name: 'xterm-256color',
            data: (_terminal, data) => {
              input.onData(typeof data === 'string' ? data : new TextDecoder().decode(data));
            },
          },
          onExit: (_subprocess, exitCode) => {
            input.onExit(typeof exitCode === 'number' ? exitCode : null);
          },
        });
      }
      const script = `${guard}; exec ${argvToShellCommand(
        execArgs({
          target,
          socketPath,
          command: input.command,
          jobId: input.record.id,
          env: input.env,
        }),
      )}`;
      const proc = Bun.spawn(['/bin/sh', '-c', script], {
        cwd: input.record.cwd,
        stdout: 'pipe',
        stderr: 'pipe',
        stdin: 'pipe',
        detached: true,
      });
      pumpStream(proc.stdout, input.onData);
      pumpStream(proc.stderr, input.onData);
      void proc.exited.then((code) => {
        if (code === 255) {
          input.onData(`[harnesys] ssh exec failed (ssh exit ${255})\n`);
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
