export interface ReplaceRegion {
  start: number;
  end: number;
}

export function whitespaceRegions(previous: string, oldString: string): ReplaceRegion[] {
  const haystack = buildWhitespaceMap(previous);
  const needle = buildWhitespaceMap(oldString).text;
  if (needle.length === 0) {
    return [];
  }
  const multiLine = needle.includes('\n');
  const regions: ReplaceRegion[] = [];
  let from = 0;
  while (from <= haystack.text.length) {
    const index = haystack.text.indexOf(needle, from);
    if (index === -1) {
      break;
    }
    regions.push(toOriginalRegion(previous, haystack, index, needle.length, multiLine));
    from = index + needle.length;
  }
  return regions;
}

function mapLine(line: string, lineStart: number, out: MappedLine): void {
  let offset = lineStart;
  let emitted = false;
  let pendingSpace: number | undefined;
  for (const ch of line) {
    if (ch === ' ' || ch === '\t') {
      if (emitted && pendingSpace === undefined) {
        pendingSpace = offset;
      }
    } else {
      if (pendingSpace !== undefined) {
        out.chars.push(' ');
        out.offsets.push(pendingSpace);
        pendingSpace = undefined;
      }
      out.chars.push(ch);
      out.offsets.push(offset);
      emitted = true;
    }
    offset += ch.length;
  }
}

function buildWhitespaceMap(text: string): WhitespaceMap {
  const chars: string[] = [];
  const offsets: Array<number | undefined> = [];
  const lines = text.split('\n');
  let lineStart = 0;
  for (let i = 0; i < lines.length; i += 1) {
    mapLine(lines[i] ?? '', lineStart, { chars, offsets });
    if (i < lines.length - 1) {
      chars.push('\n');
      offsets.push(undefined);
    }
    lineStart += (lines[i]?.length ?? 0) + 1;
  }
  return { text: chars.join(''), offsets };
}

function toOriginalRegion(
  previous: string,
  map: WhitespaceMap,
  index: number,
  length: number,
  multiLine: boolean,
): ReplaceRegion {
  let first = index;
  let firstOffset = map.offsets[first];
  while (firstOffset === undefined) {
    first += 1;
    firstOffset = map.offsets[first];
  }
  let last = index + length - 1;
  let lastOffset = map.offsets[last];
  while (lastOffset === undefined) {
    last -= 1;
    lastOffset = map.offsets[last];
  }
  const start = firstOffset ?? 0;
  const end = (lastOffset ?? 0) + 1;
  if (!multiLine) {
    return { start, end };
  }
  return {
    start: previous.lastIndexOf('\n', start - 1) + 1,
    end: previous.indexOf('\n', end) === -1 ? previous.length : previous.indexOf('\n', end),
  };
}

interface WhitespaceMap {
  text: string;
  offsets: Array<number | undefined>;
}

interface MappedLine {
  chars: string[];
  offsets: Array<number | undefined>;
}
