import { existsSync } from 'node:fs';
import path from 'node:path';
import { clipTextLine } from '../../adapters/actions/clip-line.ts';
import {
  BINARY_PROBE_BYTES,
  DEFAULT_GREP_MAX_CHARS,
  DEFAULT_GREP_MAX_RESULTS,
  DEFAULT_GREP_TIMEOUT_MS,
  DEFAULT_PATH_BLOCKLIST,
  MAX_GREP_LINE_CHARS,
} from '../../adapters/actions/constants.ts';
import {
  fileAccessGate,
  resolveFileTarget,
  scanKeepFilter,
} from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import {
  createSearchFilter,
  isProjectMetaPath,
  type PathFilter,
  sensitivePathKind,
} from '../../adapters/actions/path-blocklist.ts';
import { canonicalizePath, resolveWorkdirPath } from '../../adapters/actions/path-resolve.ts';
import { resolveRipgrep, runRipgrep } from '../../adapters/actions/ripgrep.ts';
import { maskSecretEnvLine, maskSecretFileLine } from '../../application/redact-secrets.ts';
import { PROJECT_META_DIR } from '../../constants.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
export interface GrepHit {
  file: string;
  line: number;
  text: string;
}
interface GrepInput {
  pattern: string;
  path?: string;
  glob?: string;
  maxResults?: number;
}
interface GrepOutput {
  pattern: string;
  matches: GrepHit[];
  truncated: boolean;
  errors?: string[];
}
interface GrepScope {
  workdir: string;
  root: string;
  keep: PathFilter;
}
export function grepTool(options: FilesOptions = {}): ToolDefinition {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  return tool('grep', {
    group: 'files',
    description:
      'Search file contents with a regular expression. Respects .gitignore and the path blocklist; hidden files are included. Returns up to maxResults matches as {file, line, text}; lines longer than 2000 chars are clipped with a "… (line clipped)" marker; files that cannot be read (e.g. permission denied) are skipped and reported in errors. truncated: true means more matches exist or a matched line was clipped — narrow the search with path or glob.',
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
    gate: fileAccessGate('read', (input) => (input as GrepInput).path ?? '.'),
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
  const workdir = resolveWorkdirPath(ctx.cwd, '.', options.root);
  const root = resolveFileTarget(ctx, parsed.path ?? '.', 'read', options);
  if (!existsSync(root)) {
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
  const matches = run.rows.flatMap((row) => {
    const canonical = canonicalizePath(scope.workdir, path.resolve(scope.workdir, row.file));
    if (!scope.keep(canonical)) {
      return [];
    }
    return [toHit(row, scope.workdir)];
  });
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
function maskLineOf(absolute: string): (line: string) => string {
  const kind = sensitivePathKind(absolute);
  if (kind === undefined) {
    return (line) => line;
  }
  return kind === 'env' ? maskSecretEnvLine : maskSecretFileLine;
}
function compilePattern(source: string): RegExp {
  try {
    return new RegExp(source);
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'invalid regex');
  }
}
async function scanFallback(
  parsed: GrepInput,
  ctx: ToolContext,
  scope: GrepScope,
  blocklist: readonly string[],
): Promise<GrepOutput> {
  const regex = compilePattern(parsed.pattern);
  const hidden = await createSearchFilter(scope.workdir, blocklist);
  const limit = parsed.maxResults ?? DEFAULT_GREP_MAX_RESULTS;
  const hits: GrepHit[] = [];
  const budget = { chars: 0 };
  let truncated = false;
  let clipped = false;
  for await (const match of new Bun.Glob(parsed.glob ?? '**/*').scan({
    cwd: scope.root,
    onlyFiles: true,
    dot: true,
  })) {
    const absolute = path.resolve(scope.root, match);
    if (!scope.keep(canonicalizePath(scope.workdir, absolute))) {
      continue;
    }
    const outcome = await scanFile({
      absolute,
      workdir: scope.workdir,
      regex,
      hits,
      limit,
      budget,
      signal: ctx.signal,
      hidden,
    });
    if (outcome.clipped) {
      clipped = true;
    }
    if (outcome.stopped) {
      truncated = true;
      break;
    }
  }
  return { pattern: parsed.pattern, matches: hits, truncated: truncated || clipped };
}
interface ScanFileArgs {
  absolute: string;
  workdir: string;
  regex: RegExp;
  hits: GrepHit[];
  limit: number;
  budget: {
    chars: number;
  };
  signal: AbortSignal | undefined;
  hidden: PathFilter;
}
interface ScanFileOutcome {
  stopped: boolean;
  clipped: boolean;
}

async function scanFile(args: ScanFileArgs): Promise<ScanFileOutcome> {
  const { absolute, workdir, signal, hidden } = args;
  if (signal?.aborted) {
    throw new Error('grep aborted');
  }
  if (isProjectMetaPath(workdir, absolute) || hidden(absolute)) {
    return { stopped: false, clipped: false };
  }
  if (await isBinaryFile(absolute)) {
    return { stopped: false, clipped: false };
  }
  const text = await Bun.file(absolute)
    .text()
    .catch(() => undefined);
  if (text === undefined) {
    return { stopped: false, clipped: false };
  }
  return collectHits({
    text,
    file: path.relative(workdir, absolute).split(path.sep).join('/'),
    regex: args.regex,
    hits: args.hits,
    limit: args.limit,
    budget: args.budget,
    mask: maskLineOf(absolute),
  });
}
function collectHits(args: {
  text: string;
  file: string;
  regex: RegExp;
  hits: GrepHit[];
  limit: number;
  budget: {
    chars: number;
  };
  mask: (line: string) => string;
}): ScanFileOutcome {
  const { text, file, regex, hits, limit, budget, mask } = args;
  const lines = text.split('\n');
  let clipped = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (hits.length >= limit || budget.chars >= DEFAULT_GREP_MAX_CHARS) {
      return { stopped: true, clipped };
    }
    const line = lines[i] ?? '';
    if (line.includes('\0')) {
      continue;
    }
    if (regex.test(line)) {
      const shown = clipTextLine(mask(line), MAX_GREP_LINE_CHARS);
      if (shown.clipped) {
        clipped = true;
      }
      hits.push({ file, line: i + 1, text: shown.text });
      budget.chars += shown.text.length + file.length + 16;
    }
    regex.lastIndex = 0;
  }
  return { stopped: false, clipped };
}
async function isBinaryFile(absolute: string): Promise<boolean> {
  const probe = new Uint8Array(
    await Bun.file(absolute).slice(0, BINARY_PROBE_BYTES).arrayBuffer().catch(makeEmptyBuffer),
  );
  for (let i = 0; i < probe.byteLength; i += 1) {
    if (probe[i] === 0) {
      return true;
    }
  }
  return false;
}
function makeEmptyBuffer(): ArrayBuffer {
  return new ArrayBuffer(0);
}
