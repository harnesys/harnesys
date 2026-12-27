import { readOrgLspFile, withSourceLspOverride } from '../../domain/lsp/org-lsp-file.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import type { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { type ResolvedLspServer, resolveLspServers } from './server-resolution.ts';

export interface LspConfigDeps {
  layout: HostFsLayoutPort;
  plugins: PluginRegistryPort;
  runtime: PluginRuntimePort;
  sources: SourceRegistryPort;
}

export async function resolveLspConfig(
  deps: LspConfigDeps,
  orgId: string,
  sourceId?: string,
): Promise<ResolvedLspServer[]> {
  const orgFile = readOrgLspFile(deps.layout.lspConfigPath(orgId));
  const file =
    sourceId === undefined
      ? orgFile
      : withSourceLspOverride(
          orgFile,
          (await deps.sources.findById(orgId, sourceId))?.lspJson,
          `sources/${sourceId}/lsp_json`,
        );
  const disabled = new Set(
    (await deps.plugins.listDisabledServers(orgId)).map(
      (entry) => `plugin:${entry.pluginName}:${entry.serverId}`,
    ),
  );
  const bundle = await deps.runtime.bundle(orgId);
  const approved = [];
  for (const entry of bundle.lspServers) {
    const rawId = entry.serverId.split(':').slice(2).join(':');
    const approvals = await deps.plugins.approvals(orgId, entry.plugin);
    if (approvals.includes(rawId)) {
      approved.push(entry);
    }
  }
  return resolveLspServers(file.servers, approved, disabled);
}
