import type { OrgLspListResponse } from '@harnesys/contracts';
import type { OrgLspFile } from '../../domain/lsp/org-lsp-file.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import {
  appendPluginServers,
  buildCatalog,
  type HasBinary,
  type ListablePluginServer,
  toLspListResponse,
} from './lsp-status.ts';

export interface BuildLspViewInput {
  orgId: string;
  file: OrgLspFile;
  runtime: PluginRuntimePort;
  plugins: PluginRegistryPort;
  includeRaw: boolean;
  hasBinary: HasBinary;
}

export async function buildLspView(input: BuildLspViewInput): Promise<OrgLspListResponse> {
  const { orgId, file, runtime, plugins, includeRaw, hasBinary } = input;
  const response = toLspListResponse(file, includeRaw, hasBinary);
  const bundle = await runtime.bundle(orgId);
  const disabledKeys = new Set(
    (await plugins.listDisabledServers(orgId)).map(
      (entry) => `plugin:${entry.pluginName}:${entry.serverId}`,
    ),
  );
  const pluginServers: ListablePluginServer[] = await Promise.all(
    bundle.lspServers.map(async (entry) => ({
      ...entry,
      granted: (await plugins.approvals(orgId, entry.plugin)).includes(rawServerId(entry.serverId)),
      disabled: entry.disabled || disabledKeys.has(entry.serverId),
    })),
  );
  appendPluginServers(response, pluginServers, file.servers, hasBinary);
  response.catalog = buildCatalog(file, response.servers, hasBinary);
  return response;
}

export function rawServerId(serverId: string): string {
  return serverId.split(':').slice(2).join(':');
}
