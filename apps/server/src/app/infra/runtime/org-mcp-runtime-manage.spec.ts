import { expect, test } from 'bun:test';
import type {
  ListOrgMcpConfigResponse,
  McpConfigServer,
  McpLastCheck,
  UpsertOrgMcpServerBody,
} from '@harnesys/contracts';
import type { McpServerInfo, StdioEntry, UrlEntry } from 'harnesys';
import { OrgMcpPort } from '../../domain/mcp/org-mcp.port.ts';
import { type RuntimeMcpTarget, runtimeMcpManageOf } from './org-mcp-runtime-manage.ts';

const SCOPE = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

class FakeMcpConfig extends OrgMcpPort {
  removed: string[] = [];

  listConfig(_orgId: string): ListOrgMcpConfigResponse {
    return { servers: [] };
  }

  upsert(_orgId: string, _serverId: string, _body: UpsertOrgMcpServerBody): McpConfigServer {
    throw new Error('not used');
  }

  remove(_orgId: string, serverId: string): void {
    this.removed.push(serverId);
  }

  setEnabled(): ListOrgMcpConfigResponse {
    throw new Error('not used');
  }

  setLastCheck(_orgId: string, _serverId: string, _check: McpLastCheck): void {}
}

class FakeRuntime implements RuntimeMcpTarget {
  lists = 0;
  reloads: string[] = [];

  async listMcpServers(): Promise<McpServerInfo[]> {
    this.lists += 1;
    return [];
  }

  async reloadMcp(serverId: string, _entry: StdioEntry | UrlEntry | null): Promise<void> {
    this.reloads.push(serverId);
  }
}

test('runtime-bound MCP manage uses the attached runtime without asking the cache', async () => {
  const runtime = new FakeRuntime();
  const config = new FakeMcpConfig();
  const manage = runtimeMcpManageOf({
    orgId: 'org-1',
    config,
    invalidateBundle: () => {},
    vaultLookup: async () => null,
    warn: () => {},
  });
  manage.attach(runtime);

  expect(await manage.manage.list(SCOPE)).toEqual([]);
  await manage.manage.remove(SCOPE, 'server-1');

  expect(runtime.lists).toBe(1);
  expect(runtime.reloads).toEqual(['server-1']);
  expect(config.removed).toEqual(['server-1']);
});

test('runtime-bound MCP manage reports an unattached runtime instead of reopening it', async () => {
  const manage = runtimeMcpManageOf({
    orgId: 'org-1',
    config: new FakeMcpConfig(),
    invalidateBundle: () => {},
    vaultLookup: async () => null,
    warn: () => {},
  });
  await expect(manage.manage.list(SCOPE)).rejects.toThrow(
    'org runtime is not ready for MCP access: org-1',
  );
});
