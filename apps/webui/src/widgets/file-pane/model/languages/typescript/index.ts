import type { LanguageFeaturePack } from '../types';
import { tsImportLinks } from './imports';
import { tsSemanticTokens } from './semantic-tokens';

export const typescriptLanguageFeatures: LanguageFeaturePack = {
  languageIds: ['typescript', 'javascript'],
  links: tsImportLinks,
  semanticTokens: tsSemanticTokens,
};
