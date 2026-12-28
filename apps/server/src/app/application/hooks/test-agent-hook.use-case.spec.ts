import { describe, expect, test } from 'bun:test';
import type { HookHttpFetch } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { HookHttpFetchPort } from '../../domain/http/hook-http-fetch.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';
import { createHookHttpFetch } from '../../infra/http/egress-guard.ts';
import { TestAgentHookUseCase } from './test-agent-hook.use-case.ts';

function stubPort<T extends object>(ctor: { prototype: T }, impl: Partial<T> = {}): T {
  return Object.assign(Object.create(ctor.prototype) as T, impl);
}

function fakeAgent(): AgentRecord {
  const now = new Date().toISOString();
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'Tester',
    role: 'engineer',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: { permissions: { 'tool:fetch': 'allow' } },
    hooks: [],
    createdAt: now,
    updatedAt: now,
  };
}

class StubHookHttpFetchPort extends HookHttpFetchPort {
  constructor(private readonly fn: HookHttpFetch) {
    super();
  }
  override fetch(): HookHttpFetch {
    return this.fn;
  }
}

function makeUseCase(customFetch?: HookHttpFetch): TestAgentHookUseCase {
  const agent = fakeAgent();
  const agents = stubPort(AgentRegistryPort, {
    findById: async () => agent,
    list: async () => [agent],
  });
  const sources = stubPort(SourceRegistryPort, {
    findDefaultSource: async () => null,
  });
  const layout = stubPort(HostFsLayoutPort, {
    orgWorkspaceSourcePath: () => '/tmp',
  });
  const machineConfig = stubPort(MachineConfigPort, {
    get: () => ({ id: 'host-1' }) as never,
  });

  return new TestAgentHookUseCase(
    agents,
    stubPort(LlmProviderPort),
    stubPort(LlmModelPort),
    stubPort(SecretStorePort),
    layout,
    machineConfig,
    sources,
    stubPort(SourceLocationPort),
    stubPort(ModelCallLedgerPort),
    undefined,
    customFetch !== undefined ? new StubHookHttpFetchPort(customFetch) : undefined,
  );
}

describe('TestAgentHookUseCase SSRF protection', () => {
  test('rejects loopback, metadata, private IP, and IPv4-mapped IPv6 hook URLs', async () => {
    const useCase = makeUseCase(createHookHttpFetch());
    const blockedUrls = [
      'http://127.0.0.1:47474/api/health',
      'http://169.254.169.254/latest/meta-data/',
      'https://10.0.0.1/internal',
      'https://[::ffff:127.0.0.1]/secret',
      'https://[0:0:0:0:0:0:0:1]/secret',
      'https://[fe80::1]/secret',
    ];
    for (const url of blockedUrls) {
      const response = await useCase.execute({
        orgId: 'org-1',
        agentId: 'agent-1',
        body: {
          hook: {
            id: 'h1',
            event: 'Stop',
            handler: { type: 'http', url },
          },
        },
      });
      expect(response.status).toBe('failed');
      expect(response.output).toBeUndefined();
      expect(response.diagnostics[0]?.message).toContain('egress blocked');
    }
  });

  test('rejects HTTP hook redirect hop to private metadata IP', async () => {
    const seenUrls: string[] = [];
    const guardedFetch = createHookHttpFetch({
      lookup: async (host) =>
        host === 'public.example.com'
          ? [{ address: '93.184.216.34' }]
          : [{ address: '169.254.169.254' }],
      fetchImpl: async (url) => {
        seenUrls.push(url.toString());
        return new Response(null, {
          status: 302,
          headers: { location: 'https://169.254.169.254/latest/meta-data/' },
        });
      },
    });
    const useCase = makeUseCase(guardedFetch);

    const response = await useCase.execute({
      orgId: 'org-1',
      agentId: 'agent-1',
      body: {
        hook: {
          id: 'h2',
          event: 'Stop',
          handler: { type: 'http', url: 'https://public.example.com/hook' },
        },
      },
    });
    expect(seenUrls).toEqual(['https://public.example.com/hook']);
    expect(response.status).toBe('failed');
    expect(response.diagnostics[0]?.message).toContain('egress blocked');
  });
});
