import { basename, dirname, join } from 'node:path';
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
  await copyTree(fs, fromAbs, toAbs);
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
  await copyTree(fs, fromAbs, toAbs);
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
  await copyTree(fs, abs, target);
  return await statAt(fs, root, toRel(root, target));
}

export async function copyTree(fs: ContentFs, fromAbs: string, toAbs: string): Promise<void> {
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
    await copyTree(fs, join(fromAbs, entry.name), join(toAbs, entry.name));
  }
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
