import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { MAX_DOWNLOAD_BYTES } from '@harnesys/contracts';
import {
  ContentAlreadyExistsException,
  ContentNotFoundException,
  ContentPathEscapeException,
  ContentTooLargeException,
} from '../../domain/content/content.error.ts';
import type { ContentFs } from '../../domain/content/content-fs.ts';
import type { ContentDownload } from '../../domain/content/org-content.port.ts';
import { copyTree } from './content-copy.ts';
import { resolveSafe } from './content-path.ts';

export async function revealContent(fs: ContentFs, root: string, relPath: string): Promise<void> {
  const abs = await resolveSafe(fs, root, relPath);
  if ((await fs.stat(abs)) === null) {
    throw new ContentNotFoundException(relPath);
  }
  if (process.platform === 'darwin') {
    spawn('open', ['-R', abs], { stdio: 'ignore', detached: true }).unref();
    return;
  }
  spawn('xdg-open', [dirname(abs)], { stdio: 'ignore', detached: true }).unref();
}

export interface ImportContentOptions {
  allowedSourceRoot?: string;
  assertSourceAllowed?: (canonicalFromAbs: string) => Promise<void> | void;
}

export async function importContent(
  fs: ContentFs,
  root: string,
  fromAbs: string,
  toRel: string,
  options?: ImportContentOptions,
): Promise<void> {
  if (!toRel || toRel === '.') {
    throw new ContentPathEscapeException('cannot import into source root');
  }
  if (!isAbsolute(fromAbs) || fromAbs.includes('\0')) {
    throw new ContentPathEscapeException('fromAbs must be an absolute path');
  }
  const toAbs = await resolveSafe(fs, root, toRel);
  const fromStat = await fs.stat(fromAbs);
  if (fromStat === null) {
    throw new ContentNotFoundException(fromAbs);
  }
  let fromReal: string;
  let rootReal: string;
  try {
    fromReal = await fs.realpath(fromAbs);
    rootReal = await fs.realpath(root);
  } catch {
    throw new ContentPathEscapeException('unable to resolve real path for import');
  }
  if (options?.assertSourceAllowed !== undefined) {
    await options.assertSourceAllowed(fromReal);
  }
  const fromPrefix = fromReal.endsWith(sep) ? fromReal : `${fromReal}${sep}`;
  if (toAbs === fromReal || toAbs.startsWith(fromPrefix)) {
    throw new ContentPathEscapeException('cannot import a directory into itself');
  }
  if ((await fs.stat(toAbs)) !== null) {
    throw new ContentAlreadyExistsException(toRel);
  }
  await fs.mkdir(dirname(toAbs), { recursive: true, mode: 0o700 });
  try {
    await copyTree(fs, fromReal, toAbs, {
      allowedSourceRoot: options?.allowedSourceRoot ?? fromReal,
      destRoot: rootReal,
    });
  } catch (err) {
    await fs.remove(toAbs, { recursive: true }).catch(() => undefined);
    throw err;
  }
}

export async function downloadLocalDirectory(
  fs: ContentFs,
  root: string,
  relPath: string,
): Promise<ContentDownload> {
  const abs = await resolveSafe(fs, root, relPath);
  const st = await fs.stat(abs);
  if (st === null) {
    throw new ContentNotFoundException(relPath);
  }
  if (st.type !== 'dir') {
    throw new ContentPathEscapeException('download path is not a directory');
  }
  const name = basename(abs);
  return { name: `${name}.zip`, bytes: await zipDirectory(abs, name) };
}

async function zipDirectory(abs: string, name: string): Promise<Uint8Array> {
  const workDir = await mkdtemp(join(tmpdir(), 'harnesys-zip-'));
  const archivePath = join(workDir, 'archive.zip');
  try {
    await new Promise<void>((resolvePromise, reject) => {
      execFile('zip', ['-rqy', archivePath, '--', name], { cwd: dirname(abs) }, (error) => {
        if (error) {
          reject(new ContentTooLargeException(0, MAX_DOWNLOAD_BYTES));
          return;
        }
        resolvePromise();
      });
    });
    const info = await stat(archivePath);
    if (info.size > MAX_DOWNLOAD_BYTES) {
      throw new ContentTooLargeException(info.size, MAX_DOWNLOAD_BYTES);
    }
    return new Uint8Array(await readFile(archivePath));
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
