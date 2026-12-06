import { statSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_PATH_BLOCKLIST } from '../../adapters/actions/constants.ts';
import {
  fileAccessGate,
  resolveFileTarget,
  scanKeepFilter,
} from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import { createSearchFilter, type PathFilter } from '../../adapters/actions/path-blocklist.ts';
import { canonicalizePath, resolveWorkdirPath } from '../../adapters/actions/path-resolve.ts';
import type { FileAction } from '../../ports/file-access.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';

interface GlobInput {
  pattern: string;
  path?: string;
}
export function globTool(options: FilesOptions = {}): ToolDefinition {
  return tool('glob', {
    group: 'files',
    description:
      'Find files by glob pattern. Scans the workdir, or a single directory under `path` (relative to the workdir, or an absolute path inside an attached source root that file access allows). Matches are returned relative to the workdir. Symlinks are not matched; use list_dir to see them.',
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
    gate: fileAccessGate('read', (input) => (input as GlobInput).path ?? '.'),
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
function scanRoots(
  ctx: ToolContext,
  options: FilesOptions,
  action: FileAction,
  searchPath: string | undefined,
): ScanRoots {
  return {
    workdir: resolveWorkdirPath(ctx.cwd, '.', options.root),
    root: resolveFileTarget(ctx, searchPath ?? '.', action, options),
  };
}
export async function globMatches(
  ctx: ToolContext,
  pattern: string,
  options: FilesOptions = {},
  action: FileAction = 'read',
  searchPath?: string,
): Promise<string[]> {
  const roots = scanRoots(ctx, options, action, searchPath);
  return scanGlob(pattern, options, roots, scanKeepFilter(ctx, roots.workdir, roots.root, action));
}
export async function allowedGlobMatches(
  ctx: ToolContext,
  pattern: string,
  options: FilesOptions,
  action: FileAction,
): Promise<string[]> {
  const roots = scanRoots(ctx, options, action, undefined);
  return scanGlob(pattern, options, roots, scanKeepFilter(ctx, roots.workdir, undefined, action));
}
async function scanGlob(
  pattern: string,
  options: FilesOptions,
  roots: ScanRoots,
  keep: PathFilter,
): Promise<string[]> {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  const scanDirs = existingDirs([roots.root]);
  const hidden = await createSearchFilter(roots.workdir, blocklist);
  const matches: string[] = [];
  for (const dir of scanDirs) {
    matches.push(...(await scanDir(dir, pattern, roots.workdir, hidden, keep)));
  }
  return [...new Set(matches)].sort((a, b) => a.localeCompare(b));
}
async function scanDir(
  dir: string,
  pattern: string,
  workdir: string,
  hidden: (absolute: string) => boolean,
  keep: (canonical: string) => boolean,
): Promise<string[]> {
  const out: string[] = [];
  try {
    for await (const match of new Bun.Glob(pattern).scan({
      cwd: dir,
      onlyFiles: true,
      dot: true,
    })) {
      const absolute = path.resolve(dir, match);
      if (hidden(absolute)) {
        continue;
      }
      const canonical = canonicalizePath(workdir, absolute);
      if (!keep(canonical)) {
        continue;
      }
      out.push(path.relative(workdir, canonical).split(path.sep).join('/'));
    }
  } catch (error) {
    throw new Error(`glob scan failed for "${pattern}" in ${dir}: ${String(error)}`);
  }
  return out;
}
function existingDirs(dirs: string[]): string[] {
  return [...new Set(dirs.map((dir) => path.resolve(dir)))].filter((dir) => {
    try {
      return statSync(dir).isDirectory();
    } catch {
      return false;
    }
  });
}
