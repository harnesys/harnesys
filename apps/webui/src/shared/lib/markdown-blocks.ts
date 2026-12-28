import type { Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
const MAX_STREAM_CACHE = 16;

interface StreamOffsetEntry {
  text: string;
  offset: number;
}

const streamCache: StreamOffsetEntry[] = [];

function fullLastBlockOffset(text: string): number {
  const tree = parser.parse(text) as Root;
  const last = tree.children[tree.children.length - 1];
  return last?.position?.start.offset ?? 0;
}

function findCachedMatch(text: string): { index: number; exact: boolean } {
  let bestPrefixIndex = -1;
  let bestPrefixLen = -1;
  for (let i = streamCache.length - 1; i >= 0; i -= 1) {
    const entry = streamCache[i];
    if (entry.text === text) {
      return { index: i, exact: true };
    }
    const len = entry.text.length;
    if (
      len > bestPrefixLen &&
      text.length > len &&
      text[0] === entry.text[0] &&
      text[len - 1] === entry.text[len - 1] &&
      text.startsWith(entry.text)
    ) {
      bestPrefixIndex = i;
      bestPrefixLen = len;
    }
  }
  return { index: bestPrefixIndex, exact: false };
}

function touchCacheEntry(index: number, text: string, offset: number): void {
  const entry = streamCache[index];
  entry.text = text;
  entry.offset = offset;
  if (index !== streamCache.length - 1) {
    streamCache.splice(index, 1);
    streamCache.push(entry);
  }
}

function parseFromBoundary(text: string, prevOffset: number): number {
  if (prevOffset <= 0) {
    return fullLastBlockOffset(text);
  }
  const prevNewline = text.lastIndexOf('\n', prevOffset - 1);
  const sliceStart = prevNewline === -1 ? 0 : prevNewline + 1;
  if (text.slice(sliceStart, prevOffset).trim() !== '') {
    return fullLastBlockOffset(text);
  }
  return sliceStart + fullLastBlockOffset(text.slice(sliceStart));
}

export function lastBlockOffset(text: string): number {
  if (text === '') {
    return 0;
  }
  const match = findCachedMatch(text);
  if (match.exact) {
    const entry = streamCache[match.index];
    touchCacheEntry(match.index, entry.text, entry.offset);
    return entry.offset;
  }
  if (match.index !== -1) {
    const offset = parseFromBoundary(text, streamCache[match.index].offset);
    touchCacheEntry(match.index, text, offset);
    return offset;
  }
  const offset = fullLastBlockOffset(text);
  if (streamCache.length >= MAX_STREAM_CACHE) {
    streamCache.shift();
  }
  streamCache.push({ text, offset });
  return offset;
}
