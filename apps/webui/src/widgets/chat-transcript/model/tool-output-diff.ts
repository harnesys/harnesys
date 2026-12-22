import type { DiffDetail, DiffHunk, DiffHunkLine } from '@/shared/lib/tool-code';
import type { BatchDiffDetail, BatchDiffItem } from './tool-detail-types';
import { type JsonObject, str } from './tool-json';
export function isDiffOutput(obj: JsonObject | undefined, raw: string): boolean {
  if (obj && typeof obj.diff === 'string') {
    return true;
  }
  return raw.startsWith('Index:') || raw.startsWith('--- ') || raw.includes('@@ -');
}
export function parseDiffDetail(
  obj: JsonObject | undefined,
  raw: string,
  input: JsonObject | undefined,
): DiffDetail | undefined {
  const diffText = (obj ? str(obj, 'diff') : undefined) ?? (raw.includes('@@ -') ? raw : undefined);
  if (!diffText) {
    return undefined;
  }
  const pathStr =
    (obj ? str(obj, 'path') : undefined) ?? (input ? str(input, 'path') : undefined) ?? '';
  const replacements = obj && typeof obj.replacements === 'number' ? obj.replacements : undefined;
  const { hunks, addedCount, deletedCount } = parseUnifiedDiff(diffText);
  return {
    type: 'diff',
    path: pathStr,
    replacements,
    addedCount,
    deletedCount,
    hunks,
    rawDiff: diffText,
  };
}
export function parseEditBatchDetail(
  outputObj: JsonObject | undefined,
  input: JsonObject | undefined,
): BatchDiffDetail | undefined {
  if (!outputObj || !input || !Array.isArray(outputObj.results)) {
    return undefined;
  }
  const rawEdits = input.edits;
  if (!Array.isArray(rawEdits) || rawEdits.length === 0) {
    return undefined;
  }
  const rawResults = outputObj.results;
  const used = new Set<number>();
  const failed = parseBatchFailures(outputObj.failed);
  const items: BatchDiffItem[] = [];
  for (const rawEdit of rawEdits) {
    const edit = asEditInput(rawEdit);
    if (!edit) {
      continue;
    }
    const resultIndex = rawResults.findIndex(
      (rawResult, index) => !used.has(index) && str(rawResult as JsonObject, 'path') === edit.path,
    );
    if (resultIndex < 0) {
      continue;
    }
    used.add(resultIndex);
    const result = rawResults[resultIndex] as JsonObject;
    const replacements = typeof result.replacements === 'number' ? result.replacements : undefined;
    items.push({
      path: edit.path,
      replacements,
      diff: diffFromStrings(edit.path, edit.oldString, edit.newString, replacements),
    });
  }
  if (items.length === 0 && failed.length === 0) {
    return undefined;
  }
  return { type: 'diff-batch', items, failed };
}
function asEditInput(
  value: unknown,
): { path: string; oldString: string; newString: string } | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const record = value as JsonObject;
  const path = str(record, 'path');
  const oldString = str(record, 'old_string');
  const newString = str(record, 'new_string');
  if (path === undefined || oldString === undefined || newString === undefined) {
    return undefined;
  }
  return { path, oldString, newString };
}
function parseBatchFailures(raw: unknown): { path: string; error: string }[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const failed: { path: string; error: string }[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const record = entry as JsonObject;
    failed.push({
      path: str(record, 'path') ?? 'unknown',
      error: str(record, 'error') ?? 'Edit failed',
    });
  }
  return failed;
}
function diffFromStrings(
  path: string,
  oldText: string,
  newText: string,
  replacements: number | undefined,
): DiffDetail {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  const rows = diffRows(oldLines, newLines);
  const hunk: DiffHunk = {
    header: `@@ -1,${oldLines.length} +1,${newLines.length} @@`,
    lines: rows,
  };
  let addedCount = 0;
  let deletedCount = 0;
  for (const row of rows) {
    if (row.type === 'add') {
      addedCount += 1;
    } else if (row.type === 'del') {
      deletedCount += 1;
    }
  }
  const rawDiff = [
    `--- a/${path}`,
    `+++ b/${path}`,
    hunk.header,
    ...rows.map((row) => `${diffSign(row.type)}${row.text}`),
  ].join('\n');
  return { type: 'diff', path, replacements, addedCount, deletedCount, hunks: [hunk], rawDiff };
}
function diffSign(type: 'add' | 'del' | 'ctx'): string {
  if (type === 'add') {
    return '+';
  }
  return type === 'del' ? '-' : ' ';
}
function diffRows(oldLines: string[], newLines: string[]): DiffHunkLine[] {
  const table = lcsTable(oldLines, newLines);
  if (!table) {
    return [
      ...oldLines.map((text, index) => ({
        type: 'del' as const,
        oldLineNumber: index + 1,
        text,
      })),
      ...newLines.map((text, index) => ({
        type: 'add' as const,
        newLineNumber: index + 1,
        text,
      })),
    ];
  }
  const rows: DiffHunkLine[] = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length && j < newLines.length) {
    const oldText = oldLines[i] ?? '';
    const newText = newLines[j] ?? '';
    if (oldText === newText) {
      rows.push({ type: 'ctx', oldLineNumber: i + 1, newLineNumber: j + 1, text: oldText });
      i += 1;
      j += 1;
    } else if ((table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)) {
      rows.push({ type: 'del', oldLineNumber: i + 1, text: oldText });
      i += 1;
    } else {
      rows.push({ type: 'add', newLineNumber: j + 1, text: newText });
      j += 1;
    }
  }
  for (; i < oldLines.length; i += 1) {
    rows.push({ type: 'del', oldLineNumber: i + 1, text: oldLines[i] ?? '' });
  }
  for (; j < newLines.length; j += 1) {
    rows.push({ type: 'add', newLineNumber: j + 1, text: newLines[j] ?? '' });
  }
  return rows;
}
function lcsTable(oldLines: string[], newLines: string[]): number[][] | undefined {
  if (oldLines.length * newLines.length > 90_000) {
    return undefined;
  }
  const table: number[][] = Array.from({ length: oldLines.length + 1 }, () =>
    Array.from({ length: newLines.length + 1 }, () => 0),
  );
  for (let i = oldLines.length - 1; i >= 0; i -= 1) {
    const row = table[i];
    const nextRow = table[i + 1];
    if (!row || !nextRow) {
      continue;
    }
    for (let j = newLines.length - 1; j >= 0; j -= 1) {
      row[j] =
        oldLines[i] === newLines[j]
          ? (nextRow[j + 1] ?? 0) + 1
          : Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  return table;
}
function parseUnifiedDiff(diffText: string): {
  hunks: DiffHunk[];
  addedCount: number;
  deletedCount: number;
} {
  const lines = diffText.split('\n');
  const hunks: DiffHunk[] = [];
  let currentHunk: DiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;
  let addedCount = 0;
  let deletedCount = 0;
  for (const rawLine of lines) {
    if (rawLine.startsWith('@@ ')) {
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(rawLine);
      if (match) {
        oldLine = Number.parseInt(match[1] ?? '1', 10);
        newLine = Number.parseInt(match[2] ?? '1', 10);
      }
      currentHunk = { header: rawLine, lines: [] };
      hunks.push(currentHunk);
      continue;
    }
    if (!currentHunk) {
      continue;
    }
    if (rawLine.startsWith('+') && !rawLine.startsWith('+++')) {
      addedCount += 1;
      currentHunk.lines.push({
        type: 'add',
        newLineNumber: newLine,
        text: rawLine.slice(1),
      });
      newLine += 1;
    } else if (rawLine.startsWith('-') && !rawLine.startsWith('---')) {
      deletedCount += 1;
      currentHunk.lines.push({
        type: 'del',
        oldLineNumber: oldLine,
        text: rawLine.slice(1),
      });
      oldLine += 1;
    } else if (rawLine.startsWith(' ') || rawLine === '') {
      currentHunk.lines.push({
        type: 'ctx',
        oldLineNumber: oldLine,
        newLineNumber: newLine,
        text: rawLine.startsWith(' ') ? rawLine.slice(1) : rawLine,
      });
      oldLine += 1;
      newLine += 1;
    }
  }
  return { hunks, addedCount, deletedCount };
}
