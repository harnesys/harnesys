import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

export type KnownKind = 'file' | 'dir';

export interface KnownEntry {
  kind: KnownKind;
  mtimeMs?: number;
  size?: number;
}

export class KnownPaths {
  private readonly entries = new Map<string, KnownEntry>();
  private readonly children = new Map<string, Set<string>>();

  get(path: string): KnownEntry | undefined {
    return this.entries.get(path);
  }

  has(path: string): boolean {
    return this.entries.has(path);
  }

  set(path: string, entry: KnownEntry): void {
    this.entries.set(path, entry);
    const parent = parentDir(path);
    let siblings = this.children.get(parent);
    if (!siblings) {
      siblings = new Set();
      this.children.set(parent, siblings);
    }
    siblings.add(path);
  }

  delete(path: string): void {
    this.entries.delete(path);
    this.children.get(parentDir(path))?.delete(path);
  }

  deleteSubtree(path: string): string[] {
    const removed: string[] = [];
    const queue = [path];
    while (queue.length > 0) {
      const current = queue.pop();
      if (current === undefined) {
        break;
      }
      const kids = this.children.get(current);
      if (kids) {
        for (const kid of kids) {
          queue.push(kid);
        }
        this.children.delete(current);
      }
      if (this.entries.delete(current)) {
        removed.push(current);
        this.children.get(parentDir(current))?.delete(current);
      }
    }
    return removed;
  }

  childEntries(dir: string): Array<[string, KnownEntry]> {
    const kids = this.children.get(dir);
    if (!kids) {
      return [];
    }
    const result: Array<[string, KnownEntry]> = [];
    for (const kid of [...kids]) {
      const entry = this.entries.get(kid);
      if (entry) {
        result.push([kid, entry]);
      }
    }
    return result;
  }

  all(): IterableIterator<[string, KnownEntry]> {
    return this.entries.entries();
  }
}

export function parentDir(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash >= 0 ? path.slice(0, slash) : '';
}

export async function scanKnownPaths(dirPath: string, skipDirs: Set<string>): Promise<KnownPaths> {
  const known = new KnownPaths();
  await walk(dirPath, '', known, skipDirs);
  return known;
}

async function walk(
  dir: string,
  rel: string,
  known: KnownPaths,
  skipDirs: Set<string>,
): Promise<void> {
  let items: Dirent[] = [];
  try {
    items = (await readdir(dir, {
      withFileTypes: true,
      encoding: 'utf8',
    })) as Dirent[];
  } catch {
    return;
  }
  const subdirs: string[] = [];
  await Promise.all(
    items.map(async (item) => {
      const name = String(item.name);
      if (skipDirs.has(name)) {
        return;
      }
      const relPath = rel ? `${rel}/${name}` : name;
      if (item.isDirectory()) {
        known.set(relPath, { kind: 'dir' });
        subdirs.push(name);
        return;
      }
      const fileStat = await stat(join(dir, name)).catch(() => null);
      known.set(relPath, {
        kind: 'file',
        ...(fileStat ? { mtimeMs: fileStat.mtimeMs, size: fileStat.size } : {}),
      });
    }),
  );
  for (const name of subdirs) {
    const relPath = rel ? `${rel}/${name}` : name;
    await walk(join(dir, name), relPath, known, skipDirs);
  }
}
