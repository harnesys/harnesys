import type { LspCompletionItem, LspCompletionItemKind, LspCompletionRange } from 'harnesys/lsp';
import { decodeData } from './lsp-completion-messages.ts';

const COMPLETION_NUMBER_BY_KIND: Record<LspCompletionItemKind, number> = {
  text: 1,
  method: 2,
  function: 3,
  constructor: 4,
  field: 5,
  variable: 6,
  class: 7,
  interface: 8,
  module: 9,
  property: 10,
  unit: 11,
  value: 12,
  enum: 13,
  keyword: 14,
  snippet: 15,
  color: 16,
  file: 17,
  reference: 18,
  folder: 19,
  'enum-member': 20,
  constant: 21,
  struct: 22,
  event: 23,
  operator: 24,
  'type-parameter': 25,
};

function toWireRange(range: LspCompletionRange): Record<string, unknown> {
  return {
    start: { line: range.line, character: range.character },
    end: { line: range.endLine, character: range.endCharacter },
  };
}

function wireTextEdit(item: LspCompletionItem): Record<string, unknown> | undefined {
  const edit = item.textEdit;
  if (edit === undefined) {
    return undefined;
  }
  if (edit.insertRange !== undefined) {
    return {
      insert: toWireRange(edit.insertRange),
      replace: toWireRange(edit.range),
      newText: edit.newText,
    };
  }
  return { range: toWireRange(edit.range), newText: edit.newText };
}

function wireLabelDetails(item: LspCompletionItem): Record<string, string> | undefined {
  if (item.labelDetail === undefined && item.labelDescription === undefined) {
    return undefined;
  }
  return {
    ...(item.labelDetail !== undefined ? { detail: item.labelDetail } : {}),
    ...(item.labelDescription !== undefined ? { description: item.labelDescription } : {}),
  };
}

export function toWireCompletionItem(item: LspCompletionItem): Record<string, unknown> {
  const wire: Record<string, unknown> = { label: item.label };
  if (item.kind !== undefined) {
    wire.kind = COMPLETION_NUMBER_BY_KIND[item.kind];
  }
  const stringFields = [
    'detail',
    'sortText',
    'filterText',
    'insertText',
    'commitCharacters',
  ] as const;
  for (const field of stringFields) {
    if (item[field] !== undefined) {
      wire[field] = item[field];
    }
  }
  if (item.documentation !== undefined) {
    wire.documentation = { kind: 'markdown', value: item.documentation };
  }
  if (item.insertTextFormat !== undefined) {
    wire.insertTextFormat = item.insertTextFormat === 'snippet' ? 2 : 1;
  }
  const textEdit = wireTextEdit(item);
  if (textEdit !== undefined) {
    wire.textEdit = textEdit;
  }
  if (item.additionalTextEdits !== undefined) {
    wire.additionalTextEdits = item.additionalTextEdits.map((edit) => ({
      range: toWireRange(edit.range),
      newText: edit.newText,
    }));
  }
  if (item.preselect === true) {
    wire.preselect = true;
  }
  if (item.deprecated === true) {
    wire.deprecated = true;
  }
  const labelDetails = wireLabelDetails(item);
  if (labelDetails !== undefined) {
    wire.labelDetails = labelDetails;
  }
  const data = decodeData(item.data);
  if (data !== undefined) {
    wire.data = data;
  }
  return wire;
}
