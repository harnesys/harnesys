import { pathToFileURL } from 'node:url';
import type { LspServerSpec } from 'harnesys';
import { LSP_CLIENT_CAPABILITIES } from './lsp-client-capabilities.ts';
import { isRecord } from './lsp-messages.ts';
import { enrichInitializationOptions, sessionSettings } from './lsp-session-config.ts';

export interface LspSessionInitialization {
  config: LspServerSpec;
  projectRoot: string;
  defaultRequestTimeoutMs: number;
  request(method: string, params: unknown, timeoutMs?: number): Promise<unknown>;
  notify(message: object): void;
  onCapabilities(capabilities: { pullDiagnostics: boolean; completion: boolean }): void;
}

export async function initializeLspSession(session: LspSessionInitialization): Promise<void> {
  const rootUri = pathToFileURL(session.projectRoot).href;
  const initializeResult = await session.request(
    'initialize',
    {
      processId: process.pid,
      rootUri,
      capabilities: LSP_CLIENT_CAPABILITIES,
      projectFolders: [{ uri: rootUri, name: 'project' }],
      initializationOptions: enrichInitializationOptions(session.config),
    },
    session.config.startupTimeoutMs ?? session.defaultRequestTimeoutMs,
  );
  const capabilities = isRecord(initializeResult) ? initializeResult.capabilities : undefined;
  session.onCapabilities({
    pullDiagnostics: isRecord(capabilities) && Boolean(capabilities.diagnosticProvider),
    completion: isRecord(capabilities) && isRecord(capabilities.completionProvider),
  });
  session.notify({ jsonrpc: '2.0', method: 'initialized', params: {} });
  session.notify({
    jsonrpc: '2.0',
    method: 'workspace/didChangeConfiguration',
    params: { settings: sessionSettings(session.config, session.projectRoot) },
  });
}
