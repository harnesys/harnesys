import { isRecord } from './lsp-messages.ts';

export type LspPositionalMethod =
  | 'textDocument/definition'
  | 'textDocument/references'
  | 'textDocument/hover'
  | 'textDocument/completion';

export interface LspServerCapabilities {
  pullDiagnostics: boolean;
  completion: boolean;
  hover: boolean;
  definition: boolean;
  references: boolean;
}

export const NO_LSP_SERVER_CAPABILITIES: LspServerCapabilities = {
  pullDiagnostics: false,
  completion: false,
  hover: false,
  definition: false,
  references: false,
};

export function lspServerCapabilities(initializeResult: unknown): LspServerCapabilities {
  const capabilities =
    isRecord(initializeResult) && isRecord(initializeResult.capabilities)
      ? initializeResult.capabilities
      : {};
  return {
    pullDiagnostics: Boolean(capabilities.diagnosticProvider),
    completion: isRecord(capabilities.completionProvider),
    hover: Boolean(capabilities.hoverProvider),
    definition: Boolean(capabilities.definitionProvider),
    references: Boolean(capabilities.referencesProvider),
  };
}
