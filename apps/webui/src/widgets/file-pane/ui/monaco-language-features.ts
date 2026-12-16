import { toOpenableLocations } from '@/features/lsp-bridge';
import type { Monaco } from '@/shared/lib/monaco';
import {
  findLanguageLinkAt,
  languageFeatureEntries,
  semanticTokensEntries,
} from '../model/languages/registry';
import { getMonacoProjectContext } from './monaco-project-context';

let registered = false;

export async function ensureMonacoLanguageFeatures(monaco: Monaco): Promise<void> {
  if (registered) {
    return;
  }
  registered = true;
  const [{ StandaloneServices }, { IConfigurationService }] = await Promise.all([
    import('monaco-editor/editor/standalone/browser/standaloneServices.js'),
    import('monaco-editor/platform/configuration/common/configuration.js'),
  ]);
  const configuration = StandaloneServices.get(IConfigurationService);
  configuration.updateValues([['editor.semanticHighlighting.enabled', true]]);
  const semanticEntries = semanticTokensEntries();
  await Promise.all(
    semanticEntries.map(({ monacoLanguageId }) =>
      monaco.editor.colorize('', monacoLanguageId, { tabSize: 2 }).catch(() => ''),
    ),
  );
  for (const entry of semanticEntries) {
    monaco.languages.registerDocumentSemanticTokensProvider(entry.monacoLanguageId, {
      getLegend() {
        return { tokenTypes: [...entry.support.tokenTypes], tokenModifiers: [] };
      },
      releaseDocumentSemanticTokens() {},
      provideDocumentSemanticTokens(model) {
        return { data: entry.support.provide(monaco, model) };
      },
    });
  }
  for (const entry of languageFeatureEntries()) {
    if (!entry.features.links) {
      continue;
    }
    monaco.languages.registerDefinitionProvider(entry.monacoLanguageId, {
      provideDefinition: async (model, position) => {
        const context = getMonacoProjectContext();
        if (!context) {
          return null;
        }
        const hit = findLanguageLinkAt(model, position);
        if (!hit) {
          return null;
        }
        const target = await hit.support.resolveTarget(context, hit.match);
        if (!target) {
          return null;
        }
        const locations = await toOpenableLocations([{ path: target }], monaco, context.projectId);
        return locations.length > 0 ? locations : null;
      },
    });
  }
}
