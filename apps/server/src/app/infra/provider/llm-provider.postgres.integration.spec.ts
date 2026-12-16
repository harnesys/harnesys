import { afterAll, describe, expect, test } from 'bun:test';
import {
  type LlmModelInsert,
  type LlmProviderInsert,
} from '../../domain/provider/llm-provider.port.ts';
import {
  ProviderConflictException,
  ProviderModelNotFoundException,
  ProviderNotFoundException,
} from '../../domain/provider/provider.error.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { LlmModelAdapter } from './llm-model.adapter.ts';
import { LlmProviderAdapter } from './llm-provider.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
const NOW = '2026-12-02T00:00:00.000Z';

function providerRecord(id: string, orgId: string, name: string): LlmProviderInsert {
  return {
    id,
    orgId,
    name,
    driver: 'openai-compatible',
    apiUrl: 'https://example.test/v1',
    apiKey: null,
    headers: {},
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
    metadata: {},
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describePostgres('Llm providers and models on Postgres', () => {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const providers = new LlmProviderAdapter(provider);
  const models = new LlmModelAdapter(provider);
  const orgIds: string[] = [];

  async function org(): Promise<string> {
    const orgId = uniqueId('p42c-llm');
    orgIds.push(orgId);
    const session = await provider.openOrg(orgId);
    await session.kysely
      .insertInto('orgs')
      .values({ id: orgId, name: orgId, created_at: NOW, updated_at: NOW })
      .execute();
    return orgId;
  }

  afterAll(async () => {
    const session = await provider.openOrg(orgIds[0] ?? 'cleanup');
    await session.kysely.deleteFrom('orgs').where('id', 'in', orgIds).execute();
    await provider.onModuleDestroy();
  });

  test('provider and model CRUD with conflicts and missing rows', async () => {
    const orgId = await org();
    await providers.insert(providerRecord('p1', orgId, 'primary'));
    expect((await providers.findById(orgId, 'p1'))?.name).toBe('primary');
    expect((await providers.findByName(orgId, 'primary'))?.id).toBe('p1');
    await expect(providers.insert(providerRecord('p2', orgId, 'primary'))).rejects.toBeInstanceOf(
      ProviderConflictException,
    );
    expect((await providers.update(orgId, 'p1', { enabled: false })).enabled).toBe(false);
    await expect(providers.update(orgId, 'missing', { name: 'x' })).rejects.toBeInstanceOf(
      ProviderNotFoundException,
    );

    await models.insert(orgId, modelRecord('m1', 'p1', 'gpt-4o'));
    expect((await models.findByProviderAndName(orgId, 'p1', 'gpt-4o'))?.id).toBe('m1');
    await expect(models.insert(orgId, modelRecord('m2', 'p1', 'gpt-4o'))).rejects.toBeInstanceOf(
      ProviderConflictException,
    );
    expect((await models.update(orgId, 'm1', { kind: 'decision' })).kind).toBe('decision');
    await models.delete(orgId, 'm1');
    expect(await models.findById(orgId, 'm1')).toBeUndefined();
    await expect(models.update(orgId, 'm1', { kind: 'chat' })).rejects.toBeInstanceOf(
      ProviderModelNotFoundException,
    );
  });

  test('the same model id in two orgs cannot leak across the boundary', async () => {
    const orgA = await org();
    const orgB = await org();
    await providers.insert(providerRecord('p-shared', orgA, 'shared'));
    await providers.insert(providerRecord('p-shared', orgB, 'shared'));
    await models.insert(orgA, modelRecord('m-shared', 'p-shared', 'model-a'));
    await models.insert(orgB, modelRecord('m-shared', 'p-shared', 'model-b'));

    expect((await models.findById(orgA, 'm-shared'))?.name).toBe('model-a');
    expect((await models.findById(orgB, 'm-shared'))?.name).toBe('model-b');
    expect(await models.findById(await org(), 'm-shared')).toBeUndefined();

    await models.update(orgB, 'm-shared', { kind: 'embed' });
    expect((await models.findById(orgA, 'm-shared'))?.kind).toBe('chat');
    await models.delete(orgB, 'm-shared');
    expect(await models.findById(orgA, 'm-shared')).toBeDefined();
    expect(await models.findById(orgB, 'm-shared')).toBeUndefined();
  });

  test('deleting an org cascades its providers and models', async () => {
    const orgId = await org();
    await providers.insert(providerRecord('p-cascade', orgId, 'cascade'));
    await models.insert(orgId, modelRecord('m-cascade', 'p-cascade', 'm'));
    const session = await provider.openOrg(orgId);
    await session.kysely.deleteFrom('orgs').where('id', '=', orgId).execute();
    expect(await providers.findById(orgId, 'p-cascade')).toBeUndefined();
    expect(await models.findById(orgId, 'm-cascade')).toBeUndefined();
  });
});
