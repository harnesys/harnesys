import type * as monacoNs from 'monaco-editor';
import type { Monaco } from '@/shared/lib/monaco';

export interface LanguageLinkMatch {
  raw: string;
  startColumn: number;
  endColumn: number;
}

export interface LanguageLinkContext {
  projectId: string;
  filePath: string;
}

export interface LanguageLinkSupport {
  findMatches(line: string): LanguageLinkMatch[];
  resolveTarget(context: LanguageLinkContext, match: LanguageLinkMatch): Promise<string | null>;
}

export interface LanguageSemanticTokensSupport {
  tokenTypes: readonly string[];
  provide(monaco: Monaco, model: monacoNs.editor.ITextModel): Uint32Array;
}

export interface LanguageFeaturePack {
  languageIds: readonly string[];
  links?: LanguageLinkSupport;
  semanticTokens?: LanguageSemanticTokensSupport;
}
