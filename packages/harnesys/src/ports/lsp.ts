export type LspDiagnosticSeverity = 'error' | 'warning' | 'information' | 'hint';
export interface LspDiagnostic {
  serverId?: string;
  path: string;
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
  severity: LspDiagnosticSeverity;
  message: string;
  source?: string;
  code?: string;
}
export interface LspLocation {
  path: string;
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
}
export interface LspHover {
  contents: string;
  range?: {
    line: number;
    character: number;
    endLine: number;
    endCharacter: number;
  };
}
export interface LspPositionRequest {
  sourceId?: string;
  cwd: string;
  path: string;
  line: number;
  character: number;
  roots?: string[];
  text?: string;
}
export interface LspDiagnosticsRequest {
  sourceId?: string;
  cwd: string;
  path: string;
  roots?: string[];
  text?: string;
}
export const LSP_COMPLETION_ITEM_KINDS = [
  'text',
  'method',
  'function',
  'constructor',
  'field',
  'variable',
  'class',
  'interface',
  'module',
  'property',
  'unit',
  'value',
  'enum',
  'keyword',
  'snippet',
  'color',
  'file',
  'reference',
  'folder',
  'enum-member',
  'constant',
  'struct',
  'event',
  'operator',
  'type-parameter',
] as const;
export type LspCompletionItemKind = (typeof LSP_COMPLETION_ITEM_KINDS)[number];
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
export type LspCompletionTriggerKind = 1 | 2 | 3;
export interface LspCompletionRequest extends LspPositionRequest {
  triggerKind?: LspCompletionTriggerKind;
  triggerCharacter?: string;
}
export interface LspCompletionResolveRequest {
  sourceId?: string;
  cwd: string;
  path: string;
  item: LspCompletionItem;
  roots?: string[];
}
export interface LspPort {
  diagnostics(request: LspDiagnosticsRequest): Promise<LspDiagnostic[]>;
  definition(request: LspPositionRequest): Promise<LspLocation[]>;
  references(request: LspPositionRequest): Promise<LspLocation[]>;
  hover(request: LspPositionRequest): Promise<LspHover | null>;
  completion(request: LspCompletionRequest): Promise<LspCompletionList>;
  resolveCompletion(request: LspCompletionResolveRequest): Promise<LspCompletionItem>;
}
