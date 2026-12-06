import type { Stats } from 'node:fs';

export type EntryKind = 'file' | 'dir' | 'symlink';

export function entryKind(info: Stats): EntryKind {
  if (info.isSymbolicLink()) {
    return 'symlink';
  }
  if (info.isDirectory()) {
    return 'dir';
  }
  return 'file';
}
