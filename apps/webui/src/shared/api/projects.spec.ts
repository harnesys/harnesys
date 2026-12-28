import { afterEach, describe, expect, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';
import { setCurrentOrgId } from './active-org';
import { projectQuery, projectQueryKey } from './projects';
import { listSourcesQuery } from './sources-queries';

function makeSource(id: string, name: string) {
  return {
    id,
    orgId: 'org-dedupe',
    name,
    path: '/tmp/repo',
    pathKind: 'local',
    createdAt: '2026-01-01T00:00:00.000Z',
    isDefault: false,
    distribution: { kind: 'local-host', hostId: 'host-1' },
    capabilities: { read: true, write: true },
    vcs: null,
  };
}

describe('projectQuery and listSourcesQuery deduplication', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setCurrentOrgId(null);
  });

  test('shares a single HTTP fetch between projectQuery and listSourcesQuery and refreshes on invalidation', async () => {
    let calls = 0;
    let version = 1;
    globalThis.fetch = Object.assign(
      async () => {
        calls += 1;
        return new Response(
          JSON.stringify({ sources: [makeSource('src-1', `Repo v${version}`)] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
      { preconnect: originalFetch.preconnect },
    );

    const queryClient = new QueryClient();
    setCurrentOrgId('org-dedupe');

    const [projects, sources] = await Promise.all([
      queryClient.fetchQuery(projectQuery),
      queryClient.fetchQuery(listSourcesQuery('org-dedupe')),
    ]);
    expect(calls).toBe(1);
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe('Repo v1');
    expect(sources.sources[0]?.name).toBe('Repo v1');

    version = 2;
    await queryClient.invalidateQueries({ queryKey: projectQueryKey });
    const refreshed = await queryClient.fetchQuery(projectQuery);
    expect(calls).toBe(2);
    expect(refreshed[0]?.name).toBe('Repo v2');
  });
});
