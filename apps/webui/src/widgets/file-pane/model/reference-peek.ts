import type * as monacoNs from 'monaco-editor';
import { ensureLocationModels } from '@/features/lsp-bridge';
import type { Monaco } from '@/shared/lib/monaco';
import { projectPathFromMonacoResource } from '@/shared/lib/monaco-project-path';

export interface ReferencePeekAnchor {
  x: number;
  y: number;
}

export interface ReferencePeekTrigger {
  monaco: Monaco;
  model: monacoNs.editor.ITextModel;
  position: monacoNs.IPosition;
  word: string;
  anchor: ReferencePeekAnchor;
}

export interface ReferencePeekRequest extends ReferencePeekTrigger {
  projectId: string;
  worktreeId?: string;
  sourcePath: string;
}

export interface ReferenceRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export interface ReferencePeekItem {
  key: string;
  path: string;
  uri: monacoNs.Uri;
  range: ReferenceRange;
  lineText: string;
}

export interface QueryReferencesArgs {
  monaco: Monaco;
  model: monacoNs.editor.ITextModel;
  position: monacoNs.IPosition;
  sourceId: string;
  worktreeId?: string;
  token: monacoNs.CancellationToken;
}

export async function queryReferences(args: QueryReferencesArgs): Promise<ReferencePeekItem[]> {
  const [{ StandaloneServices }, { ILanguageFeaturesService }] = await Promise.all([
    import('monaco-editor/editor/standalone/browser/standaloneServices.js'),
    import('monaco-editor/editor/common/services/languageFeatures.js'),
  ]);
  const service = StandaloneServices.get(ILanguageFeaturesService);
  const providers = service.referenceProvider.ordered(args.model);
  if (providers.length === 0) {
    return [];
  }
  const position = new args.monaco.Position(args.position.lineNumber, args.position.column);
  const results = await Promise.all(
    providers.map(async (provider) => {
      try {
        const locations = await provider.provideReferences(
          args.model,
          position,
          { includeDeclaration: true },
          args.token,
        );
        return locations ?? [];
      } catch {
        return [];
      }
    }),
  );
  const locations = await ensureLocationModels(
    args.monaco,
    results.flat(),
    args.sourceId,
    args.worktreeId,
  );
  const seen = new Set<string>();
  const items: ReferencePeekItem[] = [];
  for (const location of locations) {
    const path = projectPathFromMonacoResource(location.uri);
    if (!path) {
      continue;
    }
    const range: ReferenceRange = {
      startLineNumber: location.range.startLineNumber,
      startColumn: location.range.startColumn,
      endLineNumber: location.range.endLineNumber,
      endColumn: location.range.endColumn,
    };
    const key = `${location.uri.toString()}:${range.startLineNumber}:${range.startColumn}:${range.endLineNumber}:${range.endColumn}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const model = args.monaco.editor.getModel(location.uri);
    const lineText =
      model && range.startLineNumber >= 1 && range.startLineNumber <= model.getLineCount()
        ? model.getLineContent(range.startLineNumber)
        : '';
    items.push({ key, path, uri: location.uri, range, lineText });
  }
  items.sort(
    (left, right) =>
      left.path.localeCompare(right.path) ||
      left.range.startLineNumber - right.range.startLineNumber ||
      left.range.startColumn - right.range.startColumn,
  );
  return items;
}
