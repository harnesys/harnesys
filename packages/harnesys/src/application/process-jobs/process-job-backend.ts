import { accessSync, existsSync, constants as fsConstants } from 'node:fs';
import path from 'node:path';
import type { ProcessJobRecord, ProcessJobStartInput } from '../../domain/process-job.ts';
import { compactSpawnEnv, spawnHostAgentPipes, wrapHostAgentCommand } from '../os-sandbox-spawn.ts';
export interface ProcessPipesInput {
  onStderr?: (chunk: string) => void;
}
export interface ProcessSpawnBackendStartInput extends ProcessJobStartInput, ProcessPipesInput {
  record: ProcessJobRecord;
  onData: (chunk: string, stream?: 'stdout' | 'stderr') => void;
  onExit: (code: number | null) => void;
}
export interface ProcessSpawnBackend {
  start(input: ProcessSpawnBackendStartInput): Bun.Subprocess;
  kill(record: ProcessJobRecord, proc: Bun.Subprocess): void;
}
const UNIX_SHELL_CANDIDATES = ['/bin/zsh', '/usr/bin/zsh', '/bin/bash', '/usr/bin/bash', '/bin/sh'];
const BASH_CANDIDATES = ['/bin/bash', '/usr/bin/bash', '/usr/local/bin/bash'];

function isExecutableFile(candidate: string): boolean {
  try {
    accessSync(candidate, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}
function findOnPath(name: string, pathEnv: string | undefined): string | undefined {
  if (pathEnv === undefined) {
    return Bun.which(name) ?? undefined;
  }
  const names =
    process.platform === 'win32'
      ? [name, ...['.exe', '.cmd', '.bat'].map((ext) => `${name}${ext}`)]
      : [name];
  for (const dir of pathEnv.split(path.delimiter)) {
    if (dir === '') {
      continue;
    }
    for (const candidateName of names) {
      const candidate = path.join(dir, candidateName);
      if (isExecutableFile(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}
function isPowerShell(shell: string): boolean {
  const base = path.basename(shell).toLowerCase();
  return base.startsWith('pwsh') || base.startsWith('powershell');
}
function isCmd(shell: string): boolean {
  const base = path.basename(shell).toLowerCase();
  return base === 'cmd' || base === 'cmd.exe';
}
function windowsPowerShell(): string {
  return Bun.which('pwsh') ?? Bun.which('powershell.exe') ?? 'powershell.exe';
}
export function defaultShell(): string {
  if (process.platform === 'win32') {
    const fromEnv = process.env.SHELL?.trim();
    if (fromEnv && existsSync(fromEnv)) {
      return fromEnv;
    }
    return windowsPowerShell();
  }
  const fromEnv = process.env.SHELL?.trim();
  if (fromEnv && existsSync(fromEnv)) {
    return fromEnv;
  }
  return UNIX_SHELL_CANDIDATES.find((candidate) => existsSync(candidate)) ?? 'sh';
}
export function commandShell(env?: Record<string, string>): string {
  if (process.platform === 'win32') {
    return windowsPowerShell();
  }
  const fromEnv = env?.SHELL?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0 && existsSync(fromEnv)) {
    return fromEnv;
  }
  if (env?.PATH !== undefined) {
    return findOnPath('bash', env.PATH) ?? defaultShell();
  }
  return (
    Bun.which('bash') ??
    BASH_CANDIDATES.find((candidate) => existsSync(candidate)) ??
    defaultShell()
  );
}
export function shellCommandArgs(shell: string, command: string): string[] {
  if (isPowerShell(shell)) {
    return [shell, '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command];
  }
  if (isCmd(shell)) {
    return [shell, '/d', '/s', '/c', command];
  }
  return [shell, '-c', command];
}
function shellPtyArgs(shell: string, command: string): string[] {
  const interactive = command.length === 0 || command === shell;
  if (process.platform === 'win32') {
    if (isPowerShell(shell)) {
      return interactive
        ? [shell, '-NoLogo', '-NoProfile']
        : [shell, '-NoLogo', '-NoProfile', '-Command', command];
    }
    if (isCmd(shell)) {
      return interactive ? [shell] : [shell, '/d', '/s', '/c', command];
    }
    const base = path.basename(shell).toLowerCase();
    if (base === 'bash' || base === 'sh' || base === 'zsh') {
      return interactive ? [shell, '-l'] : [shell, '-l', '-c', command];
    }
    return [shell, '-c', command];
  }
  return interactive ? [shell, '-l'] : [shell, '-l', '-c', command];
}
export function shouldDetachProcessGroup(platform: NodeJS.Platform = process.platform): boolean {
  return platform !== 'win32';
}
export function killProcessGroup(pid: number): void {
  if (process.platform === 'win32') {
    try {
      Bun.spawnSync(['taskkill', '/PID', String(pid), '/T', '/F'], {
        stdout: 'ignore',
        stderr: 'ignore',
      });
      return;
    } catch {
      // fall through to process.kill
    }
  }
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
export function pumpStream(
  stream: ReadableStream<Uint8Array> | null | undefined,
  onChunk: (text: string) => void,
): Promise<void> {
  if (!stream) {
    return Promise.resolve();
  }
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  return (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          onChunk(decoder.decode(value, { stream: true }));
        }
      }
      const rest = decoder.decode();
      if (rest.length > 0) {
        onChunk(rest);
      }
    } catch {
      return;
    } finally {
      reader.releaseLock();
    }
  })();
}
function decodeTerminalData(data: string | Uint8Array): string {
  if (typeof data === 'string') {
    return data;
  }
  return new TextDecoder().decode(data);
}
function spawnHostPty(input: ProcessSpawnBackendStartInput): Bun.Subprocess {
  const shell = input.env?.SHELL?.trim() || defaultShell();
  const env = compactSpawnEnv({
    ...process.env,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    ...input.env,
  });
  const wrapped = wrapHostAgentCommand({
    command: shellPtyArgs(shell, input.command),
    cwd: input.record.cwd,
    env,
    policy: input.osSandbox,
    writePaths: hostJobWritePaths(input),
    seccomp: false,
  });
  return Bun.spawn(wrapped.argv, {
    cwd: wrapped.cwd,
    env: wrapped.env,
    detached: shouldDetachProcessGroup(),
    terminal: {
      cols: input.cols ?? 80,
      rows: input.rows ?? 24,
      name: 'xterm-256color',
      data: (_terminal, data) => {
        input.onData(decodeTerminalData(data), 'stdout');
      },
    },
    onExit: (_subprocess, exitCode) => {
      input.onExit(typeof exitCode === 'number' ? exitCode : null);
    },
  });
}
function spawnHostPipes(input: ProcessSpawnBackendStartInput): Bun.Subprocess {
  const shell = commandShell(input.env);
  const proc = spawnHostAgentPipes({
    command: shellCommandArgs(shell, input.command),
    cwd: input.record.cwd,
    env: compactSpawnEnv({ ...process.env, ...input.env }),
    policy: input.osSandbox,
    writePaths: hostJobWritePaths(input),
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
    detached: shouldDetachProcessGroup(),
  });
  void Promise.all([
    pumpStream(proc.stdout, (chunk) => input.onData(chunk, 'stdout')),
    pumpStream(proc.stderr, (chunk) => input.onData(chunk, 'stderr')),
    proc.exited,
  ]).then(([, , code]) => {
    input.onExit(typeof code === 'number' ? code : null);
  });
  return proc;
}
function hostJobWritePaths(input: ProcessSpawnBackendStartInput): string[] {
  return input.outputDir === undefined ? [] : [input.outputDir];
}
export const hostProcessBackend: ProcessSpawnBackend = {
  start(input): Bun.Subprocess {
    return input.mode === 'pty' ? spawnHostPty(input) : spawnHostPipes(input);
  },
  kill(_record, proc): void {
    if (proc.terminal) {
      if (!proc.killed) {
        proc.kill();
      }
      return;
    }
    killProcessGroup(proc.pid);
  },
};
