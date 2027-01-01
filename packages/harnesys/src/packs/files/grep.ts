import { stat } from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_GREP_MAX_RESULTS,
  DEFAULT_GREP_TIMEOUT_MS,
  DEFAULT_PATH_BLOCKLIST,
} from '../../adapters/actions/constants.ts';
import {
  fileAccessGate,
  resolveFileTargetAsync,
  scanKeepFilter,
} from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import {
  canonicalizePathAsync,
  resolveWorkdirPathAsync,
} from '../../adapters/actions/path-resolve.ts';
import { resolveRipgrep, runRipgrep } from '../../adapters/actions/ripgrep.ts';
import { PROJECT_META_DIR } from '../../constants.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import {
  compilePattern,
  type GrepHit,
  type GrepInput,
  type GrepOutput,
  type GrepScope,
  maskLineOf,
  scanFallback,
} from './grep-fallback.ts';
import { CWD_PATH_HINT } from './path-hint.ts';

export type { GrepHit } from './grep-fallback.ts';
export { scanFallback } from './grep-fallback.ts';

const grepPath = (input: unknown): string => (input as GrepInput).path ?? '.';

export function grepTool(options: FilesOptions = {}): ToolDefinition {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  return tool('grep', {
    group: 'files',
    description:
      'Search file contents with a regular expression. Respects .gitignore and the path blocklist; hidden files are included. Returns up to maxResults matches as {file, line, text}; lines longer than 2000 chars are clipped with a "… (line clipped)" marker; files that cannot be read (e.g. permission denied) are skipped and reported in errors. truncated: true means more matches exist or a matched line was clipped — narrow the search with path or glob. ' +
      CWD_PATH_HINT,
    operations: ['fs.read'],
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        path: { type: 'string' },
        glob: { type: 'string' },
        maxResults: { type: 'integer', minimum: 1 },
      },
      required: ['pattern'],
    },
    gate: fileAccessGate('read', grepPath),
    pathTargets: [grepPath],
    execute: (input, ctx) => grep(input as GrepInput, ctx, options, blocklist),
  });
}
async function grep(
  parsed: GrepInput,
  ctx: ToolContext,
  options: FilesOptions,
  blocklist: readonly string[],
): Promise<GrepOutput> {
  compilePattern(parsed.pattern);
  const workdir = await resolveWorkdirPathAsync(ctx.cwd, '.', options.root);
  const root = await resolveFileTargetAsync(ctx, parsed.path ?? '.', 'read', options);
  const rootInfo = await stat(root).catch(() => undefined);
  if (rootInfo === undefined) {
    throw new Error(`Path not found: ${parsed.path ?? '.'}`);
  }
  const scope: GrepScope = {
    workdir,
    root,
    keep: scanKeepFilter(ctx, workdir, root, 'read'),
  };
  const rg = await resolveRipgrep(ctx.env);
  if (rg !== null) {
    try {
      return await runRipgrepEngine(parsed, ctx, scope, blocklist);
    } catch (error) {
      if (!isSpawnMissingError(error)) {
        throw error;
      }
    }
  }
  return scanFallback(parsed, ctx, scope, blocklist);
}
function isSpawnMissingError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT' &&
    error.message.includes('posix_spawn')
  );
}
async function runRipgrepEngine(
  parsed: GrepInput,
  ctx: ToolContext,
  scope: GrepScope,
  blocklist: readonly string[],
): Promise<GrepOutput> {
  const args = [
    '--json',
    '--no-config',
    '--hidden',
    ...(parsed.glob === undefined || parsed.glob.length === 0 ? [] : [`--glob=${parsed.glob}`]),
    `--glob=!${PROJECT_META_DIR}/**`,
    ...blocklist.flatMap((entry) => {
      const trimmed = entry.trim();
      return trimmed.length === 0 ? [] : [`--glob=!${trimmed}`];
    }),
    '--',
    parsed.pattern,
    scope.root,
  ];
  const run = await runRipgrep(args, {
    cwd: scope.workdir,
    env: ctx.env,
    limit: parsed.maxResults ?? DEFAULT_GREP_MAX_RESULTS,
    timeoutMs: DEFAULT_GREP_TIMEOUT_MS,
    signal: ctx.signal,
  });
  if (run.timedOut && run.rows.length === 0) {
    throw new Error(
      `grep timed out after ${DEFAULT_GREP_TIMEOUT_MS}ms. Narrow the search with a more specific path or glob.`,
    );
  }
  const canonicalByFile = new Map<string, string>();
  const matches: GrepHit[] = [];
  for (const row of run.rows) {
    const absolute = path.resolve(scope.workdir, row.file);
    let canonical = canonicalByFile.get(absolute);
    if (canonical === undefined) {
      canonical = await canonicalizePathAsync(scope.workdir, absolute);
      canonicalByFile.set(absolute, canonical);
    }
    if (!scope.keep(canonical)) {
      continue;
    }
    matches.push(toHit(row, scope.workdir));
  }
  const linesClipped = run.rows.some((row) => row.clipped === true);
  return {
    pattern: parsed.pattern,
    matches,
    truncated: run.truncated || linesClipped || matches.length < run.rows.length,
    ...(run.failedReason === undefined ? {} : { errors: [run.failedReason] }),
  };
}
function toHit(
  row: {
    file: string;
    line: number;
    text: string;
  },
  workdir: string,
): GrepHit {
  const absolute = path.resolve(workdir, row.file);
  return {
    file: path.relative(workdir, absolute).split(path.sep).join('/'),
    line: row.line,
    text: maskLineOf(absolute)(row.text),
  };
}
