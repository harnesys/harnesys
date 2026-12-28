import type * as monacoNs from 'monaco-editor';
import { readProjectFileText } from '@/shared/api/files';
import { detectLanguage, monacoLanguageId } from '@/shared/lib/editor-languages';
import { projectPathFromMonacoResource } from '@/shared/lib/monaco-project-path';
import { type MonacoApi, toMonacoLocations } from './lsp-converters';

function languageForPath(path: string): string {
  return monacoLanguageId(detectLanguage(path) ?? 'plaintext');
}

function findExistingModel(monaco: MonacoApi, path: string): monacoNs.editor.ITextModel | null {
  const direct = monaco.editor.getModel(monaco.Uri.parse(`file:///${path}`));
  if (direct) {
    return direct;
  }
  const suffix = `/${path}`;
  return (
    monaco.editor.getModels().find((model) => model.uri.path.endsWith(suffix)) ??
    monaco.editor.getModels().find((model) => model.uri.path === `/${path}`) ??
    null
  );
}

export async function ensureLocationModels(
  monaco: MonacoApi,
  locations: monacoNs.languages.Location[],
  sourceId: string,
  worktreeId?: string,
): Promise<monacoNs.languages.Location[]> {
  const out: monacoNs.languages.Location[] = [];
  for (const location of locations) {
    const path = projectPathFromMonacoResource({
      scheme: location.uri.scheme,
      authority: location.uri.authority,
      path: decodeURIComponent(location.uri.path),
    });
    if (!path) {
      continue;
    }
    let model = findExistingModel(monaco, path);
    if (!model) {
      try {
        const content = await readProjectFileText(sourceId, path, worktreeId);
        model = monaco.editor.createModel(
          content,
          languageForPath(path),
          monaco.Uri.parse(`file:///${path}`),
        );
      } catch {
        continue;
      }
    }
    out.push({ uri: model.uri, range: location.range });
  }
  return out;
}

export async function toOpenableLocations(
  raw: unknown,
  monaco: MonacoApi,
  sourceId: string,
  worktreeId?: string,
): Promise<monacoNs.languages.Location[]> {
  return ensureLocationModels(monaco, toMonacoLocations(raw, monaco), sourceId, worktreeId);
}
