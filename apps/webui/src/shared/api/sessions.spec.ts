import { afterEach, describe, expect, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';
import { setCurrentOrgId } from './active-org';
import { clearAccess, setAccess } from './session';
import { currentUserQuery, currentUserQueryKey } from './sessions';

function currentUser(capabilities: string[]) {
  return {
    userId: 'u-1',
    login: 'mike',
    name: 'Mike',
    avatar: null,
    color: null,
    role: 'owner',
    capabilities,
    twoFactorEnabled: false,
    screenLockTimeoutSec: null,
  };
}

describe('currentUserQuery', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearAccess();
    setCurrentOrgId(null);
  });

  test('caches and sends session/me per organization', async () => {
    const sentOrgIds: Array<string | null> = [];
    globalThis.fetch = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        const orgId = headers.get('X-Org-Id');
        sentOrgIds.push(orgId);
        return new Response(JSON.stringify(currentUser(orgId === 'org-a' ? ['desk.read'] : [])), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
      { preconnect: originalFetch.preconnect },
    );

    setAccess('access-token');
    setCurrentOrgId('org-a');
    const queryClient = new QueryClient();

    const forOrgA = await queryClient.fetchQuery(currentUserQuery('org-a'));
    const forOrgB = await queryClient.fetchQuery(currentUserQuery('org-b'));

    expect(forOrgA.capabilities).toEqual(['desk.read']);
    expect(forOrgB.capabilities).toEqual([]);
    expect(sentOrgIds).toEqual(['org-a', 'org-b']);
    expect(currentUserQueryKey('org-a')).not.toEqual(currentUserQueryKey('org-b'));
  });
});
