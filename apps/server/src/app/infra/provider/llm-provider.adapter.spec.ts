import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelLookupError } from 'harnesys';
import { ExportProvidersUseCase } from '../../application/providers/export-providers.use-case.ts';
import { ImportProvidersUseCase } from '../../application/providers/import-providers.use-case.ts';
import { ProviderKeys } from '../../application/providers/provider-keys.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import {
  type LlmModelInsert,
  type LlmProviderInsert,
} from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import {
  ProviderConflictException,
  ProviderModelNotFoundException,
  ProviderNotFoundException,
} from '../../domain/provider/provider.error.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { LlmModelAdapter } from './llm-model.adapter.ts';
import { LlmProviderAdapter } from './llm-provider.adapter.ts';

const ORG_A = 'org-a';
const ORG_B = 'org-b';
const NOW = '2026-12-02T00:00:00.000Z';

class EmptySecrets extends SecretStorePort {
  get(): Promise<string | null> {
    return Promise.resolve(null);
  }
  set(): Promise<void> {
    return Promise.resolve();
  }
  delete(): Promise<void> {
    return Promise.resolve();
  }
  listKeys(): Promise<string[]> {
    return Promise.resolve([]);
  }
}

function providerRecord(id: string, orgId: string, name: string): LlmProviderInsert {
  return {
    id,
    orgId,
    name,
    driver: 'openai-compatible',
    apiUrl: 'https://example.test/v1',
    apiKey: null,
    headers: { 'x-test': '1' },
    enabled: true,
    maxConcurrent: null,
    rateLimits: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function modelRecord(id: string, providerId: string, name: string): LlmModelInsert {
  return {
    id,
    providerId,
    name,
    kind: 'chat',
    metadata: { context_length: 4096 },
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('Llm providers and models on SQLite', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-llm-'));
  const persistence = new SqlitePersistenceProvider(createTestLayout(home));
  const providers = new LlmProviderAdapter(persistence);
  const models = new LlmModelAdapter(persistence);

  beforeAll(() => {
    bindOrgTransactions(new OrgTransactionStore(persistence, new RecordingLogger()));
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('provider CRUD roundtrip', async () => {
    await providers.insert(providerRecord('p1', ORG_A, 'primary'));
    const found = await providers.findById(ORG_A, 'p1');
    expect(found?.headers).toEqual({ 'x-test': '1' });
    expect((await providers.findByName(ORG_A, 'primary'))?.id).toBe('p1');
    expect((await providers.list(ORG_A)).map((row) => row.id)).toEqual(['p1']);

    const updated = await providers.update(ORG_A, 'p1', {
      name: 'renamed',
      enabled: false,
      headers: { 'x-test': '2' },
    });
    expect(updated.name).toBe('renamed');
    expect(updated.enabled).toBe(false);
    expect(updated.headers).toEqual({ 'x-test': '2' });

    await providers.delete(ORG_A, 'p1');
    expect(await providers.findById(ORG_A, 'p1')).toBeUndefined();
  });

  test('duplicate provider name is a conflict', async () => {
    await providers.insert(providerRecord('p2', ORG_A, 'dupe'));
    await expect(providers.insert(providerRecord('p3', ORG_A, 'dupe'))).rejects.toBeInstanceOf(
      ProviderConflictException,
    );
  });

  test('missing provider update is not found', async () => {
    await expect(providers.update(ORG_A, 'missing', { name: 'x' })).rejects.toBeInstanceOf(
      ProviderNotFoundException,
    );
  });

  test('model CRUD roundtrip and conflict', async () => {
    await providers.insert(providerRecord('p4', ORG_A, 'models-provider'));
    await models.insert(ORG_A, modelRecord('m4', 'p4', 'gpt-4o'));
    expect((await models.findById(ORG_A, 'm4'))?.metadata).toEqual({ context_length: 4096 });
    expect((await models.findByProviderAndName(ORG_A, 'p4', 'gpt-4o'))?.id).toBe('m4');
    expect((await models.listByProvider(ORG_A, 'p4')).map((row) => row.id)).toEqual(['m4']);

    const updated = await models.update(ORG_A, 'm4', {
      kind: 'decision',
      metadata: { context_length: 8192 },
    });
    expect(updated.kind).toBe('decision');
    expect(updated.metadata).toEqual({ context_length: 8192 });
    await expect(models.insert(ORG_A, modelRecord('m5', 'p4', 'gpt-4o'))).rejects.toBeInstanceOf(
      ProviderConflictException,
    );

    await models.delete(ORG_A, 'm4');
    expect(await models.findById(ORG_A, 'm4')).toBeUndefined();
    await expect(models.update(ORG_A, 'm4', { kind: 'chat' })).rejects.toBeInstanceOf(
      ProviderModelNotFoundException,
    );
  });

  test('the same model id in two orgs stays isolated', async () => {
    await providers.insert(providerRecord('p-shared', ORG_A, 'shared'));
    await providers.insert(providerRecord('p-shared', ORG_B, 'shared'));
    await models.insert(ORG_A, modelRecord('m-shared', 'p-shared', 'model-a'));
    await models.insert(ORG_B, modelRecord('m-shared', 'p-shared', 'model-b'));

    expect((await models.findById(ORG_A, 'm-shared'))?.name).toBe('model-a');
    expect((await models.findById(ORG_B, 'm-shared'))?.name).toBe('model-b');
    expect((await models.listByProvider(ORG_A, 'p-shared')).map((row) => row.name)).toEqual([
      'model-a',
    ]);
    expect((await models.listByProvider(ORG_B, 'p-shared')).map((row) => row.name)).toEqual([
      'model-b',
    ]);

    await models.update(ORG_B, 'm-shared', { kind: 'embed' });
    expect((await models.findById(ORG_A, 'm-shared'))?.kind).toBe('chat');
    await models.delete(ORG_B, 'm-shared');
    expect(await models.findById(ORG_A, 'm-shared')).toBeDefined();
    expect(await models.findById(ORG_B, 'm-shared')).toBeUndefined();
  });

  test('cross-org model access through the port returns nothing', async () => {
    await providers.insert(providerRecord('p-cross', ORG_A, 'cross'));
    await models.insert(ORG_A, modelRecord('m-cross', 'p-cross', 'cross-model'));

    expect(await models.findById(ORG_B, 'm-cross')).toBeUndefined();
    expect(await models.findByProviderAndName(ORG_B, 'p-cross', 'cross-model')).toBeUndefined();
    expect(await models.listByProvider(ORG_B, 'p-cross')).toEqual([]);
    await expect(models.update(ORG_B, 'm-cross', { kind: 'chat' })).rejects.toBeInstanceOf(
      ProviderModelNotFoundException,
    );
    await models.delete(ORG_B, 'm-cross');
    expect(await models.findById(ORG_A, 'm-cross')).toBeDefined();
  });

  test('provider concurrency survives export and import', async () => {
    const keys = new ProviderKeys(new EmptySecrets());
    const exporter = new ExportProvidersUseCase(providers, models, keys);
    const importer = new ImportProvidersUseCase(providers, models, keys);
    await providers.insert({ ...providerRecord('p-limited', ORG_A, 'limited'), maxConcurrent: 3 });

    const exported = await exporter.execute({ orgId: ORG_A });
    const entry = exported.providers.find((row) => row.name === 'limited');
    expect(entry?.maxConcurrent).toBe(3);

    await importer.execute({ orgId: ORG_B, providers: exported.providers });
    expect((await providers.findByName(ORG_B, 'limited'))?.maxConcurrent).toBe(3);

    await providers.update(ORG_A, 'p-limited', { maxConcurrent: 5 });
    const reimported = await exporter.execute({ orgId: ORG_A });
    await importer.execute({ orgId: ORG_B, providers: reimported.providers });
    expect((await providers.findByName(ORG_B, 'limited'))?.maxConcurrent).toBe(5);
  });

  test('disabled and unknown providers fail model lookup', async () => {
    const secrets = new EmptySecrets();
    const port = createOrgModelsPort(ORG_A, providers, models, secrets);
    await providers.insert({ ...providerRecord('p-disabled', ORG_A, 'disabled'), enabled: false });
    await models.insert(ORG_A, modelRecord('m-disabled', 'p-disabled', 'chat'));
    await expect(port.get('disabled', 'chat')).rejects.toBeInstanceOf(ModelLookupError);
    await expect(port.get('missing', 'chat')).rejects.toBeInstanceOf(ModelLookupError);
    await providers.insert(providerRecord('p-enabled', ORG_A, 'enabled'));
    await expect(port.get('enabled', 'missing')).rejects.toBeInstanceOf(ModelLookupError);
  });
});
