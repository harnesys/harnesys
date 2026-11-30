import { join } from 'node:path';
import ignore, { type Ignore } from 'ignore';
import type { ContentFs } from '../../domain/content/content-fs.ts';
import type { GitIgnoreLayer } from '../knowledge/knowledge-walk-ignore.ts';

export async function loadIgnoreFile(fs: ContentFs, absPath: string): Promise<Ignore | undefined> {
  const bytes = await fs.readFile(absPath).catch(() => undefined);
  if (bytes === undefined) {
    return undefined;
  }
  return ignore().add(new TextDecoder('utf-8').decode(bytes));
}

export async function loadIgnoreLayer(
  fs: ContentFs,
  absDir: string,
  relDir: string,
): Promise<GitIgnoreLayer | undefined> {
  const ig = await loadIgnoreFile(fs, join(absDir, '.gitignore'));
  return ig === undefined ? undefined : { relDir, ig };
}
