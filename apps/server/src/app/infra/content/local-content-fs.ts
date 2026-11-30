import { randomUUID } from 'node:crypto';
import type { Dirent, Stats } from 'node:fs';
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type {
  ContentFs,
  ContentFsEntry,
  ContentFsMkdirOptions,
  ContentFsNodeType,
  ContentFsRemoveOptions,
  ContentFsStat,
} from '../../domain/content/content-fs.ts';

export class LocalContentFs implements ContentFs {
  async lstat(path: string): Promise<ContentFsStat | null> {
    return await readStat(path, lstat);
  }

  async stat(path: string): Promise<ContentFsStat | null> {
    return await readStat(path, stat);
  }

  async readdir(path: string): Promise<ContentFsEntry[]> {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.map((entry) => ({ name: entry.name, type: direntType(entry) }));
  }

  async readFile(path: string): Promise<Uint8Array> {
    const bytes = await readFile(path);
    return new Uint8Array(bytes);
  }

  async writeFile(path: string, bytes: Uint8Array): Promise<void> {
    const existing = await stat(path).catch(() => null);
    const mode = existing === null ? 0o666 : existing.mode & 0o777;
    const temp = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, bytes, { mode });
      await rename(temp, path);
    } catch (err) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  async mkdir(path: string, options?: ContentFsMkdirOptions): Promise<void> {
    await mkdir(path, {
      recursive: options?.recursive === true,
      ...(options?.mode !== undefined ? { mode: options.mode } : {}),
    });
  }

  async remove(path: string, options?: ContentFsRemoveOptions): Promise<void> {
    await rm(path, { recursive: options?.recursive === true, force: true });
  }

  async rename(from: string, to: string): Promise<void> {
    await rename(from, to);
  }

  async copyFile(from: string, to: string): Promise<void> {
    await copyFile(from, to);
  }

  async symlink(target: string, path: string): Promise<void> {
    await symlink(target, path);
  }

  async realpath(path: string): Promise<string> {
    return await realpath(path);
  }

  async readlink(path: string): Promise<string> {
    return await readlink(path);
  }
}

async function readStat(
  path: string,
  read: (path: string) => Promise<Stats>,
): Promise<ContentFsStat | null> {
  try {
    const result = await read(path);
    return {
      type: nodeType(result),
      size: result.size,
      mtimeMs: result.mtimeMs,
      mode: result.mode,
    };
  } catch (err) {
    if (isMissing(err)) {
      return null;
    }
    throw err;
  }
}

function nodeType(entry: Stats): ContentFsNodeType {
  if (entry.isDirectory()) {
    return 'dir';
  }
  if (entry.isFile()) {
    return 'file';
  }
  if (entry.isSymbolicLink()) {
    return 'symlink';
  }
  return 'other';
}

function direntType(entry: Dirent): ContentFsNodeType {
  if (entry.isDirectory()) {
    return 'dir';
  }
  if (entry.isFile()) {
    return 'file';
  }
  if (entry.isSymbolicLink()) {
    return 'symlink';
  }
  return 'other';
}

function isMissing(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('code' in err)) {
    return false;
  }
  return err.code === 'ENOENT' || err.code === 'ENOTDIR';
}
