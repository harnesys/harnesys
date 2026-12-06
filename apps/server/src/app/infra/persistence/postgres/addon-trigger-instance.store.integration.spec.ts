import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AddonTriggerInstanceStore } from '../../org-sqlite/addon-trigger-instance.store.ts';
import { providerAt, uniqueId } from './postgres-persistence-provider.fixture.ts';
import type { PostgresPersistenceProvider } from './postgres-persistence-provider.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function rowOf(orgId: string): TriggerInstanceRow {
  const now = '2026-12-02T00:00:00.000Z';
  return {
    id: 'trigger-1',
    orgId,
    addonId: 'harnesys.webhook',
    triggerId: 'webhook.http',
    label: 'Hook',
    configJson: '{}',
    instructions: '',
    targetJson: '{}',
    enabled: true,
    once: false,
    archivedAt: null,
    archivedFromEnabled: true,
    createdByUserId: null,
    createdAt: now,
    updatedAt: now,
  };
}

describePostgres('AddonTriggerInstanceStore against Postgres', () => {
  let provider: PostgresPersistenceProvider;

  beforeAll(() => {
    provider = providerAt(DATABASE_URL);
  });

  afterAll(async () => {
    await provider.onModuleDestroy();
  });

  test('find, update and remove accept the canonical key and the bare id', async () => {
    const orgId = uniqueId('trigger-key');
    const session = await provider.openOrg(orgId);
    try {
      const store = new AddonTriggerInstanceStore(session.kysely);
      const created = await store.create(rowOf(orgId));

      expect(created.id).toBe(`${orgId}/${'trigger-1'}`);
      expect((await store.find(orgId, created.id))?.id).toBe(created.id);
      expect((await store.find(orgId, 'trigger-1'))?.id).toBe(created.id);

      await store.update(orgId, 'trigger-1', { label: 'Hook 2' });
      expect((await store.find(orgId, created.id))?.label).toBe('Hook 2');

      await store.remove(orgId, 'trigger-1');
      expect(await store.find(orgId, created.id)).toBeNull();
    } finally {
      await session.kysely
        .deleteFrom('addon_trigger_instances')
        .where('org_id', '=', orgId)
        .execute();
    }
  });
});
