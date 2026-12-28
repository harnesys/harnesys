import { describe, expect, test } from 'bun:test';
import type { BrixContext, BrixEnv } from '@harnesys/brix';
import { Hono } from 'hono';
import { FakeClock, InMemoryOrgAddons, NoopCalls } from '../../application/addons/addons.fakes.ts';
import type {
  AddonCallOptions,
  RouteCallParams,
} from '../../domain/addons/ports/addon-call.port.ts';
import type { OrgAddonRow } from '../../domain/addons/ports/org-addon-repository.port.ts';
import {
  type AddonRouteMatch,
  AddonRouteTablePort,
} from '../../domain/addons/ports/route-table.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { PRINCIPAL_CONTEXT_KEY } from '../guards/session.guard.ts';
import { AddonPublicRoutesController } from './addon-public-routes.controller.ts';
import { AddonRoutesController } from './addon-routes.controller.ts';

const SENSITIVE_HEADERS = [
  'authorization',
  'cookie',
  'x-harnesys-ticket',
  'x-refresh-token',
  'proxy-authorization',
];

const REQUEST_BODY = JSON.stringify({ name: 'widget' });

function sensitiveRequestHeaders(): Record<string, string> {
  return {
    Authorization: 'Bearer secret',
    Cookie: 'session=secret',
    'X-Harnesys-Ticket': 'ticket-secret',
    'X-Refresh-Token': 'refresh-secret',
    'Proxy-Authorization': 'Basic secret',
    'X-Custom': 'keep',
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'Content-Length': String(Buffer.byteLength(REQUEST_BODY)),
  };
}

interface CapturedCall {
  orgId: string;
  addonId: string;
  params: RouteCallParams;
  opts: AddonCallOptions | undefined;
}

class RecordingCalls extends NoopCalls {
  readonly routeCalls: CapturedCall[] = [];

  override async callRoute(
    orgId: string,
    addonId: string,
    params: RouteCallParams,
    opts?: AddonCallOptions,
  ): Promise<{ status: number; headers: Record<string, string>; body: unknown }> {
    this.routeCalls.push({ orgId, addonId, params, opts });
    return { status: 200, headers: {}, body: { ok: true } };
  }
}

class FakeRouteTable extends AddonRouteTablePort {
  constructor(private readonly match: AddonRouteMatch) {
    super();
  }

  override resolve(): AddonRouteMatch | null {
    return this.match;
  }

  override list(): [] {
    return [];
  }
}

async function context(request: Request, principal?: Principal): Promise<BrixContext> {
  const app = new Hono<BrixEnv>();
  let captured: BrixContext | undefined;
  app.all('*', async (c) => {
    if (principal) {
      c.set(PRINCIPAL_CONTEXT_KEY, principal);
    }
    captured = c;
    return c.text('ok');
  });
  await app.request(request);
  if (!captured) {
    throw new Error('Failed to capture request context');
  }
  return captured;
}

function expectHeadersSanitized(headers: Record<string, string>): void {
  const names = Object.keys(headers).map((name) => name.toLowerCase());
  for (const sensitive of SENSITIVE_HEADERS) {
    expect(names).not.toContain(sensitive);
  }
  expect(headers['x-custom']).toBe('keep');
  expect(headers.accept).toBe('application/json');
  expect(headers['content-type']).toBe('application/json');
}

describe('AddonRoutesController request forwarding', () => {
  test('strips sensitive headers, preserves request data and passes user principal', async () => {
    const calls = new RecordingCalls();
    const principal: Principal = {
      kind: 'user',
      userId: 'user-1',
      orgId: 'org-1',
      capabilities: [],
      isHostAdmin: false,
    };
    const controller = new AddonRoutesController(
      new FakeRouteTable({
        routeId: 'route-1',
        params: {},
        role: 'member',
        exposure: 'org',
        bodyLimitKb: 64,
        requestSchema: undefined,
      }),
      calls,
    );
    const request = new Request(
      'http://localhost/api/orgs/org-1/addons/acme.tool/r/items?page=2&q=hello',
      {
        method: 'POST',
        headers: sensitiveRequestHeaders(),
        body: REQUEST_BODY,
      },
    );

    const response = await controller.post('org-1', 'acme.tool', await context(request, principal));

    expect(response.status).toBe(200);
    expect(calls.routeCalls).toHaveLength(1);
    const call = calls.routeCalls[0];
    expect(call).toBeDefined();
    if (!call) {
      return;
    }
    expect(call.orgId).toBe('org-1');
    expect(call.addonId).toBe('acme.tool');
    expect(call.opts).toEqual({ principal: { type: 'user', id: 'user-1' } });
    expect(call.params.routeId).toBe('route-1');
    expect(call.params.request.method).toBe('POST');
    expect(call.params.request.path).toBe('items');
    expect(call.params.request.query).toEqual({ page: '2', q: 'hello' });
    expect(call.params.request.body).toEqual({ name: 'widget' });
    expectHeadersSanitized(call.params.request.headers);
  });
});

describe('AddonPublicRoutesController request forwarding', () => {
  test('strips sensitive headers while preserving request data', async () => {
    const calls = new RecordingCalls();
    const orgAddons = new InMemoryOrgAddons();
    const row: OrgAddonRow = {
      orgId: 'org-1',
      addonId: 'acme.tool',
      version: '1.0.0',
      enabled: true,
      grantsJson: JSON.stringify([{ id: 'routes.public' }]),
      grantsDigest: 'digest',
      configJson: '{}',
      health: 'running',
      lastError: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    await orgAddons.upsert(row);
    const controller = new AddonPublicRoutesController(
      new FakeRouteTable({
        routeId: 'public-route-1',
        params: {},
        role: 'member',
        exposure: 'public',
        bodyLimitKb: 64,
        requestSchema: undefined,
      }),
      calls,
      orgAddons,
      new FakeClock(1_000),
    );
    const request = new Request(
      'http://localhost/api/addons/public/org-1/acme.tool/r/open?page=2&q=hello',
      {
        method: 'POST',
        headers: sensitiveRequestHeaders(),
        body: REQUEST_BODY,
      },
    );

    const response = await controller.post('org-1', 'acme.tool', await context(request));

    expect(response.status).toBe(200);
    expect(calls.routeCalls).toHaveLength(1);
    const call = calls.routeCalls[0];
    expect(call).toBeDefined();
    if (!call) {
      return;
    }
    expect(call.orgId).toBe('org-1');
    expect(call.addonId).toBe('acme.tool');
    expect(call.opts).toBeUndefined();
    expect(call.params.routeId).toBe('public-route-1');
    expect(call.params.request.method).toBe('POST');
    expect(call.params.request.path).toBe('open');
    expect(call.params.request.query).toEqual({ page: '2', q: 'hello' });
    expect(call.params.request.body).toEqual({ name: 'widget' });
    expect(call.params.request.rawBody).toBe(REQUEST_BODY);
    expectHeadersSanitized(call.params.request.headers);
  });
});
