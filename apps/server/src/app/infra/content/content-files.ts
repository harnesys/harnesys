import { dirname } from 'node:path';
import type { ContentStat } from '@harnesys/contracts';
import { MAX_EDITOR_BYTES } from '@harnesys/contracts';
import {
  ContentAlreadyExistsException,
  ContentConflictException,
  ContentNotFoundException,
  ContentPathEscapeException,
  ContentTooLargeException,
} from '../../domain/content/content.error.ts';
import type { ContentFs } from '../../domain/content/content-fs.ts';
import type {
  ContentReadResult,
  ContentWriteResult,
} from '../../domain/content/org-content.port.ts';
import { resolveSafe, toRel } from './content-path.ts';

export async function readAt(
  fs: ContentFs,
  root: string,
  relPath: string,
): Promise<ContentReadResult> {
  const abs = await resolveSafe(fs, root, relPath);
  const st = await fs.stat(abs);
  if (st === null || st.type !== 'file') {
    throw new ContentNotFoundException(relPath);
  }
  if (st.size > MAX_EDITOR_BYTES) {
    throw new ContentTooLargeException(st.size, MAX_EDITOR_BYTES);
  }
  const bytes = await fs.readFile(abs);
  return {
    bytes,
    etag: makeEtag(st.mtimeMs, st.size),
    size: st.size,
    mtime: new Date(st.mtimeMs).toISOString(),
  };
}

export async function writeAt(input: {
  fs: ContentFs;
  root: string;
  relPath: string;
  bytes: Uint8Array;
  ifMatch?: string | null;
  createOnly?: boolean;
}): Promise<ContentWriteResult> {
  const { fs, root, relPath, bytes, ifMatch, createOnly } = input;
  if (bytes.byteLength > MAX_EDITOR_BYTES) {
    throw new ContentTooLargeException(bytes.byteLength, MAX_EDITOR_BYTES);
  }
  const abs = await resolveSafe(fs, root, relPath);
  const existing = await fs.stat(abs);
  if (createOnly && existing !== null) {
    throw new ContentAlreadyExistsException(relPath);
  }
  if (existing !== null) {
    if (existing.type !== 'file') {
      throw new ContentPathEscapeException('cannot write to directory');
    }
    if (ifMatch && ifMatch !== makeEtag(existing.mtimeMs, existing.size)) {
      throw new ContentConflictException(relPath);
    }
  } else if (ifMatch) {
    throw new ContentConflictException(relPath);
  }
  const link = await fs.lstat(abs);
  const target = link?.type === 'symlink' ? await fs.realpath(abs) : abs;
  await fs.mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await fs.writeFile(target, bytes);
  const st = await fs.stat(target);
  if (st === null) {
    throw new ContentNotFoundException(relPath);
  }
  return { etag: makeEtag(st.mtimeMs, st.size) };
}

export async function mkdirAt(fs: ContentFs, root: string, relPath: string): Promise<void> {
  const abs = await resolveSafe(fs, root, relPath);
  await fs.mkdir(abs, { recursive: true, mode: 0o700 });
}

export async function removeAt(fs: ContentFs, root: string, relPath: string): Promise<void> {
  if (relPath === '' || relPath === '.') {
    throw new ContentPathEscapeException('cannot remove source root');
  }
  const abs = await resolveSafe(fs, root, relPath);
  if ((await fs.stat(abs)) === null) {
    throw new ContentNotFoundException(relPath);
  }
  await fs.remove(abs, { recursive: true });
}

export async function statAt(fs: ContentFs, root: string, relPath: string): Promise<ContentStat> {
  const abs = await resolveSafe(fs, root, relPath);
  const st = await fs.stat(abs);
  if (st === null) {
    throw new ContentNotFoundException(relPath);
  }
  return {
    path: toRel(root, abs),
    type: st.type === 'dir' ? 'dir' : 'file',
    size: st.size,
    mtime: new Date(st.mtimeMs).toISOString(),
    etag: makeEtag(st.mtimeMs, st.size),
  };
}

export function makeEtag(mtimeMs: number, size: number): string {
  return `"${mtimeMs.toString(16)}-${size.toString(16)}"`;
}
