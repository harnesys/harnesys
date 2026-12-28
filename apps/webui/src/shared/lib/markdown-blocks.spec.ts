import { describe, expect, test } from 'bun:test';
import type { Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { lastBlockOffset } from './markdown-blocks';

const referenceParser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

function referenceLastBlockOffset(text: string): number {
  if (text === '') {
    return 0;
  }
  const tree = referenceParser.parse(text) as Root;
  const last = tree.children[tree.children.length - 1];
  return last?.position?.start.offset ?? 0;
}

describe('lastBlockOffset', () => {
  test('empty text has no boundary', () => {
    expect(lastBlockOffset('')).toBe(0);
  });

  test('a single growing block is never frozen', () => {
    expect(lastBlockOffset('one growing paragraph')).toBe(0);
  });

  test('the last block of several is the tail', () => {
    expect(lastBlockOffset('first\n\nsecond')).toBe(7);
  });

  test('a fenced code block is one block', () => {
    expect(lastBlockOffset('intro\n\n```ts\nconst a = 1;\n```')).toBe(7);
  });

  test('a gfm table is one block', () => {
    expect(lastBlockOffset('intro\n\n| a | b |\n| - | - |\n| 1 | 2 |')).toBe(7);
  });

  test('display math is one block', () => {
    expect(lastBlockOffset('intro\n\n$$\nx\n$$')).toBe(7);
  });

  test('incremental streaming matches full parse at every step across complex markdown', () => {
    const document = [
      '# Heading',
      '',
      'First paragraph with **bold** text.',
      '',
      '  Indented paragraph start',
      '',
      'Setext title',
      '---',
      '',
      '```ts',
      'const x = 1;',
      '',
      'const y = 2;',
      '```',
      '',
      '| col1 | col2 |',
      '| ---- | ---- |',
      '| a    | b    |',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '- item one',
      '',
      '- item two',
      '  continued line',
      '',
      '> quote line 1',
      '> quote line 2',
      '',
      'Final paragraph.',
    ].join('\n');

    for (let end = 1; end <= document.length; end += 3) {
      const prefix = document.slice(0, end);
      expect(lastBlockOffset(prefix)).toBe(referenceLastBlockOffset(prefix));
    }
    expect(lastBlockOffset(document)).toBe(referenceLastBlockOffset(document));
  });

  test('interleaved concurrent streams match full parse', () => {
    const streamA = 'Alpha one\n\nAlpha two\n\nAlpha three';
    const streamB = 'Beta one\n\n```js\n1 + 1\n```\n\nBeta tail';
    const maxLen = Math.max(streamA.length, streamB.length);
    for (let end = 1; end <= maxLen; end += 2) {
      const a = streamA.slice(0, Math.min(end, streamA.length));
      const b = streamB.slice(0, Math.min(end, streamB.length));
      expect(lastBlockOffset(a)).toBe(referenceLastBlockOffset(a));
      expect(lastBlockOffset(b)).toBe(referenceLastBlockOffset(b));
    }
  });
});
