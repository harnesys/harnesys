import { type ReplaceRegion, whitespaceRegions } from './edit-whitespace.ts';

export interface EditMatch {
  next: string;
  count: number;
}

const CRLF = '\r\n';

export function countOccurrences(haystack: string, needle: string): number {
  if (needle.length === 0) {
    return 0;
  }
  let count = 0;
  let from = 0;
  while (from <= haystack.length) {
    const index = haystack.indexOf(needle, from);
    if (index === -1) {
      break;
    }
    count += 1;
    from = index + needle.length;
  }
  return count;
}

export function toLf(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function normalizeForMatch(value: string): string {
  return value
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/[\u00A0\u2002-\u200A\u202F\u205F\u3000]/g, ' ');
}

export function matchEdit(
  source: string,
  oldString: string,
  newString: string,
  replaceAll: boolean,
): EditMatch | null {
  if (oldString.length === 0) {
    return null;
  }
  const view = source.replaceAll(CRLF, '\n');
  const removed = [...source.matchAll(/\r\n/g)].map((match, index) => (match.index ?? 0) - index);
  const fileEnding = lineEnding(source, '\n');
  const search = oldString.replaceAll(CRLF, '\n');
  const replacement = newString.replaceAll(CRLF, '\n');
  const exact = findOccurrences(view, search);
  const unicode =
    exact.length > 0 ? [] : findOccurrences(normalizeForMatch(view), normalizeForMatch(search));
  const line = exact.length > 0 || unicode.length > 0 ? [] : findLineOccurrences(view, search);
  let regions = exact;
  if (regions.length === 0 && unicode.length > 0) {
    regions = unicode;
  }
  if (regions.length === 0 && line.length > 0) {
    regions = line;
  }
  if (regions.length === 0) {
    regions = whitespaceRegions(view, search);
  }
  if (regions.length === 0) {
    return null;
  }
  if (regions.length > 1 && !replaceAll) {
    throw new Error(
      `old_string matched ${regions.length} times; set replace_all or narrow context`,
    );
  }
  const selected = replaceAll ? regions : regions.slice(0, 1);
  let next = source;
  for (const region of [...selected].reverse()) {
    const start = region.start + countBefore(removed, region.start);
    const end = region.end + countBefore(removed, region.end);
    const original = source.slice(start, end);
    const text = withRegionEndings(original, replacement, lineEnding(original, fileEnding));
    next = next.slice(0, start) + text + next.slice(end);
  }
  return { next, count: regions.length };
}

function findOccurrences(content: string, search: string): ReplaceRegion[] {
  if (search.length === 0) {
    return [];
  }
  const result: ReplaceRegion[] = [];
  let offset = 0;
  while (offset <= content.length) {
    const index = content.indexOf(search, offset);
    if (index === -1) {
      break;
    }
    result.push({ start: index, end: index + search.length });
    offset = index + search.length;
  }
  return result;
}

function findLineOccurrences(content: string, search: string): ReplaceRegion[] {
  const trailingNewline = search.endsWith('\n');
  const expected = search.split('\n');
  if (trailingNewline) {
    expected.pop();
  }
  const lines = [...content.matchAll(/[^\n]*(?:\n|$)/g)]
    .filter((match) => match[0] !== '')
    .map((match) => {
      const start = match.index ?? 0;
      const newline = match[0].endsWith('\n');
      const text = newline ? match[0].slice(0, -1) : match[0];
      return {
        start,
        end: start + match[0].length,
        text,
        contentEnd: start + text.length - (text.endsWith('\r') ? 1 : 0),
        newline,
      };
    });
  const candidates = lines.flatMap((line, index) => {
    const actual = lines.slice(index, index + expected.length);
    if (actual.length !== expected.length) {
      return [];
    }
    if (
      !actual.every(
        (item, lineIndex) =>
          normalizeForMatch(item.text.trimEnd()) === normalizeForMatch(expected[lineIndex] ?? ''),
      )
    ) {
      return [];
    }
    const last = actual.at(-1);
    if (last === undefined) {
      return [];
    }
    if (trailingNewline && !last.newline) {
      return [];
    }
    return [{ start: line.start, end: trailingNewline ? last.end : last.contentEnd }];
  });
  return candidates.reduce<ReplaceRegion[]>((result, candidate) => {
    if (result.some((match) => match.end > candidate.start && match.start < candidate.end)) {
      return result;
    }
    result.push(candidate);
    return result;
  }, []);
}

function lineEnding(text: string, fallback: string): string {
  const crlfCount = text.split(CRLF).length - 1;
  const lfCount = text.split('\n').length - 1 - crlfCount;
  if (crlfCount === lfCount) {
    return fallback;
  }
  return crlfCount > lfCount ? CRLF : '\n';
}

function withRegionEndings(region: string, replacement: string, fallback: string): string {
  const before = region.split(/\r?\n/);
  const endings = [...region.matchAll(/\r?\n/g)].map((match) => match[0]);
  const after = replacement.split('\n');
  const key = (line: string) => normalizeForMatch(line.trimEnd());
  const source = alignLines(before.map(key), after.map(key));
  return after
    .map((line, index) => {
      if (index === after.length - 1) {
        return line;
      }
      const from = source[index];
      return `${line}${from === undefined ? fallback : (endings[from] ?? fallback)}`;
    })
    .join('');
}

function alignLines(before: string[], after: string[]): Array<number | undefined> {
  const width = after.length + 1;
  const table = buildAlignmentTable(before, after, width);
  return collectAlignment(before, after, table, width);
}

function buildAlignmentTable(before: string[], after: string[], width: number): Uint32Array {
  const table = new Uint32Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        before[i] === after[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  return table;
}

function collectAlignment(
  before: string[],
  after: string[],
  table: Uint32Array,
  width: number,
): Array<number | undefined> {
  const result: Array<number | undefined> = [];
  const gap = { before: [] as number[], after: [] as number[] };
  const flush = () => {
    gap.after.forEach((j, k) => {
      result[j] = gap.before[k];
    });
    gap.before = [];
    gap.after = [];
  };
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length) {
    if (before[i] === after[j]) {
      flush();
      result[j] = i;
      i += 1;
      j += 1;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      gap.before.push(i);
      i += 1;
    } else {
      gap.after.push(j);
      j += 1;
    }
  }
  while (i < before.length) {
    gap.before.push(i);
    i += 1;
  }
  while (j < after.length) {
    gap.after.push(j);
    j += 1;
  }
  flush();
  return result;
}

function countBefore(positions: number[], offset: number): number {
  let low = 0;
  let high = positions.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((positions[middle] ?? 0) < offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}
