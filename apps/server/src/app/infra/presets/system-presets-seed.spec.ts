import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUNDLED_ASSETS_ENV } from '../../../const.ts';
import type { PresetRecord } from '../../domain/presets/preset-library.port.ts';
import { planSystemPresets, readBundledPresets } from './system-presets-seed.ts';

describe('planSystemPresets', () => {
  test('upserts bundled rows and deletes vanished system rows', () => {
    const bundle = [systemRecord('harnesys/lead')];
    const existing = [systemRecord('harnesys/lead'), systemRecord('harnesys/gone')];
    const plan = planSystemPresets(bundle, existing);
    expect(plan.upserts.map((record) => record.id)).toEqual(['harnesys/lead']);
    expect(plan.deletes).toEqual(['harnesys/gone']);
  });

  test('is idempotent', () => {
    const bundle = [systemRecord('harnesys/lead')];
    const first = planSystemPresets(bundle, []);
    const second = planSystemPresets(bundle, first.upserts);
    expect(second.upserts.map((record) => record.id)).toEqual(['harnesys/lead']);
    expect(second.deletes).toEqual([]);
  });
});

describe('readBundledPresets', () => {
  const originalAssets = process.env[BUNDLED_ASSETS_ENV];
  const tempDirs: string[] = [];

  afterEach(() => {
    if (originalAssets === undefined) {
      delete process.env[BUNDLED_ASSETS_ENV];
    } else {
      process.env[BUNDLED_ASSETS_ENV] = originalAssets;
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('keeps toolOutput from bundled coder, general and reviewer assets', () => {
    delete process.env[BUNDLED_ASSETS_ENV];
    const records = readBundledPresets(noopLogger());
    for (const name of ['coder', 'general', 'reviewer']) {
      const record = records.find((item) => item.id === `harnesys/${name}`);
      expect(record).toBeDefined();
      expect(record?.body).toMatchObject({ toolOutput: { redactSecrets: true } });
    }
  });

  test('keeps modes in a bundled asset and skips unknown top-level keys', () => {
    const root = mkdtempSync(join(tmpdir(), 'harnesys-bundled-presets-'));
    tempDirs.push(root);
    writeAgentAsset(root, 'with-modes', {
      name: 'With Modes',
      role: 'worker',
      instructions: 'ignored by instructions.md',
      toolOutput: { redactSecrets: true },
      modes: [{ id: 'plan', name: 'Plan', tools: ['read_file'] }],
      defaultModeId: 'plan',
    });
    writeAgentAsset(root, 'with-unknown', {
      name: 'Unknown',
      role: 'worker',
      instructions: 'ignored by instructions.md',
      unexpectedKey: true,
    });
    process.env[BUNDLED_ASSETS_ENV] = root;

    const warnings: string[] = [];
    const records = readBundledPresets({
      warn: (details: unknown, message?: string) => {
        warnings.push(`${message ?? ''}:${JSON.stringify(details)}`);
      },
    } as never);

    expect(records.map((record) => record.id)).toEqual(['harnesys/with-modes']);
    expect(records[0]?.body).toMatchObject({
      toolOutput: { redactSecrets: true },
      modes: [{ id: 'plan', name: 'Plan', tools: ['read_file'] }],
      defaultModeId: 'plan',
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('unexpectedKey');
  });
});

function writeAgentAsset(root: string, name: string, config: Record<string, unknown>): void {
  const dir = join(root, 'presets', 'agents', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'config.json'), JSON.stringify(config));
  writeFileSync(join(dir, 'instructions.md'), 'Do the work\n');
}

function noopLogger() {
  return { warn: () => undefined } as never;
}

function systemRecord(id: string): PresetRecord {
  return {
    id,
    kind: 'agent',
    origin: 'system',
    version: '1.0.0',
    name: id,
    description: null,
    body: { name: id, role: 'r', instructions: 'i' },
    author: null,
    installedFrom: null,
    tags: [],
    createdAt: '2026-10-20T00:00:00.000Z',
    updatedAt: '2026-10-20T00:00:00.000Z',
  };
}
