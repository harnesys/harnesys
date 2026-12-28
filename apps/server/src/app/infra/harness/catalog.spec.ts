import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NotFoundException } from '@harnesys/brix';
import { HarnessCatalogService } from './catalog.ts';
import type {
  HarnessDriver,
  HarnessEnvironment,
  HarnessModelInfo,
  HarnessProbeResult,
} from './driver.ts';
import { HarnessRegistry } from './registry.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function layoutOf(dir: string) {
  return {
    orgDir: (orgId: string) => join(dir, 'orgs', orgId),
  } as never;
}

const toolchain = {
  resolve: () => ({ pathEnv: process.env.PATH ?? '', dirs: [] }),
  overrides: () => ({}),
} as never;

function fakeDriver(overrides: {
  id: string;
  label?: string;
  probe?: (environment: HarnessEnvironment) => Promise<HarnessProbeResult>;
  listModels?: (environment: HarnessEnvironment) => Promise<HarnessModelInfo[]>;
}): HarnessDriver {
  return {
    id: overrides.id,
    label: overrides.label ?? overrides.id,
    probe: overrides.probe ?? (async () => ({ available: true, installedVersion: '1.0.0' })),
    ...(overrides.listModels === undefined ? {} : { listModels: overrides.listModels }),
    createSession: async () => {
      throw new Error('not used');
    },
  };
}

describe('HarnessCatalogService', () => {
  test('lists drivers with modes, effort support and per-driver option fields', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-catalog-'));
    dirs.push(dir);
    const catalog = new HarnessCatalogService(
      layoutOf(dir),
      toolchain,
      new HarnessRegistry([
        fakeDriver({ id: 'opencode', label: 'OpenCode' }),
        fakeDriver({
          id: 'claude',
          label: 'Claude Code',
          probe: async () => ({
            available: false,
            unavailableReason: 'auth_missing',
            installedVersion: '2.1.304',
          }),
        }),
        fakeDriver({ id: 'codex', label: 'Codex' }),
        fakeDriver({ id: 'acp', label: 'Agent Client Protocol' }),
      ]),
    );
    const response = await catalog.listDrivers('org-1');
    const byId = new Map(response.drivers.map((driver) => [driver.id, driver]));
    expect(byId.get('opencode')).toMatchObject({
      available: true,
      supportsEffort: true,
      modelsSupported: true,
    });
    expect(byId.get('opencode')?.options.map((option) => option.key)).toEqual([
      'mcpToolsMode',
      'mcpTools',
      'mcpDenyTools',
    ]);
    expect(byId.get('opencode')?.modes?.map((mode) => mode.id)).toEqual(['build', 'plan']);
    expect(byId.get('opencode')?.builtinToolControl).toBe('full');
    expect(byId.get('opencode')?.builtinTools?.map((tool) => tool.id)).toContain('shell');
    const claude = byId.get('claude');
    expect(claude).toMatchObject({
      available: false,
      unavailableReason: 'auth_missing',
      installedVersion: '2.1.304',
      supportsEffort: true,
      modelsSupported: true,
    });
    expect(claude?.modes?.map((mode) => mode.id)).toEqual([
      'manual',
      'acceptEdits',
      'auto',
      'dontAsk',
      'bypassPermissions',
      'plan',
    ]);
    expect(claude?.options.map((option) => option.key)).toEqual([
      'allowedTools',
      'disallowedTools',
      'fallbackModel',
      'bare',
      'addDirs',
      'mcpToolsMode',
      'mcpTools',
      'mcpDenyTools',
    ]);
    const codex = byId.get('codex');
    expect(codex?.supportsEffort).toBe(true);
    expect(codex?.builtinToolControl).toBe('partial');
    expect(codex?.options.map((option) => option.key)).toEqual([
      'approvalPolicy',
      'sandbox',
      'mcpToolsMode',
      'mcpTools',
      'mcpDenyTools',
    ]);
    const acp = byId.get('acp');
    expect(acp).toMatchObject({ supportsEffort: false, modelsSupported: false });
    expect(acp?.builtinToolControl).toBe('none');
    expect(acp?.modelsUnavailableReason).toContain('ACP');
    expect(acp?.options.map((option) => option.key)).toEqual([
      'command',
      'mcpToolsMode',
      'mcpTools',
      'mcpDenyTools',
    ]);
    expect(acp?.options[0]).toMatchObject({
      key: 'command',
      type: 'text',
      defaultValue: 'opencode acp',
    });
    for (const driver of response.drivers) {
      expect(driver.options.map((option) => option.key)).toEqual(
        expect.arrayContaining(['mcpTools', 'mcpDenyTools']),
      );
    }
  });

  test('lists driver models, preserves efforts and caches until refresh', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-catalog-'));
    dirs.push(dir);
    let calls = 0;
    const catalog = new HarnessCatalogService(
      layoutOf(dir),
      toolchain,
      new HarnessRegistry([
        fakeDriver({
          id: 'claude',
          label: 'Claude Code',
          listModels: async () => {
            calls += 1;
            return [
              {
                id: 'sonnet',
                label: 'Sonnet',
                model: 'claude-sonnet',
                efforts: ['low', 'high'],
                defaultEffort: 'high',
                default: true,
              },
            ];
          },
        }),
      ]),
    );
    const first = await catalog.listModels('org-1', 'claude');
    expect(calls).toBe(1);
    expect(first).toEqual({
      driverId: 'claude',
      supported: true,
      defaultModelId: 'sonnet',
      models: [
        {
          id: 'sonnet',
          label: 'Sonnet',
          model: 'claude-sonnet',
          efforts: ['low', 'high'],
          defaultEffort: 'high',
          default: true,
        },
      ],
    });
    await catalog.listModels('org-1', 'claude');
    expect(calls).toBe(1);
    await catalog.listModels('org-1', 'claude', true);
    expect(calls).toBe(2);
  });

  test('returns unsupported responses for ACP and unknown driver errors', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-catalog-'));
    dirs.push(dir);
    const catalog = new HarnessCatalogService(
      layoutOf(dir),
      toolchain,
      new HarnessRegistry([
        fakeDriver({ id: 'acp', label: 'Agent Client Protocol' }),
        fakeDriver({
          id: 'claude',
          label: 'Claude Code',
          listModels: async () => {
            throw new Error('boom');
          },
        }),
        // OpenCode has no binary in this test environment.
        fakeDriver({ id: 'opencode', label: 'OpenCode' }),
      ]),
    );
    const acp = await catalog.listModels('org-1', 'acp');
    expect(acp.supported).toBe(false);
    expect(acp.models).toEqual([]);
    expect(acp.reason).toContain('manual');
    const failed = await catalog.listModels('org-1', 'claude');
    expect(failed.supported).toBe(false);
    expect(failed.reason).toContain('boom');
    const opencode = await catalog.listModels('org-1', 'opencode');
    expect(opencode.supported).toBe(false);
    expect(opencode.reason).toContain('OpenCode');
    await expect(catalog.listModels('org-1', 'missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});
