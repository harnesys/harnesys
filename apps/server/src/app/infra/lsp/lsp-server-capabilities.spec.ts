import { describe, expect, test } from 'bun:test';
import { lspServerCapabilities, NO_LSP_SERVER_CAPABILITIES } from './lsp-server-capabilities.ts';

describe('lspServerCapabilities', () => {
  test('reports no capabilities for invalid initialize results', () => {
    expect(lspServerCapabilities(undefined)).toEqual(NO_LSP_SERVER_CAPABILITIES);
    expect(lspServerCapabilities({})).toEqual(NO_LSP_SERVER_CAPABILITIES);
    expect(lspServerCapabilities({ capabilities: null })).toEqual(NO_LSP_SERVER_CAPABILITIES);
  });

  test('reads advertised providers including object-valued capabilities', () => {
    expect(
      lspServerCapabilities({
        capabilities: {
          diagnosticProvider: { interFileDependencies: false },
          completionProvider: { triggerCharacters: ['.'] },
          hoverProvider: true,
          definitionProvider: { workDoneProgress: true },
          referencesProvider: {},
        },
      }),
    ).toEqual({
      pullDiagnostics: true,
      completion: true,
      hover: true,
      definition: true,
      references: true,
    });
  });

  test('treats missing or false providers as unsupported', () => {
    expect(
      lspServerCapabilities({
        capabilities: {
          hoverProvider: true,
          diagnosticProvider: {},
        },
      }),
    ).toEqual({
      pullDiagnostics: true,
      completion: false,
      hover: true,
      definition: false,
      references: false,
    });
    expect(
      lspServerCapabilities({
        capabilities: {
          hoverProvider: false,
          definitionProvider: false,
          referencesProvider: false,
        },
      }),
    ).toEqual(NO_LSP_SERVER_CAPABILITIES);
  });
});
