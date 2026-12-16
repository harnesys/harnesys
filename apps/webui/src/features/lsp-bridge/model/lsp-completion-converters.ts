import type * as monacoNs from 'monaco-editor';
import type {
  LspCompletionItem,
  LspCompletionItemKind,
  LspCompletionList,
  LspCompletionTextEdit,
} from '@/shared/api/org-lsp-completion';
import { type MonacoApi, toMonacoRange } from './lsp-converters';

export interface CompletionConversionContext {
  monaco: MonacoApi;
  fallbackRange: monacoNs.IRange;
}

export function toMonacoCompletionList(
  result: LspCompletionList,
  context: CompletionConversionContext,
): monacoNs.languages.CompletionList {
  return {
    suggestions: result.items.map((item) => toMonacoCompletionItem(item, context)),
    incomplete: result.isIncomplete,
  };
}

export function toMonacoCompletionItem(
  item: LspCompletionItem,
  context: CompletionConversionContext,
): monacoNs.languages.CompletionItem {
  const { monaco, fallbackRange } = context;
  const edit = item.textEdit;
  const explicitInsertText = edit !== undefined || item.insertText !== undefined;
  const insertText = edit?.newText ?? item.insertText ?? item.label;
  const label =
    item.labelDetail !== undefined || item.labelDescription !== undefined
      ? {
          label: item.label,
          ...(item.labelDetail !== undefined ? { detail: item.labelDetail } : {}),
          ...(item.labelDescription !== undefined ? { description: item.labelDescription } : {}),
        }
      : item.label;
  const suggestion: monacoNs.languages.CompletionItem = {
    label,
    kind: toMonacoCompletionKind(monaco, item.kind),
    insertText,
    range: toCompletionRange(edit, fallbackRange),
  };
  if (item.detail !== undefined) {
    suggestion.detail = item.detail;
  }
  if (item.documentation !== undefined) {
    suggestion.documentation = { value: item.documentation };
  }
  if (item.sortText !== undefined) {
    suggestion.sortText = item.sortText;
  }
  if (item.filterText !== undefined) {
    suggestion.filterText = item.filterText;
  }
  if (item.preselect === true) {
    suggestion.preselect = true;
  }
  if (item.insertTextFormat === 'snippet' && explicitInsertText) {
    suggestion.insertTextRules = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
  }
  if (item.deprecated === true) {
    suggestion.tags = [monaco.languages.CompletionItemTag.Deprecated];
  }
  if (item.commitCharacters !== undefined) {
    const chars = item.commitCharacters.filter((char) => char.length === 1);
    if (chars.length > 0) {
      suggestion.commitCharacters = chars;
    }
  }
  if (item.additionalTextEdits !== undefined && item.additionalTextEdits.length > 0) {
    suggestion.additionalTextEdits = item.additionalTextEdits.map((additional) => ({
      range: toMonacoRange(additional.range),
      text: additional.newText,
    }));
  }
  return suggestion;
}

function toCompletionRange(
  edit: LspCompletionTextEdit | undefined,
  fallbackRange: monacoNs.IRange,
): monacoNs.IRange | monacoNs.languages.CompletionItemRanges {
  if (edit === undefined) {
    return fallbackRange;
  }
  if (edit.insertRange !== undefined) {
    return {
      insert: toMonacoRange(edit.insertRange),
      replace: toMonacoRange(edit.range),
    };
  }
  return toMonacoRange(edit.range);
}

function toMonacoCompletionKind(
  monaco: MonacoApi,
  kind: LspCompletionItemKind | undefined,
): monacoNs.languages.CompletionItemKind {
  const kinds = monaco.languages.CompletionItemKind;
  switch (kind) {
    case 'method':
      return kinds.Method;
    case 'function':
      return kinds.Function;
    case 'constructor':
      return kinds.Constructor;
    case 'field':
      return kinds.Field;
    case 'variable':
      return kinds.Variable;
    case 'class':
      return kinds.Class;
    case 'interface':
      return kinds.Interface;
    case 'module':
      return kinds.Module;
    case 'property':
      return kinds.Property;
    case 'unit':
      return kinds.Unit;
    case 'value':
      return kinds.Value;
    case 'enum':
      return kinds.Enum;
    case 'keyword':
      return kinds.Keyword;
    case 'snippet':
      return kinds.Snippet;
    case 'color':
      return kinds.Color;
    case 'file':
      return kinds.File;
    case 'reference':
      return kinds.Reference;
    case 'folder':
      return kinds.Folder;
    case 'enum-member':
      return kinds.EnumMember;
    case 'constant':
      return kinds.Constant;
    case 'struct':
      return kinds.Struct;
    case 'event':
      return kinds.Event;
    case 'operator':
      return kinds.Operator;
    case 'type-parameter':
      return kinds.TypeParameter;
    default:
      return kinds.Text;
  }
}
