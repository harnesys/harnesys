import { basename } from 'node:path';
import { MAX_DOWNLOAD_BYTES } from '@harnesys/contracts';
import {
  ContentDownloadUnsupportedException,
  ContentNotFoundException,
  ContentTooLargeException,
} from '../../domain/content/content.error.ts';
import type { ContentFs } from '../../domain/content/content-fs.ts';
import type { ContentDownload } from '../../domain/content/org-content.port.ts';
import { resolveSafe } from './content-path.ts';

export type ZipDirectory = (root: string, relPath: string) => Promise<ContentDownload>;

export async function downloadAt(
  fs: ContentFs,
  root: string,
  relPath: string,
  zipDirectory?: ZipDirectory,
): Promise<ContentDownload> {
  const abs = await resolveSafe(fs, root, relPath);
  const st = await fs.stat(abs);
  if (st === null) {
    throw new ContentNotFoundException(relPath);
  }
  if (st.type === 'dir') {
    if (zipDirectory === undefined) {
      throw new ContentDownloadUnsupportedException(relPath);
    }
    return await zipDirectory(root, relPath);
  }
  if (st.size > MAX_DOWNLOAD_BYTES) {
    throw new ContentTooLargeException(st.size, MAX_DOWNLOAD_BYTES);
  }
  return { name: basename(abs), bytes: await fs.readFile(abs) };
}
