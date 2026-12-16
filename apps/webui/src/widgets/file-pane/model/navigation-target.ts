import type * as monacoNs from 'monaco-editor';
import type { Monaco } from '@/shared/lib/monaco';

export interface NavigationTargetProbe {
  monaco: Monaco;
  model: monacoNs.editor.ITextModel;
  position: monacoNs.IPosition;
  token: monacoNs.CancellationToken;
}

export async function hasNavigationTarget(args: NavigationTargetProbe): Promise<boolean> {
  const [{ StandaloneServices }, { ILanguageFeaturesService }] = await Promise.all([
    import('monaco-editor/editor/standalone/browser/standaloneServices.js'),
    import('monaco-editor/editor/common/services/languageFeatures.js'),
  ]);
  const service = StandaloneServices.get(ILanguageFeaturesService);
  const providers = service.definitionProvider.ordered(args.model);
  if (providers.length === 0) {
    return false;
  }
  const position = new args.monaco.Position(args.position.lineNumber, args.position.column);
  const results = await Promise.all(
    providers.map(async (provider) => {
      try {
        return await provider.provideDefinition(args.model, position, args.token);
      } catch {
        return null;
      }
    }),
  );
  return results.some(hasLocation);
}

function hasLocation(raw: unknown): boolean {
  if (Array.isArray(raw)) {
    return raw.some(hasLocation);
  }
  return raw !== null && raw !== undefined;
}
