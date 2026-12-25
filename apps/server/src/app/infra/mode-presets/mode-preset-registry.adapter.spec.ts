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

  test('list drops legacy builtin rows and keeps user presets', async () => {
    const registry = new ModePresetRegistryAdapter(provider);
    const now = new Date().toISOString();
    const base = {
      orgId,
      description: '',
      instructions: '',
      skills: [],
      packs: {},
      permissions: {},
      installedByDefault: false,
      createdAt: now,
      updatedAt: now,
    };
    await registry.insert({ ...base, id: 'ask', name: 'Ask before changes', builtin: true });
    await registry.insert({ ...base, id: 'custom', name: 'Custom', builtin: false });
    const items = await registry.list(orgId);
    expect(items.map((item) => item.id)).toEqual(['custom']);
    expect(items.every((item) => !item.builtin)).toBe(true);
  });

  test('ensureSeeded removes legacy builtins and is idempotent', async () => {
    const registry = new ModePresetRegistryAdapter(provider);
    const now = new Date().toISOString();
    await registry.insert({
      orgId,
      id: 'plan',
      name: 'Plan',
      description: '',
      instructions: '',
      skills: [],
      packs: {},
      permissions: {},
      builtin: true,
      installedByDefault: true,
      createdAt: now,
      updatedAt: now,
    });
    await registry.ensureSeeded(orgId);
    expect(await registry.findById(orgId, 'plan')).toBeUndefined();
    await registry.ensureSeeded(orgId);
    expect(await registry.list(orgId)).toEqual([]);
  });

  test('drops legacy operation permission keys from stored rows', async () => {
    const registry = new ModePresetRegistryAdapter(provider);
    await registry.ensureSeeded(orgId);
    const now = new Date().toISOString();
    const inserted = await registry.insert({
      orgId,
      id: 'legacy',
      name: 'Legacy',
      description: '',
      instructions: '',
      skills: [],
      packs: {},
      permissions: { 'fs.write': 'ask', 'tool:write_file': 'deny' } as never,
      builtin: false,
      installedByDefault: false,
      createdAt: now,
      updatedAt: now,
    });
    expect(inserted.permissions).toEqual({ 'tool:write_file': 'deny' });
    expect((await registry.findById(orgId, 'legacy'))?.permissions).toEqual({
      'tool:write_file': 'deny',
    });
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
      permissions: { 'tool:write_file': 'ask', 'tool:terminal:read': 'allow' },
      updatedAt: new Date().toISOString(),
    });
    expect(updated.name).toBe('Renamed');
    expect(updated.permissions).toEqual({
      'tool:write_file': 'ask',
      'tool:terminal:read': 'allow',
    });
    expect((await registry.findById(orgId, 'custom'))?.name).toBe('Renamed');
    await registry.delete(orgId, 'custom');
    expect(await registry.findById(orgId, 'custom')).toBeUndefined();
  });
});
