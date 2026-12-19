import { describe, expect, test } from 'bun:test';
import { applyLspTextChanges, offsetAt } from './lsp-text-changes.ts';

describe('applyLspTextChanges', () => {
  test('applies incremental insertions and deletions sequentially', () => {
    const next = applyLspTextChanges('const a = 1;\nconst b = 2;\n', [
      {
        range: {
          start: { line: 1, character: 10 },
          end: { line: 1, character: 11 },
        },
        text: '42',
      },
      {
        range: {
          start: { line: 1, character: 0 },
          end: { line: 1, character: 0 },
        },
        text: '// ',
      },
    ]);
    expect(next).toBe('const a = 1;\n// const b = 42;\n');
  });

  test('treats range-less changes as full document replacements', () => {
    expect(applyLspTextChanges('old', [{ text: 'new' }])).toBe('new');
  });

  test('handles CRLF line endings', () => {
    const text = 'one\r\ntwo\r\n';
    expect(offsetAt(text, { line: 1, character: 0 })).toBe(5);
    expect(offsetAt(text, { line: 1, character: 3 })).toBe(8);
    expect(offsetAt(text, { line: 1, character: 4 })).toBeNull();
    expect(
      applyLspTextChanges(text, [
        {
          range: {
            start: { line: 1, character: 0 },
            end: { line: 1, character: 3 },
          },
          text: 'TWO',
        },
      ]),
    ).toBe('one\r\nTWO\r\n');
  });

  test('rejects out-of-bounds changes so the client can resync', () => {
    expect(
      applyLspTextChanges('abc', [
        {
          range: {
            start: { line: 0, character: 10 },
            end: { line: 0, character: 11 },
          },
          text: 'x',
        },
      ]),
    ).toBeNull();
  });
});
