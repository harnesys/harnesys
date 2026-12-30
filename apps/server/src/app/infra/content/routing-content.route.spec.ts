import { describe, expect, test } from 'bun:test';
import type { OrgExecutionSnapshot } from '@harnesys/contracts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { contentRouteTarget, findSourceForContentRoute } from './routing-content.route.ts';

describe('contentRouteTarget', () => {
  test('proxies host-bound sources to the bound host', async () => {
    expect(
      contentRouteTarget({
        localHostId: 'relay',
        distribution: { kind: 'host-bound', hostId: 'macbook' },
      }),
    ).toEqual({ kind: 'fleet', hostId: 'macbook' });
  });

  test('keeps host-bound sources local on the bound host', async () => {
    expect(
      contentRouteTarget({
        localHostId: 'macbook',
        distribution: { kind: 'host-bound', hostId: 'macbook' },
      }),
    ).toEqual({ kind: 'local' });
  });

  test('keeps unbound sources on the local host', async () => {
    expect(
      contentRouteTarget({
        localHostId: 'relay',
        distribution: {
          kind: 'addon-cloud',
          addonId: 'harnesys.google-drive',
          sourceKindId: 'google-drive',
          remoteFolderId: 'folder-1',
          accountId: '00000000-0000-4000-8000-000000000001',
        },
      }),
    ).toEqual({ kind: 'local' });
  });

  test('routes ssh sources to their connection regardless of ready hosts', async () => {
    expect(
      contentRouteTarget({
        localHostId: 'relay',
        distribution: {
          kind: 'ssh',
          connectionId: '00000000-0000-4000-8000-000000000002',
          remotePath: '/srv/app',
        },
        readyHostIds: ['relay', 'worker-1'],
      }),
    ).toEqual({
      kind: 'ssh',
      connectionId: '00000000-0000-4000-8000-000000000002',
      remotePath: '/srv/app',
    });
  });
});

describe('findSourceForContentRoute', () => {
  const localSource: SourceRecord = {
    id: 'src-1',
    orgId: 'org-1',
    name: 'Local',
    description: null,
    distribution: { kind: 'host-bound', hostId: 'macbook' },
    uiVisibility: 'org',
    isDefault: false,
    vcs: null,
    availability: { hostIds: [] },
    lspJson: null,
    fingerprintJson: null,
    createdAt: '2026-10-09T00:00:00.000Z',
    updatedAt: '2026-10-09T00:00:00.000Z',
  };

  const snapshot: OrgExecutionSnapshot = {
    schemaVersion: 2,
    revision: 4,
    runtime: {
      skillsSourceAutoLoad: true,
      skillsEnabled: true,
      skillsPolicy: 'open',
      maxConcurrentRuns: null,
      orgDailyBudgetUsd: null,
      workflowAgentConcurrency: 16,
      workflowsEnabled: true,
      timezone: 'UTC',
      browser: { defaultEngine: 'auto' },
      webSearch: { provider: 'duckduckgo', searxngUrl: '', maxResults: 8 },
      autoMode: { enabled: false, modelId: '', prompt: '' },
    },
    agents: [],
    providers: [],
    models: [],
    fileAccessRules: [],
    sources: [
      {
        id: 'src-1',
        orgId: 'org-1',
        name: 'MB WS',
        description: null,
        distribution: { kind: 'host-bound', hostId: 'macbook' },
        uiVisibility: 'org',
        isDefault: false,
        vcs: null,
        availability: { hostIds: [] },
        createdAt: '2026-10-09T00:00:00.000Z',
        updatedAt: '2026-10-09T00:00:00.000Z',
      },
    ],
    repositoryWorktrees: [],
    hosts: [],
    connections: [],
  };

  test('prefers local registry over snapshot', async () => {
    const found = await findSourceForContentRoute({
      orgId: 'org-1',
      sourceId: 'src-1',
      local: localSource,
      snapshot,
    });
    expect(found?.name).toBe('Local');
  });

  test('falls back to execution snapshot when worker local sources are empty', async () => {
    const found = await findSourceForContentRoute({
      orgId: 'org-1',
      sourceId: 'src-1',
      local: null,
      snapshot,
    });
    expect(found?.name).toBe('MB WS');
    expect(found?.distribution).toEqual({ kind: 'host-bound', hostId: 'macbook' });
  });

  test('returns null when source is absent from both local registry and snapshot', async () => {
    expect(
      await findSourceForContentRoute({
        orgId: 'org-1',
        sourceId: 'missing',
        local: null,
        snapshot,
      }),
    ).toBeNull();
  });
});
