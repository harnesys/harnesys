import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, readdir, readlink, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import type { Logger } from '@harnesys/brix';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import { SourcePathTakenException } from '../../domain/source/source-path.error.ts';
import { isInside, pathExists } from './org-data-pack.paths.ts';
import { LEGACY_SOURCES_DIR, LEGACY_WORKSPACE_DIR, RESTORE_SUFFIX } from './org-data-pack.types.ts';

const execFileAsync = promisify(execFile);

export async function copyOrdinaryData(
  source: string,
  dest: string,
  excluded: ReadonlySet<string>,
  logger: Logger,
): Promise<void> {
  const entries = await readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === LEGACY_SOURCES_DIR || entry.name === LEGACY_WORKSPACE_DIR) {
      continue;
    }
    await copyTreeFiltered(join(source, entry.name), join(dest, entry.name), excluded, logger);
  }
}

export async function copyTreeFiltered(
  source: string,
  dest: string,
  excluded: ReadonlySet<string>,
  logger: Logger,
): Promise<void> {
  if (excluded.has(resolve(source))) {
    return;
  }
  const info = await lstat(source);
  if (info.isSymbolicLink()) {
    logger.warn({ path: source }, 'symlink skipped from backup');
    return;
  }
  if (info.isDirectory()) {
    await mkdir(dest, { recursive: true });
    for (const entry of await readdir(source, { withFileTypes: true })) {
      await copyTreeFiltered(join(source, entry.name), join(dest, entry.name), excluded, logger);
    }
    return;
  }
  if (info.isFile()) {
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(source, dest);
    await chmod(dest, info.mode & 0o777);
  }
}

export async function copyTree(source: string, dest: string): Promise<void> {
  const info = await lstat(source);
  if (info.isSymbolicLink()) {
    return;
  }
  if (info.isDirectory()) {
    await mkdir(dest, { recursive: true });
    for (const entry of await readdir(source, { withFileTypes: true })) {
      await copyTree(join(source, entry.name), join(dest, entry.name));
    }
    return;
  }
  if (info.isFile()) {
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(source, dest);
    await chmod(dest, info.mode & 0o777);
  }
}

export async function extractArchive(archivePath: string, dest: string): Promise<void> {
  const listing = await execFileAsync('tar', ['-tzf', archivePath]);
  for (const rawLine of listing.stdout.split('\n')) {
    const line = rawLine.trim().replace(/^\.\//, '');
    if (line === '') {
      continue;
    }
    if (isAbsolute(line) || line.split('/').includes('..') || line.includes('\0')) {
      throw new OrgBackupInvalidException(`archive contains an unsafe path: ${line}`);
    }
  }
  await execFileAsync('tar', ['-xzf', archivePath, '-C', dest]);
  await assertNoEscapingSymlinks(dest, dest);
}

async function assertNoEscapingSymlinks(root: string, current: string): Promise<void> {
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const path = join(current, entry.name);
    const info = await lstat(path);
    if (info.isSymbolicLink()) {
      const target = resolve(dirname(path), await readlink(path));
      if (!isInside(root, target)) {
        throw new OrgBackupInvalidException(`archive contains a symlink escape: ${path}`);
      }
      continue;
    }
    if (info.isDirectory()) {
      await assertNoEscapingSymlinks(root, path);
    }
  }
}

export async function assertEmptyTarget(path: string): Promise<void> {
  if (!(await pathExists(path))) {
    return;
  }
  const info = await lstat(path);
  if (!info.isDirectory() || (await readdir(path)).length > 0) {
    throw new SourcePathTakenException(path);
  }
}

export async function assertSafeTarget(path: string): Promise<void> {
  if (!isAbsolute(path) || path.split(sep).includes('..')) {
    throw new OrgBackupInvalidException(`restore target is not an absolute safe path: ${path}`);
  }
  const parts = resolve(path).split(sep);
  let current: string = sep;
  for (const part of parts.slice(1)) {
    current = join(current, part);
    if (!(await pathExists(current))) {
      break;
    }
    const info = await lstat(current);
    if (info.isSymbolicLink()) {
      throw new OrgBackupInvalidException(`restore target traverses a symlink: ${path}`);
    }
  }
}

export async function replaceEmptyDirectory(target: string, staged: string): Promise<void> {
  if (await pathExists(target)) {
    await rm(target, { recursive: false, force: true });
  }
  await mkdir(dirname(target), { recursive: true });
  await rename(staged, target);
}

export async function restoreExternal(
  staged: string,
  target: string,
  archiveId: string,
  created: string[],
): Promise<void> {
  const temp = `${target}${RESTORE_SUFFIX}-${archiveId.slice(0, 12)}`;
  await rm(temp, { recursive: true, force: true });
  await mkdir(dirname(target), { recursive: true });
  await copyTree(staged, temp);
  await replaceEmptyDirectory(target, temp);
  created.push(target);
}

export async function removeCreated(paths: string[]): Promise<void> {
  for (const path of [...paths].reverse()) {
    await rm(path, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}
