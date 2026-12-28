import { describe, expect, test } from 'bun:test';
import type { BrixContext, BrixEnv } from '@harnesys/brix';
import { Hono } from 'hono';
import { FakeClock, InMemoryOrgAddons, NoopCalls } from '../../application/addons/addons.fakes.ts';
import type {
  AddonCallOptions,
  RouteCallParams,
} from '../../domain/addons/ports/addon-call.port.ts';
import {
  type AddonRouteMatch,
  AddonRouteTablePort,
} from '../../domain/addons/ports/route-table.port.ts';
import { AddonPublicRoutesController } from './addon-public-routes.controller.ts';
import { AddonRoutesController } from './addon-routes.controller.ts';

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

async function context(request: Request): Promise<BrixContext> {
  const app = new Hono<BrixEnv>();
  let captured: BrixContext | undefined;
  app.all('*', async (c) => {
    captured = c;
    return c.text('ok');
  });
  await app.request(request);
  if (!captured) {
    throw new Error('Failed to capture request context');
  }
  return captured;
}

function chunkedStream(
  chunks: string[],
  onChunkRead?: (index: number) => void,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks[index];
      if (next === undefined) {
        controller.close();
        return;
      }
      onChunkRead?.(index);
      index += 1;
      controller.enqueue(encoder.encode(next));
    },
  });
}

async function buildPublicController(match: AddonRouteMatch) {
  const calls = new RecordingCalls();
  const orgAddons = new InMemoryOrgAddons();
  await orgAddons.upsert({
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
  });
  const controller = new AddonPublicRoutesController(
    new FakeRouteTable(match),
    calls,
    orgAddons,
    new FakeClock(1_000),
  );
  return { controller, calls };
}

describe('Addon routes streaming readBody and requestSchema enforcement', () => {
  const requiredSchema = {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string' } },
  };

  test('reads Transfer-Encoding: chunked bodies without Content-Length on both controllers', async () => {
    const orgCalls = new RecordingCalls();
    const orgController = new AddonRoutesController(
      new FakeRouteTable({
        routeId: 'r-org',
        params: {},
        role: 'member',
        exposure: 'org',
        bodyLimitKb: 4,
        requestSchema: requiredSchema,
      }),
      orgCalls,
    );
    const orgReq = new Request('http://localhost/api/orgs/org-1/addons/acme.tool/r/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' },
      body: chunkedStream(['{"na', 'me":"chunk', 'ed-org"}']),
    });
    const orgRes = await orgController.post('org-1', 'acme.tool', await context(orgReq));
    expect(orgRes.status).toBe(200);
    expect(orgCalls.routeCalls[0]?.params.request.body).toEqual({ name: 'chunked-org' });

    const { controller: pubController, calls: pubCalls } = await buildPublicController({
      routeId: 'r-pub',
      params: {},
      role: 'member',
      exposure: 'public',
      bodyLimitKb: 4,
      requestSchema: requiredSchema,
    });
    const pubReq = new Request('http://localhost/api/addons/public/org-1/acme.tool/r/hook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' },
      body: chunkedStream(['{"na', 'me":"chunk', 'ed-pub"}']),
    });
    const pubRes = await pubController.post('org-1', 'acme.tool', await context(pubReq));
    expect(pubRes.status).toBe(200);
    expect(pubCalls.routeCalls[0]?.params.request.body).toEqual({ name: 'chunked-pub' });
    expect(pubCalls.routeCalls[0]?.params.request.rawBody).toBe('{"name":"chunked-pub"}');
  });

  test('rejects oversized streaming bodies incrementally with 413 on both controllers', async () => {
    const orgCalls = new RecordingCalls();
    const orgController = new AddonRoutesController(
      new FakeRouteTable({
        routeId: 'r-org',
        params: {},
        role: 'member',
        exposure: 'org',
        bodyLimitKb: 1,
        requestSchema: undefined,
      }),
      orgCalls,
    );
    let orgChunksRead = 0;
    const oversizedChunks = Array.from({ length: 10 }, () => 'a'.repeat(600));
    const orgReq = new Request('http://localhost/api/orgs/org-1/addons/acme.tool/r/items', {
      method: 'POST',
      headers: { 'Content-Length': '10' },
      body: chunkedStream(oversizedChunks, () => {
        orgChunksRead += 1;
      }),
    });
    await expect(
      orgController.post('org-1', 'acme.tool', await context(orgReq)),
    ).rejects.toMatchObject({ status: 413 });
    expect(orgChunksRead).toBeLessThan(oversizedChunks.length);
    expect(orgCalls.routeCalls).toHaveLength(0);

    const { controller: pubController, calls: pubCalls } = await buildPublicController({
      routeId: 'r-pub',
      params: {},
      role: 'member',
      exposure: 'public',
      bodyLimitKb: 1,
      requestSchema: undefined,
    });
    let pubChunksRead = 0;
    const pubReq = new Request('http://localhost/api/addons/public/org-1/acme.tool/r/hook', {
      method: 'POST',
      body: chunkedStream(oversizedChunks, () => {
        pubChunksRead += 1;
      }),
    });
    await expect(
      pubController.post('org-1', 'acme.tool', await context(pubReq)),
    ).rejects.toMatchObject({ status: 413 });
    expect(pubChunksRead).toBeLessThan(oversizedChunks.length);
    expect(pubCalls.routeCalls).toHaveLength(0);
  });

  test('rejects declared oversized Content-Length early with 413', async () => {
    const orgController = new AddonRoutesController(
      new FakeRouteTable({
        routeId: 'r-org',
        params: {},
        role: 'member',
        exposure: 'org',
        bodyLimitKb: 1,
        requestSchema: undefined,
      }),
      new RecordingCalls(),
    );
    const req = new Request('http://localhost/api/orgs/org-1/addons/acme.tool/r/items', {
      method: 'POST',
      headers: { 'Content-Length': '4096' },
      body: 'small',
    });
    await expect(
      orgController.post('org-1', 'acme.tool', await context(req)),
    ).rejects.toMatchObject({
      status: 413,
    });
  });

  test('validates requestSchema on POST/PUT/PATCH even when body is empty or missing', async () => {
    const orgController = new AddonRoutesController(
      new FakeRouteTable({
        routeId: 'r-org',
        params: {},
        role: 'member',
        exposure: 'org',
        bodyLimitKb: 4,
        requestSchema: requiredSchema,
      }),
      new RecordingCalls(),
    );
    for (const [method, invoke] of [
      ['POST', (c: BrixContext) => orgController.post('org-1', 'acme.tool', c)],
      ['PUT', (c: BrixContext) => orgController.put('org-1', 'acme.tool', c)],
      ['PATCH', (c: BrixContext) => orgController.patch('org-1', 'acme.tool', c)],
    ] as const) {
      const req = new Request('http://localhost/api/orgs/org-1/addons/acme.tool/r/items', {
        method,
      });
      await expect(invoke(await context(req))).rejects.toMatchObject({ status: 400 });
    }

    const { controller: pubController } = await buildPublicController({
      routeId: 'r-pub',
      params: {},
      role: 'member',
      exposure: 'public',
      bodyLimitKb: 4,
      requestSchema: requiredSchema,
    });
    const pubReq = new Request('http://localhost/api/addons/public/org-1/acme.tool/r/hook', {
      method: 'POST',
    });
    await expect(
      pubController.post('org-1', 'acme.tool', await context(pubReq)),
    ).rejects.toMatchObject({ status: 400 });

    const getReq = new Request('http://localhost/api/orgs/org-1/addons/acme.tool/r/items', {
      method: 'GET',
    });
    const getRes = await orgController.get('org-1', 'acme.tool', await context(getReq));
    expect(getRes.status).toBe(200);
  });
});
