import { describe, expect, test } from 'bun:test';
import { mergeCompletionItems, normalizeCompletionList } from './lsp-completion-messages.ts';
import { toWireCompletionItem } from './lsp-completion-wire.ts';

const SNIPPET_OPEN = `$${'{'}`;
const SUM_SNIPPET = `sum(${SNIPPET_OPEN}1:left}, ${SNIPPET_OPEN}2:right})$0`;
const RUN_SNIPPET = `run()$0`;

describe('normalizeCompletionList', () => {
  test('applies completion list defaults and normalizes snippet edits', () => {
    const result = normalizeCompletionList({
      isIncomplete: true,
      itemDefaults: {
        editRange: {
          insert: {
            start: { line: 1, character: 4 },
            end: { line: 1, character: 4 },
          },
          replace: {
            start: { line: 1, character: 0 },
            end: { line: 1, character: 4 },
          },
        },
        insertTextFormat: 2,
        data: { importPath: './math' },
      },
      items: [
        {
          label: 'sum',
          kind: 3,
          insertText: SUM_SNIPPET,
          documentation: { kind: 'markdown', value: 'Adds numbers.' },
          labelDetails: { detail: '(a, b)', description: 'math.ts' },
          tags: [1],
          additionalTextEdits: [
            {
              range: {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 0 },
              },
              newText: "import { sum } from './math'\n",
            },
          ],
          preselect: true,
          commitCharacters: ['.', 'too-long'],
        },
      ],
    });
    expect(result.isIncomplete).toBe(true);
    expect(result.items).toHaveLength(1);
    const item = result.items[0];
    expect(item).toEqual({
      label: 'sum',
      kind: 'function',
      documentation: 'Adds numbers.',
      insertText: SUM_SNIPPET,
      insertTextFormat: 'snippet',
      textEdit: {
        range: { line: 1, character: 0, endLine: 1, endCharacter: 4 },
        insertRange: { line: 1, character: 4, endLine: 1, endCharacter: 4 },
        newText: SUM_SNIPPET,
      },
      additionalTextEdits: [
        {
          range: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
          newText: "import { sum } from './math'\n",
        },
      ],
      commitCharacters: ['.'],
      preselect: true,
      deprecated: true,
      labelDetail: '(a, b)',
      labelDescription: 'math.ts',
      data: '{"importPath":"./math"}',
    });
  });

  test('drops malformed items and keeps plain arrays', () => {
    const result = normalizeCompletionList([
      { label: 'ok', insertTextFormat: 1 },
      { label: '' },
      { nope: true },
    ]);
    expect(result).toEqual({
      isIncomplete: false,
      items: [{ label: 'ok', insertTextFormat: 'plaintext' }],
    });
  });
});

describe('completion item wire roundtrip', () => {
  test('restores LSP shape for resolve requests', () => {
    const item = normalizeCompletionList([
      {
        label: 'run',
        kind: 2,
        detail: '() => void',
        insertTextFormat: 2,
        textEdit: {
          insert: {
            start: { line: 2, character: 3 },
            end: { line: 2, character: 3 },
          },
          replace: {
            start: { line: 2, character: 0 },
            end: { line: 2, character: 3 },
          },
          newText: RUN_SNIPPET,
        },
        commitCharacters: ['(', '.'],
        preselect: true,
        data: { id: 7 },
        deprecated: true,
      },
    ]).items[0];
    if (item === undefined) {
      throw new Error('expected normalized completion item');
    }
    const wire = toWireCompletionItem(item);
    expect(wire).toEqual({
      label: 'run',
      kind: 2,
      detail: '() => void',
      insertTextFormat: 2,
      textEdit: {
        insert: { start: { line: 2, character: 3 }, end: { line: 2, character: 3 } },
        replace: { start: { line: 2, character: 0 }, end: { line: 2, character: 3 } },
        newText: RUN_SNIPPET,
      },
      commitCharacters: ['(', '.'],
      preselect: true,
      deprecated: true,
      data: { id: 7 },
    });
  });

  test('merges sparse resolve results over the original item', () => {
    const merged = mergeCompletionItems(
      { label: 'apply', kind: 'method', data: '{"n":1}', sortText: '1' },
      { label: 'apply', documentation: 'Applies the value.', additionalTextEdits: [] },
    );
    expect(merged).toEqual({
      label: 'apply',
      kind: 'method',
      documentation: 'Applies the value.',
      additionalTextEdits: [],
      data: '{"n":1}',
      sortText: '1',
    });
  });
});
