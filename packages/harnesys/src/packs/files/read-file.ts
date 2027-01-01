import { stat } from 'node:fs/promises';
import { clipTextLine } from '../../adapters/actions/clip-line.ts';
import {
  BINARY_PROBE_BYTES,
  DEFAULT_MAX_READ_CHARS,
  DEFAULT_READ_LIMIT,
  HARD_PATH_BLOCKLIST,
  MAX_READ_LINE_CHARS,
  MAX_READ_LINES,
} from '../../adapters/actions/constants.ts';
import { yieldToEventLoop } from '../../adapters/actions/event-loop.ts';
import { fileAccessGate, resolveFileTargetAsync } from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import {
  firstBlockingPattern,
  type SensitivePathKind,
  sensitivePathKind,
} from '../../adapters/actions/path-blocklist.ts';
import { maskSecretEnvLine, maskSecretFileLine } from '../../application/redact-secrets.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { CWD_PATH_HINT } from './path-hint.ts';
import { bomPreservingUtf8Decoder } from './utf8-decoder.ts';
export interface ReadFileOutput {
  content: string;
  totalLines: number;
  truncated: boolean;
}
const readPath = (input: unknown): string | undefined => (input as { path?: string }).path;

export function readFileTool(options: FilesOptions = {}): ToolDefinition {
  const blocklist = options.blocklist ?? HARD_PATH_BLOCKLIST;
  return tool('read_file', {
    group: 'files',
    description: `Read a text file with numbered lines. Each line is prefixed as \`N: <text>\`; the prefix is for reference only, not part of the file content, so strip it before passing text to edit_file or write_file. Omitting offset/limit returns the whole file when it fits, otherwise the first ${DEFAULT_READ_LIMIT} lines. offset is the 1-based start line; limit is the max lines (capped at ${MAX_READ_LINES}); offset past the end of a non-empty file is an error. Secret files (.env*, private keys, credential files) need the user's approval before the first read and are returned with secret values masked as [REDACTED]. Lines longer than ${MAX_READ_LINE_CHARS} chars end with a "… (line clipped)" marker and truncated is true; a trailing \\r of CRLF lines is not shown. A leading UTF-8 BOM is kept as part of line 1. If truncated is true, more content remains. ${CWD_PATH_HINT}`,
    operations: ['fs.read'],
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        offset: { type: 'integer', minimum: 1 },
        limit: { type: 'integer', minimum: 1 },
      },
      required: ['path'],
    },
    gate: fileAccessGate('read', readPath),
    pathTargets: [readPath],
    async execute(input, ctx) {
      const parsed = input as {
        path: string;
        offset?: number;
        limit?: number;
      };
      const absolute = await resolveFileTargetAsync(ctx, parsed.path, 'read', options);
      const blocking = firstBlockingPattern(absolute, blocklist);
      if (blocking) {
        throw new Error(`Path is blocked (${blocking}): ${parsed.path}`);
      }
      const info = await stat(absolute).catch(() => {
        throw new Error(`File not found: ${parsed.path}`);
      });
      if (info.isDirectory()) {
        throw new Error(`Is a directory: ${parsed.path}. Use list_dir to list its entries.`);
      }
      if (!info.isFile()) {
        throw new Error(`Not a regular file: ${parsed.path}`);
      }
      const file = Bun.file(absolute);
      if (await isBinaryFile(file)) {
        throw new Error(`Binary file: ${parsed.path}`);
      }
      const offset = parsed.offset ?? 1;
      const limit = Math.min(parsed.limit ?? DEFAULT_READ_LIMIT, MAX_READ_LINES);
      const output = await collectWindow(
        maskSensitiveLines(iterateLines(file), sensitivePathKind(absolute)),
        offset,
        limit,
      );
      if (offset > output.totalLines && output.totalLines > 0) {
        throw new Error(
          `offset ${offset} is past the end of the file: ${parsed.path} has ${output.totalLines} lines`,
        );
      }
      return output;
    },
  });
}
interface WindowState {
  kept: string[];
  chars: number;
  full: boolean;
}

function appendLine(state: WindowState, numbered: string, maxChars: number): void {
  const extra = state.kept.length === 0 ? numbered.length : numbered.length + 1;
  if (state.chars + extra > maxChars) {
    if (state.kept.length === 0) {
      state.kept.push(numbered.slice(0, maxChars));
    }
    state.full = true;
    return;
  }
  state.kept.push(numbered);
  state.chars += extra;
}

export async function collectWindow(
  lines: AsyncIterable<string> | Iterable<string>,
  offset: number,
  limit: number,
  maxChars = DEFAULT_MAX_READ_CHARS,
): Promise<ReadFileOutput> {
  const state: WindowState = { kept: [], chars: 0, full: false };
  let totalLines = 0;
  let clippedLine = false;
  for await (const line of lines) {
    if (totalLines > 0 && totalLines % 512 === 0) {
      await yieldToEventLoop();
    }
    totalLines += 1;
    if (state.full || totalLines < offset) {
      continue;
    }
    if (state.kept.length >= limit) {
      state.full = true;
      continue;
    }
    const shown = clipTextLine(line, MAX_READ_LINE_CHARS);
    if (shown.clipped) {
      clippedLine = true;
    }
    appendLine(state, `${totalLines}: ${shown.text}`, maxChars);
  }
  return {
    content: state.kept.join('\n'),
    totalLines,
    truncated: state.full || clippedLine,
  };
}
async function* maskSensitiveLines(
  lines: AsyncIterable<string>,
  kind: SensitivePathKind | undefined,
): AsyncGenerator<string> {
  if (kind === undefined) {
    yield* lines;
    return;
  }
  for await (const line of lines) {
    yield kind === 'env' ? maskSecretEnvLine(line) : maskSecretFileLine(line);
  }
}
async function* iterateLines(file: Bun.BunFile): AsyncGenerator<string> {
  const reader = file.stream().getReader();
  const decoder = bomPreservingUtf8Decoder();
  let pending = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      pending += decoder.decode(chunk.value, { stream: true });
      const parts = pending.split('\n');
      pending = parts.pop() ?? '';
      for (const part of parts) {
        yield part;
      }
    }
    pending += decoder.decode();
    if (pending.length > 0) {
      yield pending;
    }
  } finally {
    reader.releaseLock();
  }
}
async function isBinaryFile(file: Bun.BunFile): Promise<boolean> {
  const probe = new Uint8Array(await file.slice(0, BINARY_PROBE_BYTES).arrayBuffer());
  for (let i = 0; i < probe.byteLength; i += 1) {
    if (probe[i] === 0) {
      return true;
    }
  }
  return false;
}
