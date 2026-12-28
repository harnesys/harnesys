import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import type { ContentStat } from '@harnesys/contracts';
import {
  ContentAlreadyExistsException,
  ContentConflictException,
  ContentNotFoundException,
  ContentPathEscapeException,
} from '../../domain/content/content.error.ts';
import type { ContentFs } from '../../domain/content/content-fs.ts';
import { statAt } from './content-files.ts';
import { resolveSafe, toRel } from './content-path.ts';

const MAX_SYMLINK_HOPS = 40;

export interface CopyTreeOptions {
  /**
   * Canonical source root boundary for symlink validation. Any symlink whose
   * resolved target escapes this root is rejected.
   */
  allowedSourceRoot?: string;
  /**
   * Optional canonical destination root boundary. When set, recreated symlinks
   * must also stay within this destination root.
   */
  destRoot?: string;
  /**
   * Preserves existing intra-source copy/move/duplicate symlink behavior.
   * Defaults to false so direct copyTree and import paths fail closed on
   * escaping symlinks.
   */
  allowEscapingSymlinks?: boolean;
}

interface ResolvedCopyGuard {
  allowedSourceRoot: string;
  destRoot: string | null;
}

type FsAncestorStep = { done: true; path: string } | { done: false; nextPath: string };

export async function copyAt(
  fs: ContentFs,
  root: string,
  fromRel: string,
  toRel: string,
): Promise<void> {
  if (!fromRel || fromRel === '.' || !toRel || toRel === '.') {
    throw new ContentPathEscapeException('cannot copy source root');
  }
  const fromAbs = await resolveSafe(fs, root, fromRel);
  const toAbs = await resolveSafe(fs, root, toRel);
  if ((await fs.stat(fromAbs)) === null) {
    throw new ContentNotFoundException(fromRel);
  }
  if ((await fs.stat(toAbs)) !== null) {
    throw new ContentAlreadyExistsException(toRel);
  }
  await fs.mkdir(dirname(toAbs), { recursive: true, mode: 0o700 });
  await copyTree(fs, fromAbs, toAbs, { allowEscapingSymlinks: true });
}

export async function moveAt(
  fs: ContentFs,
  root: string,
  fromRel: string,
  toRel: string,
): Promise<void> {
  if (!fromRel || fromRel === '.' || !toRel || toRel === '.') {
    throw new ContentPathEscapeException('cannot move source root');
  }
  const fromAbs = await resolveSafe(fs, root, fromRel);
  const toAbs = await resolveSafe(fs, root, toRel);
  if ((await fs.stat(fromAbs)) === null) {
    throw new ContentNotFoundException(fromRel);
  }
  if ((await fs.stat(toAbs)) !== null) {
    throw new ContentAlreadyExistsException(toRel);
  }
  await fs.mkdir(dirname(toAbs), { recursive: true, mode: 0o700 });
  try {
    await fs.rename(fromAbs, toAbs);
    return;
  } catch (err) {
    if (!isExdev(err)) {
      throw err;
    }
  }
  await copyTree(fs, fromAbs, toAbs, { allowEscapingSymlinks: true });
  await fs.remove(fromAbs, { recursive: true });
}

export async function duplicateAt(
  fs: ContentFs,
  root: string,
  relPath: string,
): Promise<ContentStat> {
  if (relPath === '' || relPath === '.') {
    throw new ContentPathEscapeException('cannot duplicate source root');
  }
  const abs = await resolveSafe(fs, root, relPath);
  if ((await fs.stat(abs)) === null) {
    throw new ContentNotFoundException(relPath);
  }
  const parent = dirname(abs);
  const target = join(parent, await duplicateName(fs, parent, basename(abs)));
  await copyTree(fs, abs, target, { allowEscapingSymlinks: true });
  return await statAt(fs, root, toRel(root, target));
}

export async function copyTree(
  fs: ContentFs,
  fromAbs: string,
  toAbs: string,
  options?: CopyTreeOptions,
): Promise<void> {
  if (options?.allowEscapingSymlinks === true) {
    await copyTreeUnchecked(fs, fromAbs, toAbs);
    return;
  }
  const st = await fs.lstat(fromAbs);
  if (st === null) {
    throw new ContentNotFoundException(fromAbs);
  }
  const defaultSourceRoot =
    st.type === 'symlink'
      ? await canonicalizeContentFsPath(fs, dirname(fromAbs))
      : await canonicalizeContentFsPath(fs, fromAbs);
  const allowedSourceRoot =
    options?.allowedSourceRoot !== undefined
      ? await canonicalizeContentFsPath(fs, options.allowedSourceRoot)
      : defaultSourceRoot;
  const destRoot =
    options?.destRoot !== undefined ? await canonicalizeContentFsPath(fs, options.destRoot) : null;
  await copyTreeGuarded(fs, fromAbs, toAbs, { allowedSourceRoot, destRoot });
}

async function copyTreeUnchecked(fs: ContentFs, fromAbs: string, toAbs: string): Promise<void> {
  const st = await fs.lstat(fromAbs);
  if (st === null) {
    throw new ContentNotFoundException(fromAbs);
  }
  if (st.type === 'symlink') {
    await fs.symlink(await fs.readlink(fromAbs), toAbs);
    return;
  }
  if (st.type !== 'dir') {
    await copyFileLike(fs, fromAbs, toAbs);
    return;
  }
  await fs.mkdir(toAbs, { recursive: true, mode: 0o700 });
  for (const entry of await fs.readdir(fromAbs)) {
    await copyTreeUnchecked(fs, join(fromAbs, entry.name), join(toAbs, entry.name));
  }
}

async function assertSymlinkWithinGuard(
  fs: ContentFs,
  fromAbs: string,
  toAbs: string,
  linkTarget: string,
  guard: ResolvedCopyGuard,
): Promise<void> {
  const resolvedSourceTarget = await resolveSymlinkTarget(fs, fromAbs, linkTarget);
  if (!isWithinRoot(guard.allowedSourceRoot, resolvedSourceTarget)) {
    throw new ContentPathEscapeException(`symlink escapes allowed source root: ${fromAbs}`);
  }
  if (guard.destRoot === null) {
    return;
  }
  const destTarget = isAbsolute(linkTarget)
    ? await canonicalizeContentFsPath(fs, linkTarget)
    : resolve(await canonicalizeContentFsPath(fs, dirname(toAbs)), linkTarget);
  if (!isWithinRoot(guard.destRoot, destTarget)) {
    throw new ContentPathEscapeException(`symlink escapes destination root: ${fromAbs}`);
  }
}

async function copyTreeGuarded(
  fs: ContentFs,
  fromAbs: string,
  toAbs: string,
  guard: ResolvedCopyGuard,
): Promise<void> {
  const st = await fs.lstat(fromAbs);
  if (st === null) {
    throw new ContentNotFoundException(fromAbs);
  }
  if (st.type === 'symlink') {
    const linkTarget = await fs.readlink(fromAbs);
    await assertSymlinkWithinGuard(fs, fromAbs, toAbs, linkTarget, guard);
    await fs.symlink(linkTarget, toAbs);
    return;
  }
  if (st.type === 'other') {
    throw new ContentPathEscapeException(`unsupported file type: ${fromAbs}`);
  }
  if (st.type !== 'dir') {
    await copyFileLike(fs, fromAbs, toAbs);
    return;
  }
  await fs.mkdir(toAbs, { recursive: true, mode: 0o700 });
  for (const entry of await fs.readdir(fromAbs)) {
    await copyTreeGuarded(fs, join(fromAbs, entry.name), join(toAbs, entry.name), guard);
  }
}

async function resolveSymlinkTarget(
  fs: ContentFs,
  symlinkAbs: string,
  linkTarget: string,
): Promise<string> {
  try {
    return await fs.realpath(symlinkAbs);
  } catch (err) {
    const code = fsErrorCode(err);
    if (code === 'ELOOP') {
      throw new ContentPathEscapeException(`symlink loop rejected: ${symlinkAbs}`);
    }
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      throw new ContentPathEscapeException(`unresolvable symlink rejected: ${symlinkAbs}`);
    }
  }
  const parentReal = await canonicalizeContentFsPath(fs, dirname(symlinkAbs));
  const candidate = resolve(parentReal, linkTarget);
  return await canonicalizeContentFsPath(fs, candidate);
}

async function tryContentFsRealpath(
  fs: ContentFs,
  current: string,
  targetPath: string,
): Promise<string | null> {
  try {
    return await fs.realpath(current);
  } catch (err) {
    const code = fsErrorCode(err);
    if (code === 'ELOOP') {
      throw new ContentPathEscapeException(`symlink loop rejected: ${targetPath}`);
    }
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return null;
    }
    throw new ContentPathEscapeException(`unable to resolve path: ${targetPath}`);
  }
}

async function stepContentFsAncestor(fs: ContentFs, current: string): Promise<FsAncestorStep> {
  const suffix: string[] = [];
  let cursor = current;
  while (true) {
    const info = await fs.lstat(cursor).catch(() => null);
    if (info !== null) {
      if (info.type === 'symlink') {
        const linkTarget = await fs.readlink(cursor);
        const parentDir = await fs.realpath(dirname(cursor)).catch(() => dirname(cursor));
        const resolvedTarget = resolve(parentDir, linkTarget);
        const nextPath = suffix.length === 0 ? resolvedTarget : join(resolvedTarget, ...suffix);
        return { done: false, nextPath };
      }
      const realCursor = await fs.realpath(cursor);
      return { done: true, path: suffix.length === 0 ? realCursor : join(realCursor, ...suffix) };
    }
    const parent = dirname(cursor);
    if (parent === cursor) {
      return { done: true, path: current };
    }
    suffix.unshift(basename(cursor));
    cursor = parent;
  }
}

async function canonicalizeContentFsPath(fs: ContentFs, targetPath: string): Promise<string> {
  let current = resolve(targetPath);
  for (let hop = 0; hop <= MAX_SYMLINK_HOPS; hop += 1) {
    const direct = await tryContentFsRealpath(fs, current, targetPath);
    if (direct !== null) {
      return direct;
    }
    const step = await stepContentFsAncestor(fs, current);
    if (step.done) {
      return step.path;
    }
    current = step.nextPath;
  }
  throw new ContentPathEscapeException(`symlink loop rejected: ${targetPath}`);
}

function isWithinRoot(root: string, candidate: string): boolean {
  if (candidate === root) {
    return true;
  }
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return candidate.startsWith(prefix);
}

function fsErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

async function copyFileLike(fs: ContentFs, fromAbs: string, toAbs: string): Promise<void> {
  if (fs.copyFile !== undefined) {
    await fs.copyFile(fromAbs, toAbs);
    return;
  }
  await fs.writeFile(toAbs, await fs.readFile(fromAbs));
}

async function duplicateName(fs: ContentFs, parent: string, name: string): Promise<string> {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 1; n < 10_000; n += 1) {
    const candidate = `${stem} copy${n > 1 ? ` ${n}` : ''}${ext}`;
    if ((await fs.stat(join(parent, candidate))) === null) {
      return candidate;
    }
  }
  throw new ContentConflictException(name);
}

function isExdev(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'EXDEV';
}
