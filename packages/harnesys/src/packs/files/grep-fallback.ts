import path from 'node:path';
import { clipTextLine } from '../../adapters/actions/clip-line.ts';
import {
  BINARY_PROBE_BYTES,
  DEFAULT_GREP_MAX_CHARS,
  DEFAULT_GREP_MAX_RESULTS,
  DEFAULT_GREP_TIMEOUT_MS,
  MAX_GREP_LINE_CHARS,
} from '../../adapters/actions/constants.ts';
import {
  createSearchFilter,
  isProjectMetaPath,
  type PathFilter,
  sensitivePathKind,
} from '../../adapters/actions/path-blocklist.ts';
import { canonicalizePathAsync } from '../../adapters/actions/path-resolve.ts';
import { walkFiles, yieldToEventLoop } from '../../adapters/actions/walk-files.ts';
import { maskSecretEnvLine, maskSecretFileLine } from '../../application/redact-secrets.ts';
import type { ToolContext } from '../../ports/tools.ts';

export interface GrepHit {
  file: string;
  line: number;
  text: string;
}
export interface GrepInput {
  pattern: string;
  path?: string;
  glob?: string;
  maxResults?: number;
}
export interface GrepOutput {
  pattern: string;
  matches: GrepHit[];
  truncated: boolean;
  errors?: string[];
}
export interface GrepScope {
  workdir: string;
  root: string;
  keep: PathFilter;
}

export function maskLineOf(absolute: string): (line: string) => string {
  const kind = sensitivePathKind(absolute);
  if (kind === undefined) {
    return (line) => line;
  }
  return kind === 'env' ? maskSecretEnvLine : maskSecretFileLine;
}

export function compilePattern(source: string): RegExp {
  try {
    return new RegExp(source);
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'invalid regex');
  }
}

class GrepTimeout extends Error {}
class StopScan extends Error {}
const DEADLINE_CHECK_LINES = 256;

function globFilterOf(glob: string | undefined): ((relative: string) => boolean) | undefined {
  if (glob === undefined || glob.length === 0) {
    return undefined;
  }
  const matcher = new Bun.Glob(glob);
  const basenameOnly = !glob.includes('/');
  return (relative) => {
    if (matcher.match(relative)) {
      return true;
    }
    return basenameOnly && matcher.match(path.posix.basename(relative));
  };
}

export async function scanFallback(
  parsed: GrepInput,
  ctx: ToolContext,
  scope: GrepScope,
  blocklist: readonly string[],
  timeoutMs: number = DEFAULT_GREP_TIMEOUT_MS,
): Promise<GrepOutput> {
  const regex = compilePattern(parsed.pattern);
  const hidden = await createSearchFilter(scope.workdir, blocklist);
  const globFilter = globFilterOf(parsed.glob);
  const limit = parsed.maxResults ?? DEFAULT_GREP_MAX_RESULTS;
  const hits: GrepHit[] = [];
  const budget = { chars: 0 };
  const deadline = Date.now() + timeoutMs;
  let truncated = false;
  let clipped = false;
  let timedOut = false;
  try {
    await walkFiles({
      root: scope.root,
      hidden,
      onFile: async (absolute) => {
        if (Date.now() >= deadline) {
          throw new GrepTimeout();
        }
        const canonical = await canonicalizePathAsync(scope.workdir, absolute);
        if (!scope.keep(canonical)) {
          return;
        }
        const relative = path.relative(scope.workdir, canonical).split(path.sep).join('/');
        if (globFilter !== undefined && !globFilter(relative)) {
          return;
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
          deadline,
        });
        if (outcome.clipped) {
          clipped = true;
        }
        if (outcome.timedOut === true) {
          throw new GrepTimeout();
        }
        if (outcome.stopped) {
          truncated = true;
          throw new StopScan();
        }
      },
    });
  } catch (error) {
    if (error instanceof GrepTimeout) {
      timedOut = true;
    } else if (!(error instanceof StopScan)) {
      throw error;
    }
  }
  if (timedOut && hits.length === 0) {
    throw new Error(
      `grep timed out after ${timeoutMs}ms. Narrow the search with a more specific path or glob.`,
    );
  }
  return {
    pattern: parsed.pattern,
    matches: hits,
    truncated: truncated || clipped || timedOut,
  };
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
  deadline?: number;
}
interface ScanFileOutcome {
  stopped: boolean;
  clipped: boolean;
  timedOut?: boolean;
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
  return await collectHits({
    text,
    file: path.relative(workdir, absolute).split(path.sep).join('/'),
    regex: args.regex,
    hits: args.hits,
    limit: args.limit,
    budget: args.budget,
    mask: maskLineOf(absolute),
    ...(args.deadline === undefined ? {} : { deadline: args.deadline }),
  });
}
interface CollectHitsArgs {
  text: string;
  file: string;
  regex: RegExp;
  hits: GrepHit[];
  limit: number;
  budget: {
    chars: number;
  };
  mask: (line: string) => string;
  deadline?: number;
}

function recordLineHit(input: {
  line: string;
  index: number;
  file: string;
  regex: RegExp;
  hits: GrepHit[];
  budget: {
    chars: number;
  };
  mask: (line: string) => string;
}): boolean {
  const { line, index, file, regex, hits, budget, mask } = input;
  if (line.includes('\0')) {
    return false;
  }
  if (regex.test(line)) {
    const shown = clipTextLine(mask(line), MAX_GREP_LINE_CHARS);
    hits.push({ file, line: index + 1, text: shown.text });
    budget.chars += shown.text.length + file.length + 16;
    regex.lastIndex = 0;
    return shown.clipped;
  }
  regex.lastIndex = 0;
  return false;
}

async function collectHits(args: CollectHitsArgs): Promise<ScanFileOutcome> {
  const { text, file, regex, hits, limit, budget, mask, deadline } = args;
  const lines = text.split('\n');
  let clipped = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (deadline !== undefined && i % DEADLINE_CHECK_LINES === 0 && Date.now() >= deadline) {
      return { stopped: true, clipped, timedOut: true };
    }
    if (i > 0 && i % DEADLINE_CHECK_LINES === 0) {
      await yieldToEventLoop();
    }
    if (hits.length >= limit || budget.chars >= DEFAULT_GREP_MAX_CHARS) {
      return { stopped: true, clipped };
    }
    if (
      recordLineHit({
        line: lines[i] ?? '',
        index: i,
        file,
        regex,
        hits,
        budget,
        mask,
      })
    ) {
      clipped = true;
    }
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
