import { pathToFileURL } from 'node:url';
import type { LspServerSpec } from 'harnesys';
import { LSP_CLIENT_CAPABILITIES } from './lsp-client-capabilities.ts';
import {
  type LspServerCapabilities,
  lspServerCapabilities,
} from './lsp-server-capabilities.ts';
import { enrichInitializationOptions, sessionSettings } from './lsp-session-config.ts';

export interface LspSessionInitialization {
  config: LspServerSpec;
  projectRoot: string;
  defaultRequestTimeoutMs: number;
  request(method: string, params: unknown, timeoutMs?: number): Promise<unknown>;
  notify(message: object): void;
  onCapabilities(capabilities: LspServerCapabilities): void;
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
  session.onCapabilities(lspServerCapabilities(initializeResult));
  session.notify({ jsonrpc: '2.0', method: 'initialized', params: {} });
  session.notify({
    jsonrpc: '2.0',
    method: 'workspace/didChangeConfiguration',
    params: { settings: sessionSettings(session.config, session.projectRoot) },
  });
}
