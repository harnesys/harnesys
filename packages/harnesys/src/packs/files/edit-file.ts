import { createTwoFilesPatch } from 'diff';
import { DEFAULT_PATH_BLOCKLIST } from '../../adapters/actions/constants.ts';
import { fileAccessGateAll, resolveFileTargetAsync } from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import { firstBlockingPattern } from '../../adapters/actions/path-blocklist.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { notFoundError } from './edit-hint.ts';
import { countOccurrences, matchEdit, toLf } from './edit-match.ts';
import { CWD_PATH_HINT } from './path-hint.ts';
import { withResolvedPathLock } from './path-lock.ts';
import { bomPreservingUtf8Decoder } from './utf8-decoder.ts';

interface EditEntry {
  path: string;
  old_string: string;
  new_string: string;
  replace_all?: boolean;
}

interface EditFileInput {
  path?: string;
  old_string?: string;
  new_string?: string;
  replace_all?: boolean;
  edits?: EditEntry[];
}

interface EditFailure {
  path: string;
  error: string;
}

interface EditFileResult {
  path: string;
  replacements: number;
  diff: string;
}

const editPathTargets = (input: unknown): string[] => editTargets(input as EditFileInput);

export function editFileTool(options: FilesOptions = {}): ToolDefinition {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  return tool('edit_file', {
    group: 'files',
    description:
      'Replace text in files granted Write access: one path/old_string/new_string or an edits batch. ' +
      'old_string must match the raw file text; read_file prefixes lines with `N: ` for reference, so strip those prefixes before copying read text into old_string or new_string. ' +
      'Matching is exact first, then tolerates Unicode quote/dash/space variants and trailing whitespace; line endings are preserved per matched region; a leading UTF-8 BOM is preserved. ' +
      'old_string must not be empty and must differ from new_string; pass strings differing only in \\r to change line endings explicitly. ' +
      'Single edits return a unified diff capped at the first changed lines; batches report per-file replacement counts. ' +
      CWD_PATH_HINT,
    operations: ['fs.write'],
    sideEffect: 'write',
    input: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        old_string: { type: 'string' },
        new_string: { type: 'string' },
        replace_all: { type: 'boolean' },
        edits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string' },
              old_string: { type: 'string' },
              new_string: { type: 'string' },
              replace_all: { type: 'boolean' },
            },
            required: ['path', 'old_string', 'new_string'],
          },
        },
      },
    },
    gate: fileAccessGateAll('edit', [editPathTargets]),
    pathTargets: [editPathTargets],
    async execute(input, ctx) {
      const parsed = input as EditFileInput;
      if (parsed.edits !== undefined) {
        if (
          parsed.path !== undefined ||
          parsed.old_string !== undefined ||
          parsed.new_string !== undefined
        ) {
          throw new Error('Provide either path/old_string/new_string or edits, not both');
        }
        return editBatch(parsed.edits, parsed.replace_all, ctx, options, blocklist);
      }
      if (parsed.path === undefined || parsed.old_string === undefined) {
        throw new Error('Provide path and old_string (with new_string), or an edits array');
      }
      const entry: EditEntry = {
        path: parsed.path,
        old_string: parsed.old_string,
        new_string: parsed.new_string ?? '',
        replace_all: parsed.replace_all,
      };
      return editOne(entry, ctx, options, blocklist);
    },
  });
}

function editTargets(parsed: EditFileInput): string[] {
  if (parsed.edits !== undefined) {
    return parsed.edits.map((entry) => entry.path);
  }
  return parsed.path === undefined ? [] : [parsed.path];
}

async function editBatch(
  entries: EditEntry[],
  replaceAll: boolean | undefined,
  ctx: ToolContext,
  options: FilesOptions,
  blocklist: readonly string[],
): Promise<unknown> {
  if (entries.length === 0) {
    throw new Error('edits is empty');
  }
  const results: Array<{ path: string; replacements: number }> = [];
  const failed: EditFailure[] = [];
  for (const entry of entries) {
    try {
      const out = await editOne(
        { ...entry, replace_all: entry.replace_all ?? replaceAll },
        ctx,
        options,
        blocklist,
      );
      results.push({ path: out.path, replacements: out.replacements });
    } catch (error) {
      failed.push({
        path: entry.path,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { applied: results.length, results, failed };
}

async function editOne(
  entry: EditEntry,
  ctx: ToolContext,
  options: FilesOptions,
  blocklist: readonly string[],
): Promise<EditFileResult> {
  if (entry.old_string === entry.new_string) {
    throw new Error('No changes to apply: old_string and new_string are identical.');
  }
  if (entry.old_string === '') {
    throw new Error('old_string must not be empty. Use write_file to create or overwrite a file.');
  }
  return withResolvedPathLock(
    ctx.cwd,
    entry.path,
    () => resolveFileTargetAsync(ctx, entry.path, 'edit', options),
    (absolute) => {
      const blocking = firstBlockingPattern(absolute, blocklist);
      if (blocking) {
        return Promise.reject(new Error(`Path is blocked (${blocking}): ${entry.path}`));
      }
      return applyEdit(absolute, entry);
    },
  );
}
const MAX_DIFF_LINES = 50;

async function applyEdit(absolute: string, parsed: EditEntry): Promise<EditFileResult> {
  const file = Bun.file(absolute);
  if (!(await file.exists())) {
    throw new Error(`File not found: ${parsed.path}`);
  }
  const raw = bomPreservingUtf8Decoder().decode(new Uint8Array(await file.arrayBuffer()));
  const view = toLf(raw);
  const endingsOnly =
    parsed.old_string.replaceAll('\r', '') === parsed.new_string.replaceAll('\r', '');
  let next: string;
  let replacements: number;
  if (endingsOnly) {
    const exactCount = countOccurrences(raw, parsed.old_string);
    if (exactCount === 0) {
      throw new Error(
        notFoundError(view, toLf(parsed.old_string), toLf(parsed.new_string), parsed.path),
      );
    }
    if (exactCount > 1 && !parsed.replace_all) {
      throw new Error(`old_string matched ${exactCount} times; set replace_all or narrow context`);
    }
    next = parsed.replace_all
      ? raw.split(parsed.old_string).join(parsed.new_string)
      : raw.replace(parsed.old_string, parsed.new_string);
    replacements = parsed.replace_all ? exactCount : 1;
  } else {
    const matched = matchEdit(
      raw,
      parsed.old_string,
      parsed.new_string,
      Boolean(parsed.replace_all),
    );
    if (matched === null) {
      throw new Error(
        notFoundError(view, toLf(parsed.old_string), toLf(parsed.new_string), parsed.path),
      );
    }
    next = matched.next;
    replacements = matched.count;
  }
  if (next === raw) {
    throw new Error(`No changes to apply: the edit leaves ${parsed.path} unchanged.`);
  }
  await Bun.write(absolute, next);
  return {
    path: parsed.path,
    replacements,
    diff: capDiff(
      createTwoFilesPatch(parsed.path, parsed.path, toLf(raw), toLf(next), '', ''),
      replacements,
    ),
  };
}

function capDiff(diff: string, replacements: number): string {
  const lines = diff.split('\n');
  if (lines.length <= MAX_DIFF_LINES) {
    return diff;
  }
  const omitted = lines.length - MAX_DIFF_LINES;
  return `${lines.slice(0, MAX_DIFF_LINES).join('\n')}\n... ${omitted} more diff lines omitted (${replacements} replacements applied); re-read the file to verify`;
}
