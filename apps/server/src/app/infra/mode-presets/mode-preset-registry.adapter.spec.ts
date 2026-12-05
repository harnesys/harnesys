import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModePresetConflictException } from '../../domain/mode-presets/mode-preset.error.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ModePresetRegistryAdapter } from './mode-preset-registry.adapter.ts';

describe('ModePresetRegistryAdapter', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-modes-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  let orgId = '';

  beforeAll(() => {
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(() => {
    orgId = crypto.randomUUID();
  });

  test('list seeds builtins when empty', async () => {
    const registry = new ModePresetRegistryAdapter(provider);
    const items = await registry.list(orgId);
    expect(items.length).toBeGreaterThanOrEqual(5);
    expect(items.every((item) => item.builtin)).toBe(true);
    expect(items.some((item) => item.id === 'ask')).toBe(true);
    expect(items.some((item) => item.id === 'plan')).toBe(true);
  });

  test('ensureSeeded is idempotent', async () => {
    const registry = new ModePresetRegistryAdapter(provider);
    await registry.ensureSeeded(orgId);
    const first = await registry.list(orgId);
    await registry.ensureSeeded(orgId);
    const second = await registry.list(orgId);
    expect(second.map((item) => item.id).sort()).toEqual(first.map((item) => item.id).sort());
  });

  test('insert custom preset; duplicate id conflicts', async () => {
    const registry = new ModePresetRegistryAdapter(provider);
    await registry.list(orgId);
    const now = new Date().toISOString();
    const created = await registry.insert({
      orgId,
      id: 'custom',
      name: 'Custom',
      description: '',
      instructions: '',
      skills: [],
      packs: {},
      permissions: {},
      builtin: false,
      installedByDefault: false,
      createdAt: now,
      updatedAt: now,
    });
    expect(created.id).toBe('custom');
    await expect(
      registry.insert({
        ...created,
        name: 'Custom 2',
      }),
    ).rejects.toThrow(ModePresetConflictException);
  });

  test('update and delete keep the stored record in sync', async () => {
    const registry = new ModePresetRegistryAdapter(provider);
    await registry.list(orgId);
    const now = new Date().toISOString();
    await registry.insert({
      orgId,
      id: 'custom',
      name: 'Custom',
      description: '',
      instructions: '',
      skills: [],
      packs: {},
      permissions: {},
      builtin: false,
      installedByDefault: false,
      createdAt: now,
      updatedAt: now,
    });
    const updated = await registry.update(orgId, 'custom', {
      name: 'Renamed',
      permissions: { 'fs.write': 'ask' },
      updatedAt: new Date().toISOString(),
    });
    expect(updated.name).toBe('Renamed');
    expect(updated.permissions).toEqual({ 'fs.write': 'ask' });
    expect((await registry.findById(orgId, 'custom'))?.name).toBe('Renamed');
    await registry.delete(orgId, 'custom');
    expect(await registry.findById(orgId, 'custom')).toBeUndefined();
  });
});
