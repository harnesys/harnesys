import type * as monacoNs from 'monaco-editor';
import { monacoLanguageId } from '@/shared/lib/editor-languages';
import { htmlLanguageFeatures } from './html';
import type {
  LanguageFeaturePack,
  LanguageLinkMatch,
  LanguageLinkSupport,
  LanguageSemanticTokensSupport,
} from './types';
import { typescriptLanguageFeatures } from './typescript';

const FEATURE_PACKS: readonly LanguageFeaturePack[] = [
  typescriptLanguageFeatures,
  htmlLanguageFeatures,
];

const FEATURES_BY_MONACO_ID = new Map<string, LanguageFeaturePack>();
for (const pack of FEATURE_PACKS) {
  for (const languageId of pack.languageIds) {
    FEATURES_BY_MONACO_ID.set(monacoLanguageId(languageId), pack);
  }
}

export interface LanguageFeatureEntry {
  monacoLanguageId: string;
  features: LanguageFeaturePack;
}

export interface LanguageLinkHit {
  support: LanguageLinkSupport;
  match: LanguageLinkMatch;
}

export interface LanguageSemanticTokensEntry {
  monacoLanguageId: string;
  support: LanguageSemanticTokensSupport;
}

export function languageFeatureEntries(): readonly LanguageFeatureEntry[] {
  return [...FEATURES_BY_MONACO_ID.entries()].map(([monacoLanguageIdValue, features]) => ({
    monacoLanguageId: monacoLanguageIdValue,
    features,
  }));
}

export function semanticTokensEntries(): readonly LanguageSemanticTokensEntry[] {
  const entries: LanguageSemanticTokensEntry[] = [];
  for (const [monacoLanguageIdValue, features] of FEATURES_BY_MONACO_ID) {
    if (features.semanticTokens) {
      entries.push({
        monacoLanguageId: monacoLanguageIdValue,
        support: features.semanticTokens,
      });
    }
  }
  return entries;
}

export function findLanguageLinkAt(
  model: monacoNs.editor.ITextModel,
  position: monacoNs.IPosition,
): LanguageLinkHit | null {
  if (position.lineNumber < 1 || position.lineNumber > model.getLineCount()) {
    return null;
  }
  const support = FEATURES_BY_MONACO_ID.get(model.getLanguageId())?.links;
  if (!support) {
    return null;
  }
  const line = model.getLineContent(position.lineNumber);
  const match = support
    .findMatches(line)
    .find((item) => position.column >= item.startColumn && position.column < item.endColumn);
  return match ? { support, match } : null;
}
