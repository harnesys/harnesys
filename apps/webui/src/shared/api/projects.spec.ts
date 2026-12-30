import { afterEach, describe, expect, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';
import { setCurrentOrgId } from './active-org';
import { projectQuery, projectQueryKey } from './projects';
import { listSourcesQuery } from './sources-queries';

function makeSource(id: string, name: string, path: string | null) {
  return {
    id,
    orgId: 'org-dedupe',
    name,
    path,
    pathKind: path === null ? null : 'local',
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

  test('resolves the surface host before the first sources fetch and shares the request', async () => {
    let sourceCalls = 0;
    let version = 1;
    const surfaceHosts: Array<string | null> = [];
    globalThis.fetch = Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        let url: string;
        if (typeof input === 'string') {
          url = input;
        } else if (input instanceof URL) {
          url = input.href;
        } else {
          url = input.url;
        }
        const headers = new Headers(init?.headers);
        if (url.endsWith('/active-host')) {
          return new Response(JSON.stringify({ hostId: 'host-1', version: 'test' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        sourceCalls += 1;
        const surfaceHost = headers.get('X-Surface-Host-Id');
        surfaceHosts.push(surfaceHost);
        return new Response(
          JSON.stringify({
            sources: [makeSource('src-1', `Repo v${version}`, surfaceHost ? '/tmp/repo' : null)],
          }),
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
    expect(sourceCalls).toBe(1);
    expect(surfaceHosts).toEqual(['host-1']);
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe('Repo v1');
    expect(projects[0]?.path).toBe('/tmp/repo');
    expect(sources.sources[0]?.name).toBe('Repo v1');

    version = 2;
    await queryClient.invalidateQueries({ queryKey: projectQueryKey });
    const refreshed = await queryClient.fetchQuery(projectQuery);
    expect(sourceCalls).toBe(2);
    expect(refreshed[0]?.name).toBe('Repo v2');
  });
});
