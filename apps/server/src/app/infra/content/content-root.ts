import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { ContentNotFoundException } from '../../domain/content/content.error.ts';

export function resolveContentRoot(absolutePath: string): string {
  const resolved = resolve(absolutePath);
  if (!existsSync(resolved)) {
    throw new ContentNotFoundException('');
  }
  return realpathSync(resolved);
}
