import { pathToFileURL } from 'node:url';
import type { LspServerSpec } from 'harnesys';
import { resolveWorkspaceConfiguration, sessionSettings } from './lsp-session-config.ts';
import type { LspStdioTransport } from './lsp-stdio-transport.ts';

export interface LspServerRequest {
  transport: LspStdioTransport;
  config: LspServerSpec;
  projectRoot: string;
  id: unknown;
  method: string;
  params: unknown;
}

export function respondToLspServerRequest(request: LspServerRequest): void {
  const { transport, config, projectRoot, id, method, params } = request;
  if (method === 'workspace/configuration') {
    const settings = sessionSettings(config, projectRoot);
    transport.write({
      jsonrpc: '2.0',
      id,
      result: resolveWorkspaceConfiguration(settings, params),
    });
    return;
  }
  if (method === 'workspace/workspaceFolders') {
    transport.write({
      jsonrpc: '2.0',
      id,
      result: [{ uri: pathToFileURL(projectRoot).href, name: 'project' }],
    });
    return;
  }
  if (
    method === 'window/workDoneProgress/create' ||
    method === 'client/registerCapability' ||
    method === 'client/unregisterCapability'
  ) {
    transport.write({ jsonrpc: '2.0', id, result: null });
    return;
  }
  transport.write({
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `method not supported: ${method}` },
  });
}
