import { describe, expect, test } from 'bun:test';
import type { EffectiveGrants } from '../../../../domain/addons/permissions.ts';
import { PermissionDefinitionRegistry } from '../../dispatcher/permission-definitions.ts';
import { PermissionEngine } from '../../dispatcher/permission-engine.ts';
import {
  ADDON,
  callCtx,
  FakeAccounts,
  FakeBindings,
  FakeFetch,
  NullLogger,
} from '../spec-fakes.ts';
import { type AddonEgressOptions, evaluateAddonEgress } from './addon-egress.ts';
import { HttpHostService } from './http-service.ts';

class EgressOverrideHttpService extends HttpHostService {
  addresses: Array<{ address: string }> = [{ address: '93.184.216.34' }];
  override checkEgress(
    url: URL,
    allowedHosts: readonly string[] | null,
    options: AddonEgressOptions = {},
  ): Promise<string[]> {
    return Promise.resolve().then(() =>
      evaluateAddonEgress(url, allowedHosts, this.addresses, options),
    );
  }
}

const grants: EffectiveGrants = [{ id: 'http.fetch', scope: { hosts: ['api.github.com'] } }];
const insecureGrants: EffectiveGrants = [{ id: 'http.fetch', scope: { allowHttp: true } }];

describe('http service egress', () => {
  function service(): EgressOverrideHttpService {
    return new EgressOverrideHttpService(
      new FakeAccounts(),
      new FakeBindings({}),
      new PermissionEngine(new PermissionDefinitionRegistry()),
      new FakeFetch(),
      new NullLogger(),
    );
  }

  test('plain http is blocked', async () => {
    await expect(
      service().methods[0]?.handle(callCtx(grants), { url: 'http://api.github.com/x' }),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
  });

  test('a host outside the grant scope is blocked', async () => {
    await expect(
      service().methods[0]?.handle(callCtx(grants), { url: 'https://evil.com/x' }),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
  });

  test('private and metadata addresses are blocked', async () => {
    const svc = service();
    svc.addresses = [{ address: '169.254.169.254' }];
    await expect(
      svc.methods[0]?.handle(callCtx([{ id: 'http.fetch' }]), { url: 'https://api.github.com/x' }),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
  });

  test('allowHttp scope admits plain http', async () => {
    const svc = service();
    svc.addresses = [{ address: '93.184.216.34' }];
    const result = (await svc.methods[0]?.handle(callCtx(insecureGrants), {
      url: 'http://api.example.com/x',
    })) as { status: number };
    expect(result.status).toBe(200);
  });

  test('allowHttp scope admits private network addresses', async () => {
    const svc = service();
    svc.addresses = [{ address: '127.0.0.1' }];
    const result = (await svc.methods[0]?.handle(callCtx(insecureGrants), {
      url: 'http://127.0.0.1:3210/users',
    })) as { status: number };
    expect(result.status).toBe(200);
  });

  test('allowHttp false keeps private addresses blocked', async () => {
    const svc = service();
    svc.addresses = [{ address: '127.0.0.1' }];
    await expect(
      svc.methods[0]?.handle(callCtx([{ id: 'http.fetch' }]), { url: 'http://127.0.0.1/x' }),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
  });

  test('blocks IPv4-mapped IPv6 metadata address', async () => {
    const svc = service();
    svc.addresses = [{ address: '::ffff:169.254.169.254' }];
    await expect(
      svc.methods[0]?.handle(callCtx([{ id: 'http.fetch' }]), { url: 'https://api.github.com/x' }),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
  });

  test('passes pinned addresses to fetcher and rejects redirect to disallowed host', async () => {
    const pinnedCalls: Array<readonly string[] | undefined> = [];
    const fetcher = new FakeFetch();
    fetcher.fetch = (url, _init, pinned) => {
      pinnedCalls.push(pinned);
      if (url.hostname === 'api.github.com') {
        return Promise.resolve(
          new Response(null, {
            status: 302,
            headers: { location: 'https://evil.com/secret' },
          }),
        );
      }
      return Promise.resolve(new Response('should-not-run', { status: 200 }));
    };
    const svc = new EgressOverrideHttpService(
      new FakeAccounts(),
      new FakeBindings({}),
      new PermissionEngine(new PermissionDefinitionRegistry()),
      fetcher,
      new NullLogger(),
    );
    await expect(
      svc.methods[0]?.handle(callCtx(grants), { url: 'https://api.github.com/redirect' }),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
    expect(pinnedCalls).toEqual([['93.184.216.34']]);
  });

  test('aborts oversized streaming response before reading the entire body', async () => {
    let chunksPulled = 0;
    let cancelled = false;
    const fetcher = new FakeFetch();
    fetcher.fetch = () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksPulled += 1;
          controller.enqueue(new Uint8Array(2 * 1024 * 1024));
        },
        cancel() {
          cancelled = true;
        },
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    };
    const svc = new EgressOverrideHttpService(
      new FakeAccounts(),
      new FakeBindings({}),
      new PermissionEngine(new PermissionDefinitionRegistry()),
      fetcher,
      new NullLogger(),
    );
    await expect(
      svc.methods[0]?.handle(callCtx([{ id: 'http.fetch' }]), {
        url: 'https://api.github.com/big',
      }),
    ).rejects.toMatchObject({ reason: 'invalid_response' });
    expect(cancelled).toBe(true);
    expect(chunksPulled).toBeLessThanOrEqual(6);
  });
});

describe('http service auth injection', () => {
  const authGrants: EffectiveGrants = [{ id: 'http.fetch' }, { id: 'accounts.use' }];

  function service(
    accounts: FakeAccounts,
    bindings: FakeBindings,
    fetcher: FakeFetch,
  ): EgressOverrideHttpService {
    return new EgressOverrideHttpService(
      accounts,
      bindings,
      new PermissionEngine(new PermissionDefinitionRegistry()),
      fetcher,
      new NullLogger(),
    );
  }

  test('injects the bearer header; token never appears in the result', async () => {
    const accounts = new FakeAccounts();
    const fetcher = new FakeFetch();
    const svc = service(
      accounts,
      new FakeBindings({ [`org1:${ADDON}:github`]: ['acc-1'] }),
      fetcher,
    );
    const result = await svc.methods[0]?.handle(callCtx(authGrants), {
      url: 'https://api.github.com/user',
      auth: { connection: 'github', scheme: 'bearer' },
    });
    expect(fetcher.inits[0]?.headers.authorization).toBe('Bearer canary-token');
    expect(JSON.stringify(result)).not.toContain('canary-token');
    expect(accounts.accessCalls).toEqual(['acc-1']);
    expect(accounts.reports).toHaveLength(0);
  });

  test('auto-reports on 401', async () => {
    const accounts = new FakeAccounts();
    const fetcher = new FakeFetch();
    fetcher.status = 401;
    const svc = service(
      accounts,
      new FakeBindings({ [`org1:${ADDON}:github`]: ['acc-1'] }),
      fetcher,
    );
    const result = (await svc.methods[0]?.handle(callCtx(authGrants), {
      url: 'https://api.github.com/user',
      auth: { connection: 'github', scheme: 'bearer' },
    })) as { status: number };
    expect(result.status).toBe(401);
    expect(accounts.reports).toEqual([
      { orgId: 'org1', accountId: 'acc-1', code: 'invalid_credentials' },
    ]);
  });
});
