import { describe, expect, test } from 'bun:test';
import { HttpException } from '@harnesys/brix';
import type { ProxyRequest } from '@harnesys/contracts';
import { WORKER_CONTENT_PATH } from '../../domain/content/worker-content.protocol.ts';
import {
  FleetHubPort,
  type ProxyHttpRequest,
  type ProxyHttpResult,
} from '../../domain/fleet/fleet-hub.port.ts';
import {
  FleetContentProxyAdapter,
  isAllowlistedContentApi,
} from './fleet-content-proxy.adapter.ts';

function stubHub(
  onProxy?: (orgId: string, nodeId: string, req: ProxyHttpRequest) => ProxyHttpResult,
): FleetHubPort {
  return Object.assign(Object.create(FleetHubPort.prototype), {
    hasPeer: () => true,
    requestHttpProxy: async (orgId: string, nodeId: string, req: ProxyHttpRequest) => {
      if (onProxy) {
        return onProxy(orgId, nodeId, req);
      }
      return {
        status: 200,
        body: Buffer.from(JSON.stringify({ ok: true }), 'utf8').toString('base64'),
        contentType: 'application/json',
        headers: null,
      };
    },
  });
}

describe('isAllowlistedContentApi', () => {
  test('allows exact anchored content and worktree API paths', () => {
    for (const op of ['tree', 'read', 'write', 'mkdir', 'remove', 'stat']) {
      expect(isAllowlistedContentApi(`/api/orgs/org-1/sources/src-1/content/${op}`)).toBe(true);
      expect(
        isAllowlistedContentApi(`/api/orgs/org-1/sources/src-1/content/${op}?relPath=a.txt`),
      ).toBe(true);
    }
    expect(isAllowlistedContentApi('/api/orgs/org-1/sources/src-1/worktrees')).toBe(true);
    expect(isAllowlistedContentApi('/api/orgs/org-1/sources/src-1/worktrees?state=ready')).toBe(
      true,
    );
  });

  test('rejects arbitrary prefixed, traversal, or non-allowlisted paths', () => {
    const disallowed = [
      '/evil/api/orgs/org-1/sources/src-1/content/read',
      '/prefix/api/orgs/org-1/sources/src-1/worktrees',
      'https://attacker.test/api/orgs/org-1/sources/src-1/content/read',
      '/api/orgs/org-1/sources/src-1/content/import',
      '/api/orgs/org-1/sources/src-1/content/download',
      '/api/orgs/org-1/sources/src-1/content/read/extra',
      '/api/orgs/org-1/sources/src-1/worktrees/extra',
      '/api/orgs/../sources/src-1/content/read',
      '/api/orgs/org-1/sources/src-1/content/read\0',
      '/api/fleet/nodes',
    ];
    for (const path of disallowed) {
      expect(isAllowlistedContentApi(path)).toBe(false);
    }
  });
});

describe('FleetContentProxyAdapter', () => {
  test('rejects prefixed paths with 403 PROXY_PATH_DENIED', async () => {
    const adapter = new FleetContentProxyAdapter(stubHub());
    let caught: unknown = null;
    try {
      await adapter.requestProxy('org-1', 'node-1', {
        method: 'GET',
        path: '/evil/api/orgs/org-1/sources/src-1/content/read',
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).status).toBe(403);
    expect((caught as HttpException).errorCode).toBe('PROXY_PATH_DENIED');
  });

  test('rejects invalid HTTP methods at runtime', async () => {
    const adapter = new FleetContentProxyAdapter(stubHub());
    const invalidRequest: ProxyRequest = JSON.parse(
      JSON.stringify({ method: 'TRACE', path: WORKER_CONTENT_PATH }),
    );
    let caught: unknown = null;
    try {
      await adapter.requestProxy('org-1', 'node-1', invalidRequest);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).status).toBe(400);
  });

  test('forwards allowlisted content API and worker-content requests', async () => {
    const calls: Array<{ orgId: string; nodeId: string; req: ProxyHttpRequest }> = [];
    const adapter = new FleetContentProxyAdapter(
      stubHub((orgId, nodeId, req) => {
        calls.push({ orgId, nodeId, req });
        return {
          status: 200,
          body: Buffer.from(JSON.stringify({ proxied: true }), 'utf8').toString('base64'),
          contentType: 'application/json',
          headers: null,
        };
      }),
    );

    const res1 = await adapter.requestProxy('org-1', 'node-1', {
      method: 'POST',
      path: WORKER_CONTENT_PATH,
      body: '{}',
      contentType: 'application/json',
    });
    expect(res1.status).toBe(200);

    const res2 = await adapter.requestProxy('org-1', 'node-1', {
      method: 'GET',
      path: '/api/orgs/org-1/sources/src-1/worktrees',
    });
    expect(res2.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.orgId).toBe('org-1');
    expect(calls[0]?.req.path).toBe(WORKER_CONTENT_PATH);
    expect(calls[1]?.orgId).toBe('org-1');
    expect(calls[1]?.req.path).toBe('/api/orgs/org-1/sources/src-1/worktrees');
  });
});
