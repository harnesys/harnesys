import { stat } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_PATH_BLOCKLIST } from '../../adapters/actions/constants.ts';
import {
  fileAccessGate,
  resolveFileTargetAsync,
  scanKeepFilter,
} from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import { createSearchFilter, type PathFilter } from '../../adapters/actions/path-blocklist.ts';
import {
  canonicalizePathAsync,
  resolveWorkdirPathAsync,
} from '../../adapters/actions/path-resolve.ts';
import { walkFiles } from '../../adapters/actions/walk-files.ts';
import type { FileAction } from '../../ports/file-access.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { CWD_PATH_HINT } from './path-hint.ts';

interface GlobInput {
  pattern: string;
  path?: string;
}
const globPath = (input: unknown): string => (input as GlobInput).path ?? '.';

export function globTool(options: FilesOptions = {}): ToolDefinition {
  return tool('glob', {
    group: 'files',
    description:
      'Find files by glob pattern. Scans the workdir, or a single directory under `path` (relative to the workdir, or an absolute path inside an attached source root that file access allows). Matches are returned relative to the workdir. Symlinks are not matched; use list_dir to see them. ' +
      CWD_PATH_HINT,
    operations: ['fs.read'],
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        path: {
          type: 'string',
          description:
            'Directory to scan. Defaults to the workdir. Accepts an absolute source path when file access allows it.',
        },
      },
      required: ['pattern'],
    },
    gate: fileAccessGate('read', globPath),
    pathTargets: [globPath],
    async execute(input, ctx) {
      const parsed = input as GlobInput;
      return {
        pattern: parsed.pattern,
        matches: await globMatches(ctx, parsed.pattern, options, 'read', parsed.path),
      };
    },
  });
}
interface ScanRoots {
  workdir: string;
  root: string;
}
async function scanRoots(
  ctx: ToolContext,
  options: FilesOptions,
  action: FileAction,
  searchPath: string | undefined,
): Promise<ScanRoots> {
  return {
    workdir: await resolveWorkdirPathAsync(ctx.cwd, '.', options.root),
    root: await resolveFileTargetAsync(ctx, searchPath ?? '.', action, options),
  };
}
export async function globMatches(
  ctx: ToolContext,
  pattern: string,
  options: FilesOptions = {},
  action: FileAction = 'read',
  searchPath?: string,
): Promise<string[]> {
  const roots = await scanRoots(ctx, options, action, searchPath);
  return scanGlob(pattern, options, roots, scanKeepFilter(ctx, roots.workdir, roots.root, action));
}
export async function allowedGlobMatches(
  ctx: ToolContext,
  pattern: string,
  options: FilesOptions,
  action: FileAction,
): Promise<string[]> {
  const roots = await scanRoots(ctx, options, action, undefined);
  return scanGlob(pattern, options, roots, scanKeepFilter(ctx, roots.workdir, undefined, action));
}
async function scanGlob(
  pattern: string,
  options: FilesOptions,
  roots: ScanRoots,
  keep: PathFilter,
): Promise<string[]> {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  if ((await existingDirs([roots.root])).length === 0) {
    return [];
  }
  const hidden = await createSearchFilter(roots.workdir, blocklist);
  const matcher = new Bun.Glob(pattern);
  const matches = new Set<string>();
  await walkFiles({
    root: roots.root,
    hidden,
    onFile: async (absolute, relativeToRoot) => {
      if (!matcher.match(relativeToRoot)) {
        return;
      }
      const canonical = await canonicalizePathAsync(roots.workdir, absolute);
      if (!keep(canonical)) {
        return;
      }
      matches.add(path.relative(roots.workdir, canonical).split(path.sep).join('/'));
    },
  });
  return [...matches].sort((a, b) => a.localeCompare(b));
}
async function existingDirs(dirs: string[]): Promise<string[]> {
  const unique = [...new Set(dirs.map((dir) => path.resolve(dir)))];
  const found: string[] = [];
  for (const dir of unique) {
    try {
      if ((await stat(dir)).isDirectory()) {
        found.push(dir);
      }
    } catch {}
  }
  return found;
}
