import type * as monacoNs from 'monaco-editor';
import type { Monaco } from '@/shared/lib/monaco';
import { projectPathFromMonacoResource } from '@/shared/lib/monaco-project-path';

export interface HoverPeekAnchor {
  x: number;
  y: number;
}

export interface HoverPeekTrigger {
  monaco: Monaco;
  model: monacoNs.editor.ITextModel;
  position: monacoNs.IPosition;
  word: string;
  anchor: HoverPeekAnchor;
}

export interface HoverPeekRequest extends HoverPeekTrigger {
  projectId: string;
  worktreeId?: string;
  sourcePath: string;
}

export interface HoverPeekRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export interface HoverPeekTarget {
  path: string;
  range: HoverPeekRange;
}

export type HoverPeekKind = 'symbol' | 'module';

export interface HoverPeekResult {
  kind: HoverPeekKind;
  markdown: string;
  word: string;
  moduleSpecifier?: string;
  target?: HoverPeekTarget;
}

export interface QueryHoverPeekArgs {
  monaco: Monaco;
  model: monacoNs.editor.ITextModel;
  position: monacoNs.IPosition;
  word: string;
  token: monacoNs.CancellationToken;
}

export interface ModuleSpecifierMatch {
  spec: string;
  startColumn: number;
  endColumn: number;
}

const IMPORT_CONTEXT_RE = /\b(?:import|export|from|require)\b/;
const MODULE_SPEC_RE = /(['"])([^'"\n]+)\1/g;

export function findModuleSpecifierAtPosition(
  line: string,
  column: number,
): ModuleSpecifierMatch | null {
  if (!IMPORT_CONTEXT_RE.test(line)) {
    return null;
  }
  for (const match of line.matchAll(MODULE_SPEC_RE)) {
    const spec = match[2];
    if (!spec || match.index === undefined) {
      continue;
    }
    const startColumn = match.index + 1;
    const endColumn = match.index + match[0].length + 1;
    if (column >= startColumn && column < endColumn) {
      return { spec, startColumn, endColumn };
    }
  }
  return null;
}

export async function queryHoverPeek(args: QueryHoverPeekArgs): Promise<HoverPeekResult | null> {
  const [{ StandaloneServices }, { ILanguageFeaturesService }] = await Promise.all([
    import('monaco-editor/editor/standalone/browser/standaloneServices.js'),
    import('monaco-editor/editor/common/services/languageFeatures.js'),
  ]);
  const service = StandaloneServices.get(ILanguageFeaturesService);
  const position = new args.monaco.Position(args.position.lineNumber, args.position.column);
  const hoverProviders = service.hoverProvider.ordered(args.model);
  const definitionProviders = service.definitionProvider.ordered(args.model);
  const [hoverResults, definitionResults] = await Promise.all([
    Promise.all(
      hoverProviders.map(async (provider) => {
        try {
          return await provider.provideHover(args.model, position, args.token);
        } catch {
          return null;
        }
      }),
    ),
    Promise.all(
      definitionProviders.map(async (provider) => {
        try {
          return await provider.provideDefinition(args.model, position, args.token);
        } catch {
          return null;
        }
      }),
    ),
  ]);
  let markdown = '';
  for (const hover of hoverResults) {
    const next = hoverToMarkdown(hover);
    if (next.length > markdown.length) {
      markdown = next;
    }
  }
  const target = firstDefinitionTarget(definitionResults, args.monaco);
  const line = args.model.getLineContent(args.position.lineNumber);
  const moduleMatch = findModuleSpecifierAtPosition(line, args.position.column);
  const word =
    moduleMatch?.spec ?? (args.word || args.model.getWordAtPosition(position)?.word || '');
  if (moduleMatch) {
    if (markdown.length === 0 && !target) {
      return null;
    }
    return {
      kind: 'module',
      markdown,
      word,
      moduleSpecifier: moduleMatch.spec,
      ...(target ? { target } : {}),
    };
  }
  if (markdown.length === 0) {
    return null;
  }
  return {
    kind: 'symbol',
    markdown,
    word,
    ...(target ? { target } : {}),
  };
}

function hoverToMarkdown(hover: monacoNs.languages.Hover | null | undefined): string {
  if (!hover) {
    return '';
  }
  return hoverContentsToMarkdown(hover.contents);
}

function hoverContentsToMarkdown(raw: unknown): string {
  const list = Array.isArray(raw) ? raw : [raw];
  const parts: string[] = [];
  for (const item of list) {
    if (typeof item === 'string') {
      parts.push(item);
    } else if (isRecord(item) && typeof item.value === 'string') {
      parts.push(item.value);
    }
  }
  return parts.join('\n\n').trim();
}

function firstDefinitionTarget(results: unknown[], monaco: Monaco): HoverPeekTarget | undefined {
  for (const result of results) {
    for (const raw of flattenLocations(result)) {
      const location = parseDefinitionLocation(raw, monaco);
      if (location) {
        return location;
      }
    }
  }
  return undefined;
}

function flattenLocations(raw: unknown): unknown[] {
  if (Array.isArray(raw)) {
    return raw.flatMap(flattenLocations);
  }
  return raw == null ? [] : [raw];
}

function parseDefinitionLocation(raw: unknown, monaco: Monaco): HoverPeekTarget | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const uriValue = raw.uri ?? raw.targetUri;
  const rangeValue = raw.range ?? raw.targetSelectionRange ?? raw.targetRange;
  const uri = toMonacoUri(uriValue, monaco);
  const range = toHoverRange(rangeValue);
  if (!uri || !range) {
    return undefined;
  }
  const path = projectPathFromMonacoResource({
    scheme: uri.scheme,
    authority: uri.authority,
    path: decodeURIComponent(uri.path),
  });
  if (!path) {
    return undefined;
  }
  return { path, range };
}

function toMonacoUri(raw: unknown, monaco: Monaco): monacoNs.Uri | null {
  if (typeof raw === 'string') {
    return monaco.Uri.parse(raw);
  }
  if (monaco.Uri.isUri(raw)) {
    return raw;
  }
  return null;
}

function toHoverRange(raw: unknown): HoverPeekRange | null {
  if (!isRecord(raw)) {
    return null;
  }
  const startLineNumber = raw.startLineNumber;
  const startColumn = raw.startColumn;
  const endLineNumber = raw.endLineNumber;
  const endColumn = raw.endColumn;
  if (
    typeof startLineNumber !== 'number' ||
    typeof startColumn !== 'number' ||
    typeof endLineNumber !== 'number' ||
    typeof endColumn !== 'number'
  ) {
    return null;
  }
  return { startLineNumber, startColumn, endLineNumber, endColumn };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
