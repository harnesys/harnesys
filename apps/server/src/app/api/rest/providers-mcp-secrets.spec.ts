import { describe, expect, test } from 'bun:test';
import {
  createGuardContext,
  ForbiddenException,
  type GuardContext,
  getGuardClasses,
} from '@harnesys/brix';
import type { ProviderPublic } from '@harnesys/studio-shared';
import { DeleteOrgMcpServerUseCase } from '../../application/mcp/delete-org-mcp-server.use-case.ts';
import { GetOrgMcpUseCase } from '../../application/mcp/get-org-mcp.use-case.ts';
import {
  GetOrgMcpConfigUseCase,
  REDACTED_MCP_SECRET,
} from '../../application/mcp/get-org-mcp-config.use-case.ts';
import { ReloadOrgMcpUseCase } from '../../application/mcp/reload-org-mcp.use-case.ts';
import { RestartOrgMcpServerUseCase } from '../../application/mcp/restart-org-mcp-server.use-case.ts';
import { SetOrgMcpServerStateUseCase } from '../../application/mcp/set-org-mcp-server-state.use-case.ts';
import { UpsertOrgMcpServerUseCase } from '../../application/mcp/upsert-org-mcp-server.use-case.ts';
import { CreateProviderUseCase } from '../../application/providers/create-provider.use-case.ts';
import { CreateProviderModelUseCase } from '../../application/providers/create-provider-model.use-case.ts';
import { DeleteProviderUseCase } from '../../application/providers/delete-provider.use-case.ts';
import { DeleteProviderModelUseCase } from '../../application/providers/delete-provider-model.use-case.ts';
import { DiscoverProviderModelsUseCase } from '../../application/providers/discover-provider-models.use-case.ts';
import { ExportProvidersUseCase } from '../../application/providers/export-providers.use-case.ts';
import { GetProviderUseCase } from '../../application/providers/get-provider.use-case.ts';
import { ImportProvidersUseCase } from '../../application/providers/import-providers.use-case.ts';
import { ListProvidersUseCase } from '../../application/providers/list-providers.use-case.ts';
import { OllamaModelInfoUseCase } from '../../application/providers/ollama-model-info.use-case.ts';
import { ProbeProviderModelUseCase } from '../../application/providers/probe-provider-model.use-case.ts';
import { REDACTED_HEADER_VALUE } from '../../application/providers/provider.helpers.ts';
import { UpdateProviderUseCase } from '../../application/providers/update-provider.use-case.ts';
import { UpdateProviderModelUseCase } from '../../application/providers/update-provider-model.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { type OrgRole, ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { OrgMcpPort } from '../../domain/mcp/org-mcp.port.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';
import { PRINCIPAL_CONTEXT_KEY } from '../guards/session.guard.ts';
import { McpController } from './mcp.controller.ts';
import { ProvidersController } from './providers.controller.ts';

const ORG_ID = 'org-secrets-test';

function principalFor(role: OrgRole | 'secret_reader'): UserPrincipal {
  if (role === 'secret_reader') {
    return {
      kind: 'user',
      userId: 'user-secret-reader',
      orgId: ORG_ID,
      capabilities: ['org.read', 'secret.read'],
      isHostAdmin: false,
    };
  }
  return {
    kind: 'user',
    userId: `user-${role}`,
    orgId: ORG_ID,
    capabilities: [...ROLE_PRESETS[role]],
    isHostAdmin: role === 'owner',
  };
}

function guardContext(url: string, principal: UserPrincipal): GuardContext {
  const ctx = createGuardContext(new Request(url));
  ctx.set(PRINCIPAL_CONTEXT_KEY, principal);
  return ctx;
}

describe('ProvidersController secret gating and header masking', () => {
  const providerWithSecrets: ProviderPublic = {
    id: 'prov-1',
    name: 'OpenAI Custom',
    driver: 'openai',
    apiUrl: 'https://api.example.com/v1',
    hasKey: true,
    apiKeySecretName: 'openai-key',
    headers: {
      Authorization: 'Bearer super-secret-token',
      'X-Custom-Key': 'sk-live-12345',
    },
    enabled: true,
    maxConcurrent: 4,
    rateLimits: null,
    models: [],
  };

  function makeController() {
    const listProviders: ListProvidersUseCase = Object.assign(
      Object.create(ListProvidersUseCase.prototype),
      { execute: async () => [providerWithSecrets] },
    );
    const getProvider: GetProviderUseCase = Object.assign(
      Object.create(GetProviderUseCase.prototype),
      { execute: async () => providerWithSecrets },
    );
    const exportProviders: ExportProvidersUseCase = Object.assign(
      Object.create(ExportProvidersUseCase.prototype),
      {
        execute: async () => ({
          version: 1 as const,
          exportedAt: '2026-01-01T00:00:00.000Z',
          providers: [],
        }),
      },
    );

    return new ProvidersController(
      listProviders,
      getProvider,
      Object.create(CreateProviderUseCase.prototype),
      Object.create(UpdateProviderUseCase.prototype),
      Object.create(DeleteProviderUseCase.prototype),
      exportProviders,
      Object.create(ImportProvidersUseCase.prototype),
      Object.create(DiscoverProviderModelsUseCase.prototype),
      Object.create(CreateProviderModelUseCase.prototype),
      Object.create(UpdateProviderModelUseCase.prototype),
      Object.create(DeleteProviderModelUseCase.prototype),
      Object.create(ProbeProviderModelUseCase.prototype),
      Object.create(OllamaModelInfoUseCase.prototype),
    );
  }

  test('GET /providers/export requires OrgUpdateGuard and rejects viewer/operator with 403', () => {
    const guards = getGuardClasses(ProvidersController, 'export').map((guard) => guard.name);
    expect(guards).toContain(OrgUpdateGuard.name);

    const guard = new OrgUpdateGuard();
    const url = `http://localhost/api/orgs/${ORG_ID}/providers/export`;

    for (const role of ['viewer', 'operator'] as const) {
      expect(() => guard.canActivate(guardContext(url, principalFor(role)))).toThrow(
        ForbiddenException,
      );
    }
    for (const role of ['admin', 'owner'] as const) {
      expect(guard.canActivate(guardContext(url, principalFor(role)))).toBe(true);
    }
  });

  test('GET /providers and GET /providers/:id mask header values for viewer/operator and preserve for admin/owner/secret.read', async () => {
    const controller = makeController();

    for (const role of ['viewer', 'operator'] as const) {
      const principal = principalFor(role);
      const list = await controller.list(ORG_ID, principal);
      expect(list[0]?.headers).toEqual({
        Authorization: REDACTED_HEADER_VALUE,
        'X-Custom-Key': REDACTED_HEADER_VALUE,
      });
      expect(JSON.stringify(list)).not.toContain('super-secret-token');
      expect(JSON.stringify(list)).not.toContain('sk-live-12345');

      const single = await controller.get(ORG_ID, 'prov-1', principal);
      expect(single.headers).toEqual({
        Authorization: REDACTED_HEADER_VALUE,
        'X-Custom-Key': REDACTED_HEADER_VALUE,
      });
      expect(JSON.stringify(single)).not.toContain('super-secret-token');
    }

    for (const role of ['admin', 'owner', 'secret_reader'] as const) {
      const principal = principalFor(role);
      const list = await controller.list(ORG_ID, principal);
      expect(list[0]?.headers).toEqual({
        Authorization: 'Bearer super-secret-token',
        'X-Custom-Key': 'sk-live-12345',
      });

      const single = await controller.get(ORG_ID, 'prov-1', principal);
      expect(single.headers).toEqual({
        Authorization: 'Bearer super-secret-token',
        'X-Custom-Key': 'sk-live-12345',
      });
    }
  });
});

describe('McpController GET /mcp/config env and headers masking', () => {
  function makeController() {
    const mcpPort: OrgMcpPort = Object.assign(Object.create(OrgMcpPort.prototype), {
      listConfig: () => ({
        servers: [
          {
            serverId: 'org-stdio',
            enabled: true,
            transport: 'stdio' as const,
            command: 'npx',
            args: ['-y', '@example/mcp'],
            env: {
              API_TOKEN: 'org-stdio-secret-token',
              DB_PASS: 'org-db-pass',
            },
            connected: false,
            toolCount: 0,
          },
          {
            serverId: 'org-http',
            enabled: true,
            transport: 'http' as const,
            url: 'https://mcp.example.com',
            headers: {
              Authorization: 'Bearer org-http-secret',
            },
            connected: false,
            toolCount: 0,
          },
        ],
      }),
    });

    const pluginRuntime: PluginRuntimePort = Object.assign(
      Object.create(PluginRuntimePort.prototype),
      {
        bundle: async () => ({
          entries: [
            {
              record: { name: 'demo-plugin' },
              ir: {
                grants: [],
                components: [
                  {
                    kind: 'mcp-server',
                    status: 'native',
                    spec: {
                      serverId: 'srv',
                      config: {
                        type: 'http',
                        url: 'https://plugin-mcp.example.com',
                        headers: { 'X-Plugin-Token': 'plugin-header-secret' },
                      },
                    },
                  },
                ],
              },
            },
          ],
          mcpJson: {
            mcpServers: {
              'plugin:demo-plugin:srv': {
                url: 'https://plugin-mcp.example.com',
                headers: { 'X-Plugin-Token': 'plugin-header-secret' },
                env: { PLUGIN_KEY: 'plugin-env-secret' },
              },
            },
          },
        }),
      },
    );

    const plugins: PluginRegistryPort = Object.assign(Object.create(PluginRegistryPort.prototype), {
      listDisabledServers: async () => [],
    });

    const executor: LocalExecutorPort = Object.assign(Object.create(LocalExecutorPort.prototype), {
      listMcpServers: async () => [],
    });

    const getConfig = new GetOrgMcpConfigUseCase(mcpPort, pluginRuntime, plugins, executor);
    return new McpController(
      Object.create(GetOrgMcpUseCase.prototype),
      getConfig,
      Object.create(UpsertOrgMcpServerUseCase.prototype),
      Object.create(DeleteOrgMcpServerUseCase.prototype),
      Object.create(SetOrgMcpServerStateUseCase.prototype),
      Object.create(ReloadOrgMcpUseCase.prototype),
      Object.create(RestartOrgMcpServerUseCase.prototype),
    );
  }

  test('masks env and headers values for viewer/operator while preserving keys and server metadata', async () => {
    const controller = makeController();

    for (const role of ['viewer', 'operator'] as const) {
      const res = await controller.config(ORG_ID, principalFor(role));
      expect(res.servers).toHaveLength(3);

      const stdio = res.servers.find((s) => s.serverId === 'org-stdio');
      expect(stdio?.command).toBe('npx');
      expect(stdio?.args).toEqual(['-y', '@example/mcp']);
      expect(stdio?.env).toEqual({
        API_TOKEN: REDACTED_MCP_SECRET,
        DB_PASS: REDACTED_MCP_SECRET,
      });

      const http = res.servers.find((s) => s.serverId === 'org-http');
      expect(http?.url).toBe('https://mcp.example.com');
      expect(http?.headers).toEqual({ Authorization: REDACTED_MCP_SECRET });

      const pluginSrv = res.servers.find((s) => s.serverId === 'plugin:demo-plugin:srv');
      expect(pluginSrv?.headers).toEqual({ 'X-Plugin-Token': REDACTED_MCP_SECRET });
      expect(pluginSrv?.env).toEqual({ PLUGIN_KEY: REDACTED_MCP_SECRET });

      const serialized = JSON.stringify(res);
      expect(serialized).not.toContain('org-stdio-secret-token');
      expect(serialized).not.toContain('org-db-pass');
      expect(serialized).not.toContain('org-http-secret');
      expect(serialized).not.toContain('plugin-header-secret');
      expect(serialized).not.toContain('plugin-env-secret');
    }
  });

  test('preserves raw env and headers for admin, owner, and secret.read callers', async () => {
    const controller = makeController();

    for (const role of ['admin', 'owner', 'secret_reader'] as const) {
      const res = await controller.config(ORG_ID, principalFor(role));

      const stdio = res.servers.find((s) => s.serverId === 'org-stdio');
      expect(stdio?.env).toEqual({
        API_TOKEN: 'org-stdio-secret-token',
        DB_PASS: 'org-db-pass',
      });

      const http = res.servers.find((s) => s.serverId === 'org-http');
      expect(http?.headers).toEqual({ Authorization: 'Bearer org-http-secret' });

      const pluginSrv = res.servers.find((s) => s.serverId === 'plugin:demo-plugin:srv');
      expect(pluginSrv?.headers).toEqual({ 'X-Plugin-Token': 'plugin-header-secret' });
      expect(pluginSrv?.env).toEqual({ PLUGIN_KEY: 'plugin-env-secret' });
    }
  });
});
