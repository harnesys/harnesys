import { isAbsolute, relative, resolve, sep } from 'node:path';
import { ContentPathEscapeException } from '../../domain/content/content.error.ts';
import type { ContentFs } from '../../domain/content/content-fs.ts';

export async function resolveSafe(fs: ContentFs, root: string, relPath: string): Promise<string> {
  const rootResolved = resolve(root);
  const rootReal = await realOrSelf(fs, rootResolved);
  const raw = relPath.replaceAll('\\', '/');
  if (raw.includes('\0')) {
    throw new ContentPathEscapeException('null byte in path');
  }
  if (raw !== '' && (isAbsolute(raw) || /^[A-Za-z]:/.test(raw))) {
    throw new ContentPathEscapeException('absolute path rejected');
  }
  const segments = raw.split('/').filter((part) => part !== '' && part !== '.');
  for (const segment of segments) {
    if (segment === '..') {
      throw new ContentPathEscapeException('parent segment rejected');
    }
  }
  const joined = resolve(rootReal, ...segments);
  assertUnderRoot(rootReal, joined);

  let cursor = rootReal;
  for (const segment of segments) {
    cursor = resolve(cursor, segment);
    if ((await fs.stat(cursor)) === null) {
      break;
    }
    const link = await fs.lstat(cursor);
    if (link?.type === 'symlink') {
      assertUnderRoot(rootReal, await realOrSelf(fs, cursor));
    }
  }
  if ((await fs.stat(joined)) !== null) {
    assertUnderRoot(rootReal, await realOrSelf(fs, joined));
  }
  return joined;
}

export function toRel(root: string, abs: string): string {
  const rel = relative(root, abs);
  return rel.split(sep).join('/');
}

function rootPrefix(root: string): string {
  return root.endsWith(sep) ? root : `${root}${sep}`;
}

function assertUnderRoot(root: string, candidate: string): void {
  if (candidate === root) {
    return;
  }
  if (!candidate.startsWith(rootPrefix(root))) {
    throw new ContentPathEscapeException('path escapes source root');
  }
}

async function realOrSelf(fs: ContentFs, path: string): Promise<string> {
  if ((await fs.stat(path)) === null) {
    return path;
  }
  try {
    return await fs.realpath(path);
  } catch {
    throw new ContentPathEscapeException('unable to resolve real path');
  }
}
