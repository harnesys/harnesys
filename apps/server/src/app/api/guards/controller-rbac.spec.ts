import 'reflect-metadata';
import { beforeAll, describe, expect, test } from 'bun:test';
import { DEFAULT_GUARD_POLICY } from '@harnesys/contracts';
import {
  type ControllerRbacHarness,
  createControllerRbacHarness,
} from './controller-rbac.harness.ts';
import { ORG_A } from './org-isolation.fixtures.ts';

describe('controller RBAC HTTP guard enforcement (P04 / HIGH-02)', () => {
  let harness: ControllerRbacHarness;

  beforeAll(async () => {
    harness = await createControllerRbacHarness();
  });

  test('ModePresetsController blocks cross-org access and viewer mutations while allowing reads and agent-manager mutations', async () => {
    const createBody = { id: 'review', name: 'Review' };
    const updateBody = { name: 'Review Updated' };

    // Cross-org owner (ORG_B) is rejected on every route of ORG_A.
    for (const [method, path, body] of [
      ['GET', `/orgs/${ORG_A}/mode-presets`, undefined],
      ['POST', `/orgs/${ORG_A}/mode-presets`, createBody],
      ['PATCH', `/orgs/${ORG_A}/mode-presets/review`, updateBody],
      ['DELETE', `/orgs/${ORG_A}/mode-presets/review`, undefined],
    ] as const) {
      const res = await harness.request('orgBOwner', method, path, body);
      expect(res.status).toBe(403);
      expect(harness.executed()).toEqual([]);
    }

    // Viewer can list but cannot mutate.
    expect((await harness.request('viewer', 'GET', `/orgs/${ORG_A}/mode-presets`)).status).toBe(
      200,
    );
    expect(harness.executed()).toEqual(['modePresets.list']);
    for (const [method, path, body] of [
      ['POST', `/orgs/${ORG_A}/mode-presets`, createBody],
      ['PATCH', `/orgs/${ORG_A}/mode-presets/review`, updateBody],
      ['DELETE', `/orgs/${ORG_A}/mode-presets/review`, undefined],
    ] as const) {
      const res = await harness.request('viewer', method, path, body);
      expect(res.status).toBe(403);
      expect(harness.executed()).toEqual([]);
    }

    // Operator, admin, and owner (all carry agent.manage) can read and mutate.
    for (const actor of ['operator', 'admin', 'owner'] as const) {
      expect((await harness.request(actor, 'GET', `/orgs/${ORG_A}/mode-presets`)).status).toBe(200);
      expect(
        (await harness.request(actor, 'POST', `/orgs/${ORG_A}/mode-presets`, createBody)).status,
      ).toBe(201);
      expect(
        (await harness.request(actor, 'PATCH', `/orgs/${ORG_A}/mode-presets/review`, updateBody))
          .status,
      ).toBe(200);
      expect(
        (await harness.request(actor, 'DELETE', `/orgs/${ORG_A}/mode-presets/review`)).status,
      ).toBe(204);
    }
  });

  test('ContentGuardController blocks viewer and operator on all mutations while allowing GET and admin/owner mutations', async () => {
    const reads = [
      `/orgs/${ORG_A}/content-guard`,
      `/orgs/${ORG_A}/content-guard/findings`,
      `/orgs/${ORG_A}/content-guard/releases`,
    ] as const;
    const mutations: Array<[string, string, unknown?]> = [
      ['PUT', `/orgs/${ORG_A}/content-guard`, DEFAULT_GUARD_POLICY],
      ['POST', `/orgs/${ORG_A}/content-guard/scan`, { text: 'hello world' }],
      ['POST', `/orgs/${ORG_A}/content-guard/trusted-paths`, { path: 'https://example.com' }],
      ['DELETE', `/orgs/${ORG_A}/content-guard/findings`],
      ['POST', `/orgs/${ORG_A}/content-guard/findings/f-1/release`],
      ['DELETE', `/orgs/${ORG_A}/content-guard/findings/f-1/release`],
      ['DELETE', `/orgs/${ORG_A}/content-guard/releases/abc123`],
    ];

    for (const actor of ['viewer', 'operator'] as const) {
      for (const path of reads) {
        expect((await harness.request(actor, 'GET', path)).status).toBe(200);
      }
      for (const [method, path, body] of mutations) {
        const res = await harness.request(actor, method, path, body);
        expect(res.status).toBe(403);
        expect(harness.executed()).toEqual([]);
      }
    }

    for (const actor of ['admin', 'owner'] as const) {
      for (const [method, path, body] of mutations) {
        const res = await harness.request(actor, method, path, body);
        expect(res.status).toBe(200);
        expect(harness.executed()).toHaveLength(1);
      }
    }

    // Cross-org access is blocked.
    expect((await harness.request('orgBOwner', 'GET', reads[0])).status).toBe(403);
    expect(
      (
        await harness.request(
          'orgBOwner',
          'PUT',
          `/orgs/${ORG_A}/content-guard`,
          DEFAULT_GUARD_POLICY,
        )
      ).status,
    ).toBe(403);
  });

  test('PermissionRulesController and FileRulesController block viewer and operator mutations while allowing GET and admin/owner mutations', async () => {
    const permBody = { kind: 'shell-cmd', pattern: 'ls', effect: 'allow' };
    const fileBody = { pathPattern: '/workspace/src/**', action: 'read', effect: 'allow' };

    for (const actor of ['viewer', 'operator'] as const) {
      expect((await harness.request(actor, 'GET', `/orgs/${ORG_A}/permission-rules`)).status).toBe(
        200,
      );
      expect((await harness.request(actor, 'GET', `/orgs/${ORG_A}/file-rules`)).status).toBe(200);

      for (const [method, path, body] of [
        ['POST', `/orgs/${ORG_A}/permission-rules`, permBody],
        ['DELETE', `/orgs/${ORG_A}/permission-rules/r-1`, undefined],
        ['POST', `/orgs/${ORG_A}/file-rules`, fileBody],
        ['DELETE', `/orgs/${ORG_A}/file-rules/r-1`, undefined],
      ] as const) {
        const res = await harness.request(actor, method, path, body);
        expect(res.status).toBe(403);
        expect(harness.executed()).toEqual([]);
      }
    }

    for (const actor of ['admin', 'owner'] as const) {
      expect(
        (await harness.request(actor, 'POST', `/orgs/${ORG_A}/permission-rules`, permBody)).status,
      ).toBe(204);
      expect(
        (await harness.request(actor, 'DELETE', `/orgs/${ORG_A}/permission-rules/r-1`)).status,
      ).toBe(204);
      expect(
        (await harness.request(actor, 'POST', `/orgs/${ORG_A}/file-rules`, fileBody)).status,
      ).toBe(201);
      expect((await harness.request(actor, 'DELETE', `/orgs/${ORG_A}/file-rules/r-1`)).status).toBe(
        204,
      );
    }
  });

  test('AppsController and AccountsController block viewer and operator mutations while allowing GET and admin/owner mutations', async () => {
    const createApp = { kind: 'github', label: 'My App' };
    const updateApp = { label: 'Updated App' };
    const updateAccount = { label: 'Updated Account' };

    for (const actor of ['viewer', 'operator'] as const) {
      expect((await harness.request(actor, 'GET', `/orgs/${ORG_A}/apps`)).status).toBe(200);
      expect((await harness.request(actor, 'GET', `/orgs/${ORG_A}/apps/app-1`)).status).toBe(200);
      expect((await harness.request(actor, 'GET', `/orgs/${ORG_A}/accounts`)).status).toBe(200);
      expect((await harness.request(actor, 'GET', `/orgs/${ORG_A}/accounts/acc-1`)).status).toBe(
        200,
      );

      for (const [method, path, body] of [
        ['POST', `/orgs/${ORG_A}/apps`, createApp],
        ['PATCH', `/orgs/${ORG_A}/apps/app-1`, updateApp],
        ['DELETE', `/orgs/${ORG_A}/apps/app-1`, undefined],
        ['POST', `/orgs/${ORG_A}/apps/app-1/verify`, undefined],
        ['PATCH', `/orgs/${ORG_A}/accounts/acc-1`, updateAccount],
        ['DELETE', `/orgs/${ORG_A}/accounts/acc-1`, undefined],
        ['POST', `/orgs/${ORG_A}/accounts/acc-1/verify`, undefined],
      ] as const) {
        const res = await harness.request(actor, method, path, body);
        expect(res.status).toBe(403);
        expect(harness.executed()).toEqual([]);
      }
    }

    for (const actor of ['admin', 'owner'] as const) {
      expect((await harness.request(actor, 'POST', `/orgs/${ORG_A}/apps`, createApp)).status).toBe(
        201,
      );
      expect(
        (await harness.request(actor, 'PATCH', `/orgs/${ORG_A}/apps/app-1`, updateApp)).status,
      ).toBe(200);
      expect((await harness.request(actor, 'DELETE', `/orgs/${ORG_A}/apps/app-1`)).status).toBe(
        204,
      );
      expect(
        (await harness.request(actor, 'POST', `/orgs/${ORG_A}/apps/app-1/verify`)).status,
      ).toBe(200);
      expect(
        (await harness.request(actor, 'PATCH', `/orgs/${ORG_A}/accounts/acc-1`, updateAccount))
          .status,
      ).toBe(200);
      expect((await harness.request(actor, 'DELETE', `/orgs/${ORG_A}/accounts/acc-1`)).status).toBe(
        204,
      );
      expect(
        (await harness.request(actor, 'POST', `/orgs/${ORG_A}/accounts/acc-1/verify`)).status,
      ).toBe(200);
    }
  });

  test('PreviewController blocks viewer on listPorts and all mutations while allowing list and operator/admin/owner mutations', async () => {
    const staticBody = { sourceId: 'src-1', path: 'dist/index.html' };
    const proxyBody = { port: 3000 };
    const externalBody = { url: 'https://example.com' };

    expect((await harness.request('viewer', 'GET', `/orgs/${ORG_A}/previews`)).status).toBe(200);
    expect(harness.executed()).toEqual(['preview.list']);

    for (const [method, path, body] of [
      ['GET', `/orgs/${ORG_A}/previews/ports`, undefined],
      ['POST', `/orgs/${ORG_A}/previews/static`, staticBody],
      ['POST', `/orgs/${ORG_A}/previews/proxy`, proxyBody],
      ['POST', `/orgs/${ORG_A}/previews/external`, externalBody],
      ['DELETE', `/orgs/${ORG_A}/previews/prev-1`, undefined],
    ] as const) {
      const res = await harness.request('viewer', method, path, body);
      expect(res.status).toBe(403);
      expect(harness.executed()).toEqual([]);
    }

    for (const actor of ['operator', 'admin', 'owner'] as const) {
      expect((await harness.request(actor, 'GET', `/orgs/${ORG_A}/previews/ports`)).status).toBe(
        200,
      );
      expect(
        (await harness.request(actor, 'POST', `/orgs/${ORG_A}/previews/static`, staticBody)).status,
      ).toBe(201);
      expect(
        (await harness.request(actor, 'POST', `/orgs/${ORG_A}/previews/proxy`, proxyBody)).status,
      ).toBe(201);
      expect(
        (await harness.request(actor, 'POST', `/orgs/${ORG_A}/previews/external`, externalBody))
          .status,
      ).toBe(201);
      expect(
        (await harness.request(actor, 'DELETE', `/orgs/${ORG_A}/previews/prev-1`)).status,
      ).toBe(200);
    }
  });

  test('PresetsController rejects non-host-admin mutations (including org owners) while allowing reads and host-admin mutations', async () => {
    const saveBody = {
      kind: 'agent',
      id: 'acme/reviewer',
      name: 'Reviewer',
      body: {
        agent: {
          name: 'Reviewer',
          role: 'reviewer',
          instructions: '',
        },
      },
    };

    for (const actor of ['viewer', 'operator', 'admin', 'owner'] as const) {
      expect((await harness.request(actor, 'GET', '/presets')).status).toBe(200);
      expect((await harness.request(actor, 'GET', '/presets/agent/acme/reviewer')).status).toBe(
        200,
      );
      expect(
        (await harness.request(actor, 'GET', '/presets/agent/acme/reviewer/export')).status,
      ).toBe(200);

      for (const [method, path, body, contentType] of [
        ['POST', '/presets', saveBody, 'application/json'],
        ['PATCH', '/presets/agent/acme/reviewer', saveBody, 'application/json'],
        ['DELETE', '/presets/agent/acme/reviewer', undefined, 'application/json'],
        ['POST', '/presets/import', new Uint8Array([1, 2, 3]), 'application/octet-stream'],
      ] as const) {
        const res = await harness.request(actor, method, path, body, contentType);
        expect(res.status).toBe(403);
        expect(harness.executed()).toEqual([]);
      }
    }

    expect((await harness.request('hostAdmin', 'POST', '/presets', saveBody)).status).toBe(201);
    expect(
      (await harness.request('hostAdmin', 'PATCH', '/presets/agent/acme/reviewer', saveBody))
        .status,
    ).toBe(200);
    expect(
      (await harness.request('hostAdmin', 'DELETE', '/presets/agent/acme/reviewer')).status,
    ).toBe(204);
    expect(
      (
        await harness.request(
          'hostAdmin',
          'POST',
          '/presets/import',
          new Uint8Array([1, 2, 3]),
          'application/octet-stream',
        )
      ).status,
    ).toBe(201);
  });
});
