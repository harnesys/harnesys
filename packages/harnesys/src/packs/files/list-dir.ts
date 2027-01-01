import { lstat, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_LIST_DIR_LIMIT,
  DEFAULT_PATH_BLOCKLIST,
} from '../../adapters/actions/constants.ts';
import { fileAccessGate, resolveFileTargetAsync } from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import { createSearchFilter, type PathFilter } from '../../adapters/actions/path-blocklist.ts';
import { resolveWorkdirPathAsync } from '../../adapters/actions/path-resolve.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { type EntryKind, entryKind } from './entry-kind.ts';
import { CWD_PATH_HINT } from './path-hint.ts';
export interface ListDirEntry {
  name: string;
  type: EntryKind;
  size: number | null;
}
const listDirPath = (input: unknown): string => (input as { path?: string }).path ?? '.';

export function listDirTool(options: FilesOptions = {}): ToolDefinition {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  return tool('list_dir', {
    group: 'files',
    description:
      'List directory entries under the workdir: files with their size, directories (size null), and symlinks (type symlink, never followed or recursed into). ' +
      CWD_PATH_HINT,
    operations: ['fs.read'],
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        depth: { type: 'integer', minimum: 1 },
      },
    },
    gate: fileAccessGate('read', listDirPath),
    pathTargets: [listDirPath],
    async execute(input, ctx) {
      const parsed = input as {
        path?: string;
        depth?: number;
      };
      const relative = (parsed.path ?? '.').replace(/\/+$/, '') || '.';
      const depth = parsed.depth ?? 1;
      const absolute = await resolveFileTargetAsync(ctx, relative, 'read', options);
      const info = await stat(absolute).catch(() => {
        throw new Error(`Directory not found: ${relative}`);
      });
      if (!info.isDirectory()) {
        throw new Error(`Not a directory: ${relative}`);
      }
      const hidden = await createSearchFilter(
        await resolveWorkdirPathAsync(ctx.cwd, '.', options.root),
        blocklist,
      );
      const entries: ListDirEntry[] = [];
      await collect({
        absolute,
        relative: relative === '.' ? '' : relative,
        depth: 1,
        maxDepth: depth,
        out: entries,
        hidden,
      });
      return { path: relative, entries, truncated: entries.length >= DEFAULT_LIST_DIR_LIMIT };
    },
  });
}
interface CollectArgs {
  absolute: string;
  relative: string;
  depth: number;
  maxDepth: number;
  out: ListDirEntry[];
  hidden: PathFilter;
}
async function collect(args: CollectArgs): Promise<void> {
  const { absolute, relative, depth, maxDepth, out, hidden } = args;
  if (out.length >= DEFAULT_LIST_DIR_LIMIT) {
    return;
  }
  const names = await readdir(absolute);
  names.sort((a, b) => a.localeCompare(b));
  for (const name of names) {
    if (out.length >= DEFAULT_LIST_DIR_LIMIT) {
      return;
    }
    const childAbs = path.join(absolute, name);
    if (hidden(childAbs)) {
      continue;
    }
    const childRel = relative.length === 0 ? name : `${relative}/${name}`;
    const info = await lstat(childAbs);
    const type = entryKind(info);
    out.push({ name: childRel, type, size: type === 'dir' ? null : info.size });
    if (type === 'dir' && depth < maxDepth) {
      await collect({
        absolute: childAbs,
        relative: childRel,
        depth: depth + 1,
        maxDepth,
        out,
        hidden,
      });
    }
  }
}
