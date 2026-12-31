import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { cpus, hostname } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';

interface LockOwner {
  readonly token: string;
  readonly pid: number;
  readonly host: string;
  readonly createdAt: number;
}

type LockScope = 'shared' | 'local';

const activeLocks = new Set<string>();
let exitHandlerInstalled = false;

const releaseLock = (lockDir: string): void => {
  activeLocks.delete(lockDir);
  try {
    rmSync(lockDir, { recursive: true, force: true });
  } catch {
    // Best effort: a leftover lock is cleaned up as stale by its owner check.
  }
};

const installExitCleanup = (): void => {
  if (exitHandlerInstalled) {
    return;
  }
  exitHandlerInstalled = true;
  process.once('exit', () => {
    for (const dir of [...activeLocks]) {
      releaseLock(dir);
    }
  });
};

const gitCommonDir = (root: string): string | undefined => {
  const result = Bun.spawnSync(['git', 'rev-parse', '--git-common-dir'], {
    cwd: root,
    stdout: 'pipe',
    stderr: 'ignore',
  });
  if (result.exitCode !== 0) {
    return undefined;
  }
  const raw = new TextDecoder().decode(result.stdout).trim();
  if (raw.length === 0) {
    return undefined;
  }
  return isAbsolute(raw) ? raw : resolve(root, raw);
};

export const gateLockRoot = (root: string, scope: LockScope): string => {
  if (scope === 'shared') {
    const common = gitCommonDir(root);
    if (common !== undefined) {
      return join(common, 'harnesys-gates');
    }
  }
  return join(root, '.cache', 'gates', 'locks');
};

export const defaultGateSlots = (): number => {
  const raw = process.env.HARNESYS_GATE_SLOTS;
  if (raw !== undefined) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 64) {
      return parsed;
    }
  }
  return Math.max(1, Math.min(4, cpus().length));
};

const isAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

const readOwner = (lockDir: string): LockOwner | undefined => {
  try {
    const parsed = JSON.parse(readFileSync(join(lockDir, 'owner.json'), 'utf8')) as Partial<LockOwner>;
    if (
      typeof parsed.token !== 'string' ||
      typeof parsed.pid !== 'number' ||
      typeof parsed.host !== 'string' ||
      typeof parsed.createdAt !== 'number'
    ) {
      return undefined;
    }
    return {
      token: parsed.token,
      pid: parsed.pid,
      host: parsed.host,
      createdAt: parsed.createdAt,
    };
  } catch {
    return undefined;
  }
};

const isStale = (lockDir: string): boolean => {
  const owner = readOwner(lockDir);
  if (owner === undefined) {
    // The owner.json write happens immediately after mkdir; only treat a
    // missing/corrupt owner as stale after a short grace period.
    try {
      return Date.now() - statSync(lockDir).mtimeMs > 5_000;
    } catch {
      return false;
    }
  }
  if (owner.host !== hostname()) {
    return Date.now() - owner.createdAt > 3_600_000;
  }
  return !isAlive(owner.pid);
};

const removeStaleLock = (lockDir: string): void => {
  const staleDir = `${lockDir}.stale-${process.pid}-${Math.random().toString(36).slice(2)}`;
  try {
    renameSync(lockDir, staleDir);
  } catch {
    return;
  }
  try {
    rmSync(staleDir, { recursive: true, force: true });
  } catch {
    // A leftover .stale directory is harmless and can be cleaned manually.
  }
};

const tryAcquireDir = (lockDir: string): (() => void) | null => {
  try {
    mkdirSync(lockDir);
  } catch {
    return null;
  }
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    writeFileSync(
      join(lockDir, 'owner.json'),
      JSON.stringify({
        token,
        pid: process.pid,
        host: hostname(),
        createdAt: Date.now(),
      } satisfies LockOwner),
      { flag: 'wx' },
    );
  } catch {
    try {
      rmSync(lockDir, { recursive: true, force: true });
    } catch {
      // The owner check will clean it up.
    }
    return null;
  }
  activeLocks.add(lockDir);
  installExitCleanup();
  return () => releaseLock(lockDir);
};

export interface AcquireLockOptions {
  readonly shouldAbort?: () => boolean;
  readonly pollMs?: number;
}

export const acquireGateLock = async (
  root: string,
  name: string,
  scope: LockScope,
  options: AcquireLockOptions = {},
): Promise<(() => void) | null> => {
  const lockDir = join(gateLockRoot(root, scope), `${name}.lock`);
  mkdirSync(dirname(lockDir), { recursive: true });
  const pollMs = options.pollMs ?? 100;
  while (true) {
    if (options.shouldAbort?.()) {
      return null;
    }
    const release = tryAcquireDir(lockDir);
    if (release !== null) {
      return release;
    }
    if (isStale(lockDir)) {
      removeStaleLock(lockDir);
      continue;
    }
    await Bun.sleep(pollMs);
  }
};

export const acquireGateSlot = async (
  root: string,
  options: AcquireLockOptions = {},
): Promise<(() => void) | null> => {
  const maxSlots = defaultGateSlots();
  const sharedSlots = join(gateLockRoot(root, 'shared'), 'slots');
  const localSlots = join(gateLockRoot(root, 'local'), 'slots');
  const pollMs = options.pollMs ?? 100;
  let baseDir = localSlots;
  try {
    mkdirSync(sharedSlots, { recursive: true });
    baseDir = sharedSlots;
  } catch {
    mkdirSync(localSlots, { recursive: true });
  }
  while (true) {
    if (options.shouldAbort?.()) {
      return null;
    }
    for (let index = 0; index < maxSlots; index += 1) {
      const lockDir = join(baseDir, `slot-${index}.lock`);
      const release = tryAcquireDir(lockDir);
      if (release !== null) {
        return release;
      }
      if (isStale(lockDir)) {
        removeStaleLock(lockDir);
      }
    }
    await Bun.sleep(pollMs);
  }
};

export const withStateLock = async <T>(
  root: string,
  fn: () => Promise<T> | T,
): Promise<T> => {
  const release = await acquireGateLock(root, 'state', 'local');
  if (release === null) {
    throw new Error('gates: could not acquire the state lock');
  }
  try {
    return await fn();
  } finally {
    release();
  }
};
