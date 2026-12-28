import type { LspQueryInput } from './org-lsp';
import { lspQuery } from './org-lsp';

export type LspCompletionItemKind =
  | 'text'
  | 'method'
  | 'function'
  | 'constructor'
  | 'field'
  | 'variable'
  | 'class'
  | 'interface'
  | 'module'
  | 'property'
  | 'unit'
  | 'value'
  | 'enum'
  | 'keyword'
  | 'snippet'
  | 'color'
  | 'file'
  | 'reference'
  | 'folder'
  | 'enum-member'
  | 'constant'
  | 'struct'
  | 'event'
  | 'operator'
  | 'type-parameter';

export interface LspCompletionRange {
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
}

export interface LspCompletionTextEdit {
  range: LspCompletionRange;
  insertRange?: LspCompletionRange;
  newText: string;
}

export interface LspCompletionItem {
  label: string;
  kind?: LspCompletionItemKind;
  detail?: string;
  documentation?: string;
  sortText?: string;
  filterText?: string;
  insertText?: string;
  insertTextFormat?: 'plaintext' | 'snippet';
  textEdit?: LspCompletionTextEdit;
  additionalTextEdits?: { range: LspCompletionRange; newText: string }[];
  commitCharacters?: string[];
  preselect?: boolean;
  deprecated?: boolean;
  labelDetail?: string;
  labelDescription?: string;
  data?: string;
}

export interface LspCompletionList {
  isIncomplete: boolean;
  items: LspCompletionItem[];
}

export interface LspCompletionQueryInput extends LspQueryInput {
  line: number;
  character: number;
  triggerKind?: 1 | 2 | 3;
  triggerCharacter?: string;
}

export interface LspCompletionResolveInput {
  sourceId: string;
  path: string;
  worktreeId?: string;
  item: LspCompletionItem;
}

export function lspCompletion(orgId: string, input: LspCompletionQueryInput, signal?: AbortSignal) {
  return lspQuery<LspCompletionList>(orgId, 'completion', input, signal);
}

export function lspCompletionResolve(
  orgId: string,
  input: LspCompletionResolveInput,
  signal?: AbortSignal,
) {
  return lspQuery<LspCompletionItem>(orgId, 'completion-resolve', input, signal);
}
