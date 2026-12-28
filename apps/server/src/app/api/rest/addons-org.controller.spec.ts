import { describe, expect, test } from 'bun:test';
import type { OrgAddonDetail } from '@harnesys/contracts';
import {
  FakeSupervisor,
  InMemoryCatalog,
  InMemoryOrgAddons,
  testManifest,
} from '../../application/addons/addons.fakes.ts';
import { DisableAddonUseCase } from '../../application/addons/orgs/disable.use-case.ts';
import { EnableAddonUseCase } from '../../application/addons/orgs/enable.use-case.ts';
import { RollbackAddonUseCase } from '../../application/addons/orgs/rollback.use-case.ts';
import { SetBindingsUseCase } from '../../application/addons/orgs/set-bindings.use-case.ts';
import { SetConfigUseCase } from '../../application/addons/orgs/set-config.use-case.ts';
import { SetGrantsUseCase } from '../../application/addons/orgs/set-grants.use-case.ts';
import { UninstallAddonUseCase } from '../../application/addons/orgs/uninstall.use-case.ts';
import { UpdateAddonUseCase } from '../../application/addons/orgs/update.use-case.ts';
import { AddonConfigReadPort } from '../../domain/addons/ports/addon-read-models.port.ts';
import {
  type AddonBindingRow,
  BindingRepositoryPort,
} from '../../domain/addons/ports/binding-repository.port.ts';
import type { OrgAddonRow } from '../../domain/addons/ports/org-addon-repository.port.ts';
import { PermissionDefinitionsPort } from '../../domain/addons/ports/permission-definitions.port.ts';
import { AddonsOrgController } from './addons-org.controller.ts';

const ORG_ID = 'org-addons-test';
const ADDON_ID = 'acme.demo';

function makeRow(overrides: Partial<OrgAddonRow> = {}): OrgAddonRow {
  return {
    orgId: ORG_ID,
    addonId: ADDON_ID,
    version: '1.0.0',
    enabled: true,
    grantsJson: JSON.stringify([{ id: 'http.outbound', scope: { hosts: ['example.com'] } }]),
    grantsDigest: 'sha256:secret-digest',
    configJson: JSON.stringify({ endpoint: 'https://example.com' }),
    health: 'running',
    lastError: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

function assertOrgAddonDetailContract(detail: OrgAddonDetail): void {
  const keys = Object.keys(detail);
  expect(keys).not.toContain('grantsJson');
  expect(keys).not.toContain('grantsDigest');
  expect(keys).not.toContain('configJson');
  expect(detail.orgId).toBe(ORG_ID);
  expect(detail.addonId).toBe(ADDON_ID);
  expect(detail.installed).toBe(true);
  expect(detail.manifest).toBeDefined();
  expect(detail.permissions).toBeDefined();
  expect(detail.connections).toBeDefined();
  expect(detail.configValues).toBeDefined();
}

describe('AddonsOrgController contract alignment', () => {
  function setup() {
    const catalog = new InMemoryCatalog();
    for (const version of ['1.0.0', '2.0.0']) {
      catalog.install({
        manifest: testManifest({
          id: ADDON_ID,
          version,
          permissions: [
            { id: 'http.outbound', scope: { hosts: ['example.com'] }, reason: 'API access' },
          ],
          connections: [
            {
              id: 'main',
              label: 'Main account',
              accountKinds: ['api_key'],
              cardinality: 'one',
            },
          ],
        }).manifest,
        digest: `sha256:${version}`,
        source: 'builtin',
        trust: 'builtin',
        stagingRef: `/tmp/${version}`,
      });
    }

    const orgAddons = new InMemoryOrgAddons();
    let currentRow = makeRow();
    void orgAddons.upsert(currentRow);

    let currentBindings: AddonBindingRow[] = [];
    const bindings: BindingRepositoryPort = Object.assign(
      Object.create(BindingRepositoryPort.prototype),
      { list: async () => currentBindings },
    );

    let currentConfigValues: Record<string, unknown> = { endpoint: 'https://example.com' };
    const configReadModel: AddonConfigReadPort = Object.assign(
      Object.create(AddonConfigReadPort.prototype),
      { values: async () => currentConfigValues },
    );

    const definitions: PermissionDefinitionsPort = Object.assign(
      Object.create(PermissionDefinitionsPort.prototype),
      { get: () => ({ id: 'http.outbound', risk: 'medium', baseline: false }) },
    );

    const enableAddon: EnableAddonUseCase = Object.assign(
      Object.create(EnableAddonUseCase.prototype),
      {
        execute: async () => {
          currentRow = makeRow({ enabled: true, version: '1.0.0' });
          await orgAddons.upsert(currentRow);
          return currentRow;
        },
      },
    );

    const disableAddon: DisableAddonUseCase = Object.assign(
      Object.create(DisableAddonUseCase.prototype),
      {
        execute: async () => {
          currentRow = makeRow({ enabled: false, health: 'stopped' });
          await orgAddons.upsert(currentRow);
        },
      },
    );

    const updateAddon: UpdateAddonUseCase = Object.assign(
      Object.create(UpdateAddonUseCase.prototype),
      {
        execute: async (req: { version: string }) => {
          currentRow = makeRow({ version: req.version });
          await orgAddons.upsert(currentRow);
          return currentRow;
        },
      },
    );

    const rollbackAddon: RollbackAddonUseCase = Object.assign(
      Object.create(RollbackAddonUseCase.prototype),
      {
        execute: async (req: { version: string }) => {
          currentRow = makeRow({ version: req.version });
          await orgAddons.upsert(currentRow);
          return currentRow;
        },
      },
    );

    const uninstallAddon: UninstallAddonUseCase = Object.assign(
      Object.create(UninstallAddonUseCase.prototype),
      { execute: async () => {} },
    );

    const saveGrants: SetGrantsUseCase = Object.assign(Object.create(SetGrantsUseCase.prototype), {
      execute: async (req: { grants: unknown[] }) => {
        currentRow = makeRow({ grantsJson: JSON.stringify(req.grants) });
        await orgAddons.upsert(currentRow);
        return currentRow;
      },
    });

    const saveConfig: SetConfigUseCase = Object.assign(Object.create(SetConfigUseCase.prototype), {
      execute: async (req: { values: Record<string, unknown> }) => {
        currentConfigValues = { ...req.values };
        currentRow = makeRow({ configJson: JSON.stringify(req.values) });
        await orgAddons.upsert(currentRow);
        return currentRow;
      },
    });

    const saveBindings: SetBindingsUseCase = Object.assign(
      Object.create(SetBindingsUseCase.prototype),
      {
        execute: async (req: { connectionId: string; accountIds: string[] }) => {
          currentBindings = req.accountIds.map((accountId) => ({
            orgId: ORG_ID,
            addonId: ADDON_ID,
            connectionId: req.connectionId,
            accountId,
            createdAt: '2026-01-02T00:00:00.000Z',
          }));
          return currentRow;
        },
      },
    );

    return new AddonsOrgController(
      enableAddon,
      disableAddon,
      updateAddon,
      rollbackAddon,
      uninstallAddon,
      saveGrants,
      saveConfig,
      saveBindings,
      orgAddons,
      catalog,
      bindings,
      new FakeSupervisor(),
      configReadModel,
      definitions,
    );
  }

  test('enable, disable, update, rollback, grants, config, and bindings return OrgAddonDetail without raw DB columns', async () => {
    const controller = setup();

    const enabled = await controller.enable(ORG_ID, ADDON_ID, {
      grants: [{ id: 'http.outbound', scope: { hosts: ['example.com'] } }],
    });
    assertOrgAddonDetailContract(enabled);
    expect(enabled.enabled).toBe(true);
    expect(enabled.permissions.granted).toEqual([
      { id: 'http.outbound', scope: { hosts: ['example.com'] } },
    ]);

    const disabled = await controller.disable(ORG_ID, ADDON_ID);
    assertOrgAddonDetailContract(disabled);
    expect(disabled.enabled).toBe(false);
    expect(disabled.health).toBe('stopped');

    const updated = await controller.update(ORG_ID, ADDON_ID, { version: '2.0.0' });
    assertOrgAddonDetailContract(updated);
    expect(updated.version).toBe('2.0.0');

    const rolledBack = await controller.rollback(ORG_ID, ADDON_ID, { version: '1.0.0' });
    assertOrgAddonDetailContract(rolledBack);
    expect(rolledBack.version).toBe('1.0.0');

    const granted = await controller.grants(ORG_ID, ADDON_ID, {
      grants: [{ id: 'http.outbound', scope: { hosts: ['api.example.com'] } }],
    });
    assertOrgAddonDetailContract(granted);
    expect(granted.permissions.granted).toEqual([
      { id: 'http.outbound', scope: { hosts: ['api.example.com'] } },
    ]);

    const configured = await controller.config(ORG_ID, ADDON_ID, {
      values: { endpoint: 'https://updated.example.com' },
    });
    assertOrgAddonDetailContract(configured);
    expect(configured.configValues).toEqual({ endpoint: 'https://updated.example.com' });

    const bound = await controller.bindings(ORG_ID, ADDON_ID, 'main', {
      accountIds: ['acc-1'],
    });
    assertOrgAddonDetailContract(bound);
    expect(bound.connections).toHaveLength(1);
    expect(bound.connections[0]?.accountIds).toEqual(['acc-1']);
    expect(bound.connections[0]?.needsSetup).toBe(false);
  });
});
