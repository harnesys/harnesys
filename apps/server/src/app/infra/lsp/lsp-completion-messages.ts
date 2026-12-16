import type {
  LspCompletionItem,
  LspCompletionItemKind,
  LspCompletionList,
  LspCompletionRange,
  LspCompletionTextEdit,
} from 'harnesys/lsp';
import { isRecord } from './lsp-messages.ts';

const COMPLETION_KIND_BY_NUMBER: Record<number, LspCompletionItemKind> = {
  1: 'text',
  2: 'method',
  3: 'function',
  4: 'constructor',
  5: 'field',
  6: 'variable',
  7: 'class',
  8: 'interface',
  9: 'module',
  10: 'property',
  11: 'unit',
  12: 'value',
  13: 'enum',
  14: 'keyword',
  15: 'snippet',
  16: 'color',
  17: 'file',
  18: 'reference',
  19: 'folder',
  20: 'enum-member',
  21: 'constant',
  22: 'struct',
  23: 'event',
  24: 'operator',
  25: 'type-parameter',
};

function toCompletionRange(raw: unknown): LspCompletionRange | undefined {
  if (!isRecord(raw) || !isRecord(raw.start) || !isRecord(raw.end)) {
    return undefined;
  }
  const start = raw.start;
  const end = raw.end;
  if (
    typeof start.line !== 'number' ||
    typeof start.character !== 'number' ||
    typeof end.line !== 'number' ||
    typeof end.character !== 'number'
  ) {
    return undefined;
  }
  return {
    line: start.line,
    character: start.character,
    endLine: end.line,
    endCharacter: end.character,
  };
}

function toCompletionTextEdit(raw: unknown): LspCompletionTextEdit | undefined {
  if (!isRecord(raw) || typeof raw.newText !== 'string') {
    return undefined;
  }
  return withEditRanges(raw, raw.newText);
}

function withEditRanges(
  raw: Record<string, unknown>,
  newText: string,
): LspCompletionTextEdit | undefined {
  const insertRange = toCompletionRange(raw.insert);
  const replaceRange = toCompletionRange(raw.replace);
  if (insertRange !== undefined && replaceRange !== undefined) {
    return { range: replaceRange, insertRange, newText };
  }
  const range = toCompletionRange(raw.range ?? raw);
  return range === undefined ? undefined : { range, newText };
}

function resolveTextEdit(
  raw: Record<string, unknown>,
  defaults: Record<string, unknown> | undefined,
  insertText: string | undefined,
  label: string,
): LspCompletionTextEdit | undefined {
  const explicit = toCompletionTextEdit(raw.textEdit);
  if (explicit !== undefined) {
    return explicit;
  }
  if (defaults === undefined || !isRecord(defaults.editRange)) {
    return undefined;
  }
  return withEditRanges(defaults.editRange, insertText ?? label);
}

function readInsertText(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.insertText === 'string') {
    return raw.insertText;
  }
  return typeof raw.textEditText === 'string' ? raw.textEditText : undefined;
}

function readDocumentation(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    return raw;
  }
  return isRecord(raw) && typeof raw.value === 'string' ? raw.value : undefined;
}

function readAdditionalTextEdits(
  raw: unknown,
): { range: LspCompletionRange; newText: string }[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const edits = raw.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.newText !== 'string') {
      return [];
    }
    const range = toCompletionRange(entry.range);
    return range === undefined ? [] : [{ range, newText: entry.newText }];
  });
  return edits.length > 0 ? edits : undefined;
}

function readCommitCharacters(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const chars = raw.filter(
    (entry): entry is string => typeof entry === 'string' && entry.length === 1,
  );
  return chars.length > 0 ? chars : undefined;
}

function readKind(raw: Record<string, unknown>): LspCompletionItemKind | undefined {
  return typeof raw.kind === 'number' ? COMPLETION_KIND_BY_NUMBER[raw.kind] : undefined;
}

function readInsertTextFormat(
  value: unknown,
  fallback: unknown,
): 'plaintext' | 'snippet' | undefined {
  const format = value ?? fallback;
  if (format === 1) {
    return 'plaintext';
  }
  return format === 2 ? 'snippet' : undefined;
}

function applyLabelDetails(item: LspCompletionItem, raw: unknown): void {
  if (!isRecord(raw)) {
    return;
  }
  if (typeof raw.detail === 'string') {
    item.labelDetail = raw.detail;
  }
  if (typeof raw.description === 'string') {
    item.labelDescription = raw.description;
  }
}

function applyStringField<K extends 'detail' | 'sortText' | 'filterText'>(
  item: LspCompletionItem,
  raw: Record<string, unknown>,
  key: K,
): void {
  if (typeof raw[key] === 'string') {
    item[key] = raw[key];
  }
}

function encodeData(raw: unknown): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  try {
    return JSON.stringify(raw);
  } catch {
    return undefined;
  }
}

export function decodeData(raw: string | undefined): unknown {
  if (raw === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function normalizeCompletionList(raw: unknown): LspCompletionList {
  if (Array.isArray(raw)) {
    return { isIncomplete: false, items: normalizeItems(raw) };
  }
  if (!isRecord(raw)) {
    return { isIncomplete: false, items: [] };
  }
  const defaults = isRecord(raw.itemDefaults) ? raw.itemDefaults : undefined;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return {
    isIncomplete: raw.isIncomplete === true,
    items: normalizeItems(items, defaults),
  };
}

function normalizeItems(raw: unknown[], defaults?: Record<string, unknown>): LspCompletionItem[] {
  return raw.flatMap((item) => {
    const normalized = normalizeCompletionItem(item, defaults);
    return normalized === undefined ? [] : [normalized];
  });
}

export function normalizeCompletionItem(
  raw: unknown,
  defaults?: Record<string, unknown>,
): LspCompletionItem | undefined {
  if (!isRecord(raw) || typeof raw.label !== 'string' || raw.label.length === 0) {
    return undefined;
  }
  const insertText = readInsertText(raw);
  const item: LspCompletionItem = { label: raw.label };
  const kind = readKind(raw);
  if (kind !== undefined) {
    item.kind = kind;
  }
  applyStringField(item, raw, 'detail');
  applyStringField(item, raw, 'sortText');
  applyStringField(item, raw, 'filterText');
  const documentation = readDocumentation(raw.documentation);
  if (documentation !== undefined) {
    item.documentation = documentation;
  }
  if (insertText !== undefined) {
    item.insertText = insertText;
  }
  const format = readInsertTextFormat(raw.insertTextFormat, defaults?.insertTextFormat);
  if (format !== undefined) {
    item.insertTextFormat = format;
  }
  const textEdit = resolveTextEdit(raw, defaults, insertText, raw.label);
  if (textEdit !== undefined) {
    item.textEdit = textEdit;
  }
  const additional = readAdditionalTextEdits(raw.additionalTextEdits);
  if (additional !== undefined) {
    item.additionalTextEdits = additional;
  }
  const commitCharacters = readCommitCharacters(raw.commitCharacters);
  if (commitCharacters !== undefined) {
    item.commitCharacters = commitCharacters;
  }
  if (raw.preselect === true) {
    item.preselect = true;
  }
  const tags = Array.isArray(raw.tags) ? raw.tags : [];
  if (raw.deprecated === true || tags.includes(1)) {
    item.deprecated = true;
  }
  applyLabelDetails(item, raw.labelDetails);
  const data = encodeData(raw.data !== undefined ? raw.data : defaults?.data);
  if (data !== undefined) {
    item.data = data;
  }
  return item;
}

export function mergeCompletionItems(
  base: LspCompletionItem,
  resolved: LspCompletionItem,
): LspCompletionItem {
  const merged: LspCompletionItem = { ...base, label: resolved.label || base.label };
  mergePresentation(merged, resolved);
  mergeInsertion(merged, resolved);
  return merged;
}

function mergePresentation(merged: LspCompletionItem, resolved: LspCompletionItem): void {
  if (resolved.kind !== undefined) {
    merged.kind = resolved.kind;
  }
  if (resolved.detail !== undefined) {
    merged.detail = resolved.detail;
  }
  if (resolved.documentation !== undefined) {
    merged.documentation = resolved.documentation;
  }
  if (resolved.sortText !== undefined) {
    merged.sortText = resolved.sortText;
  }
  if (resolved.filterText !== undefined) {
    merged.filterText = resolved.filterText;
  }
  if (resolved.labelDetail !== undefined) {
    merged.labelDetail = resolved.labelDetail;
  }
  if (resolved.labelDescription !== undefined) {
    merged.labelDescription = resolved.labelDescription;
  }
  if (resolved.deprecated !== undefined) {
    merged.deprecated = resolved.deprecated;
  }
  if (resolved.preselect !== undefined) {
    merged.preselect = resolved.preselect;
  }
}

function mergeInsertion(merged: LspCompletionItem, resolved: LspCompletionItem): void {
  if (resolved.insertText !== undefined) {
    merged.insertText = resolved.insertText;
  }
  if (resolved.insertTextFormat !== undefined) {
    merged.insertTextFormat = resolved.insertTextFormat;
  }
  if (resolved.textEdit !== undefined) {
    merged.textEdit = resolved.textEdit;
  }
  if (resolved.additionalTextEdits !== undefined) {
    merged.additionalTextEdits = resolved.additionalTextEdits;
  }
  if (resolved.commitCharacters !== undefined) {
    merged.commitCharacters = resolved.commitCharacters;
  }
  if (resolved.data !== undefined) {
    merged.data = resolved.data;
  }
}
