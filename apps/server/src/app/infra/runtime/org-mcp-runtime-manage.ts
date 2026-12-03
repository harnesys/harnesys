import type { McpManagePort, McpServerInfo, StdioEntry, UrlEntry } from 'harnesys';
import type { McpVaultLookup } from '../../application/mcp/resolve-mcp-vault-placeholders.ts';
import type { OrgMcpPort } from '../../domain/mcp/org-mcp.port.ts';
import { orgMcpManageOf } from './packs/org-mcp-manage.port.ts';

export interface RuntimeMcpManageDeps {
  orgId: string;
  config: OrgMcpPort;
  invalidateBundle: () => Promise<void> | void;
  vaultLookup: McpVaultLookup;
  warn: (message: string) => void;
}

export interface RuntimeMcpTarget {
  listMcpServers(): Promise<McpServerInfo[]>;
  reloadMcp(serverId: string, entry: StdioEntry | UrlEntry | null): Promise<void>;
}

export interface RuntimeMcpManage {
  readonly manage: McpManagePort;
  attach(runtime: RuntimeMcpTarget): void;
}

/**
 * MCP manage bound to one runtime instance. Active runs must use this view:
 * routing back through the executor's ensure would wait for the very run that
 * is calling it once that runtime starts draining.
 */
export function runtimeMcpManageOf(deps: RuntimeMcpManageDeps): RuntimeMcpManage {
  let runtime: RuntimeMcpTarget | null = null;
  const current = (): RuntimeMcpTarget => {
    if (runtime === null) {
      throw new Error(`org runtime is not ready for MCP access: ${deps.orgId}`);
    }
    return runtime;
  };
  const manage = orgMcpManageOf({
    ...deps,
    listLive: async (): Promise<McpServerInfo[]> => current().listMcpServers(),
    runtime: async () => current(),
  });
  return {
    manage,
    attach: (value: RuntimeMcpTarget): void => {
      runtime = value;
    },
  };
}
