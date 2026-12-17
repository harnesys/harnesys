const DIFF_CONTEXT_LINES = 3;
const MAX_LCS_CELLS = 4_000_000;

type DiffOpKind = 'equal' | 'delete' | 'insert';

interface DiffOp {
  kind: DiffOpKind;
  line: string;
}

function lineAt(lines: readonly string[], index: number): string {
  return lines[index] ?? '';
}

function cellAt(table: Uint32Array, index: number): number {
  return table[index] ?? 0;
}

function splitLines(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n');
  if (normalized.length === 0) {
    return [];
  }
  const lines = normalized.split('\n');
  if (lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function buildLcsTable(oldLines: readonly string[], newLines: readonly string[]): Uint32Array {
  const rows = oldLines.length;
  const cols = newLines.length;
  const table = new Uint32Array((rows + 1) * (cols + 1));
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      const index = i * (cols + 1) + j;
      if (oldLines[i] === newLines[j]) {
        table[index] = 1 + cellAt(table, (i + 1) * (cols + 1) + (j + 1));
      } else {
        const down = cellAt(table, (i + 1) * (cols + 1) + j);
        const right = cellAt(table, i * (cols + 1) + (j + 1));
        table[index] = down >= right ? down : right;
      }
    }
  }
  return table;
}

function traceOps(
  table: Uint32Array,
  oldLines: readonly string[],
  newLines: readonly string[],
): DiffOp[] {
  const rows = oldLines.length;
  const cols = newLines.length;
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    const oldLine = lineAt(oldLines, i);
    const newLine = lineAt(newLines, j);
    if (oldLine === newLine) {
      ops.push({ kind: 'equal', line: oldLine });
      i += 1;
      j += 1;
      continue;
    }
    const down = cellAt(table, (i + 1) * (cols + 1) + j);
    const right = cellAt(table, i * (cols + 1) + (j + 1));
    if (down >= right) {
      ops.push({ kind: 'delete', line: oldLine });
      i += 1;
    } else {
      ops.push({ kind: 'insert', line: newLine });
      j += 1;
    }
  }
  for (; i < rows; i += 1) {
    ops.push({ kind: 'delete', line: lineAt(oldLines, i) });
  }
  for (; j < cols; j += 1) {
    ops.push({ kind: 'insert', line: lineAt(newLines, j) });
  }
  return ops;
}

function lcsOps(oldLines: readonly string[], newLines: readonly string[]): DiffOp[] {
  if (oldLines.length === 0) {
    return newLines.map((line) => ({ kind: 'insert', line }));
  }
  if (newLines.length === 0) {
    return oldLines.map((line) => ({ kind: 'delete', line }));
  }
  if (oldLines.length * newLines.length > MAX_LCS_CELLS) {
    return [
      ...oldLines.map((line): DiffOp => ({ kind: 'delete', line })),
      ...newLines.map((line): DiffOp => ({ kind: 'insert', line })),
    ];
  }
  return traceOps(buildLcsTable(oldLines, newLines), oldLines, newLines);
}

function buildOps(oldLines: readonly string[], newLines: readonly string[]): DiffOp[] {
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const oldMiddle = oldLines.slice(prefix, oldLines.length - suffix);
  const newMiddle = newLines.slice(prefix, newLines.length - suffix);
  return [
    ...oldLines.slice(0, prefix).map((line): DiffOp => ({ kind: 'equal', line })),
    ...lcsOps(oldMiddle, newMiddle),
    ...oldLines.slice(oldLines.length - suffix).map((line): DiffOp => ({ kind: 'equal', line })),
  ];
}

interface HunkRange {
  start: number;
  end: number;
}

function hunkRanges(ops: readonly DiffOp[]): HunkRange[] {
  const changes: number[] = [];
  ops.forEach((op, index) => {
    if (op.kind !== 'equal') {
      changes.push(index);
    }
  });
  const ranges: HunkRange[] = [];
  let cursor = 0;
  while (cursor < changes.length) {
    const first = changes[cursor];
    if (first === undefined) {
      break;
    }
    let last = first;
    let next = cursor + 1;
    while (next < changes.length) {
      const candidate = changes[next];
      if (candidate === undefined || candidate - last > DIFF_CONTEXT_LINES * 2 + 1) {
        break;
      }
      last = candidate;
      next += 1;
    }
    ranges.push({
      start: Math.max(0, first - DIFF_CONTEXT_LINES),
      end: Math.min(ops.length, last + DIFF_CONTEXT_LINES + 1),
    });
    cursor = next;
  }
  return ranges;
}

function opPrefix(kind: DiffOpKind): string {
  if (kind === 'equal') {
    return ' ';
  }
  return kind === 'delete' ? '-' : '+';
}

interface RangeCounts {
  oldCount: number;
  newCount: number;
}

function countRange(ops: readonly DiffOp[], start: number, end: number): RangeCounts {
  let oldCount = 0;
  let newCount = 0;
  for (let i = start; i < end; i += 1) {
    const op = ops[i];
    if (op === undefined) {
      continue;
    }
    if (op.kind !== 'insert') {
      oldCount += 1;
    }
    if (op.kind !== 'delete') {
      newCount += 1;
    }
  }
  return { oldCount, newCount };
}

function rangeHeader(ops: readonly DiffOp[], range: HunkRange): string {
  const before = countRange(ops, 0, range.start);
  const inside = countRange(ops, range.start, range.end);
  const oldStart = inside.oldCount === 0 ? before.oldCount : before.oldCount + 1;
  const newStart = inside.newCount === 0 ? before.newCount : before.newCount + 1;
  return `@@ -${oldStart},${inside.oldCount} +${newStart},${inside.newCount} @@`;
}

export function unifiedDiffForFile(
  oldPath: string | null,
  newPath: string | null,
  oldText: string,
  newText: string,
): string {
  if (oldPath === newPath && oldText === newText) {
    return '';
  }
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const ops = buildOps(oldLines, newLines);
  if (ops.every((op) => op.kind === 'equal')) {
    return '';
  }
  const lines: string[] = [
    oldPath === null ? '--- /dev/null' : `--- a/${oldPath}`,
    newPath === null ? '+++ /dev/null' : `+++ b/${newPath}`,
  ];
  for (const range of hunkRanges(ops)) {
    lines.push(rangeHeader(ops, range));
    for (let i = range.start; i < range.end; i += 1) {
      const op = ops[i];
      if (op !== undefined) {
        lines.push(`${opPrefix(op.kind)}${op.line}`);
      }
    }
  }
  return `${lines.join('\n')}\n`;
}
