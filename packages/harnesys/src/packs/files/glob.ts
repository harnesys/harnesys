import { statSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_PATH_BLOCKLIST } from '../../adapters/actions/constants.ts';
import { fileAccessAllows, resolveFileTarget } from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import { createSearchFilter } from '../../adapters/actions/path-blocklist.ts';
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
      'Find files by glob pattern. Scans the workdir, or a single directory under `path` (relative to the workdir, or an absolute path inside an attached source root that file access allows). Matches are returned relative to the workdir.',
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
    async execute(input, ctx) {
      const parsed = input as GlobInput;
      return {
        pattern: parsed.pattern,
        matches: await globMatches(ctx, parsed.pattern, options, 'read', parsed.path),
      };
    },
  });
}
export async function globMatches(
  ctx: ToolContext,
  pattern: string,
  options: FilesOptions = {},
  action: FileAction = 'read',
  searchPath?: string,
): Promise<string[]> {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  const workdir = resolveWorkdirPath(ctx.cwd, '.', options.root);
  const root = resolveFileTarget(ctx, searchPath ?? '.', action, options);
  const scanDirs = existingDirs([root]);
  const hidden = await createSearchFilter(workdir, blocklist);
  const keep = keepFilter(ctx, workdir, action);
  const matches: string[] = [];
  for (const dir of scanDirs) {
    matches.push(...(await scanDir(dir, pattern, workdir, hidden, keep)));
  }
  return [...new Set(matches)].sort((a, b) => a.localeCompare(b));
}
function keepFilter(
  ctx: ToolContext,
  workdir: string,
  action: FileAction,
): (canonical: string) => boolean {
  if (ctx.fileAccess) {
    return (canonical) => fileAccessAllows(ctx, canonical, action);
  }
  return (canonical) => {
    try {
      resolveWorkdirPath(workdir, canonical);
      return true;
    } catch {
      return false;
    }
  };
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
