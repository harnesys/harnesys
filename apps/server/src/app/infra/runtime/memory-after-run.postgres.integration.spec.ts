import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionEvent } from 'harnesys';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { AgentRegistryAdapter } from '../agent/agent-registry.adapter.ts';
import { DeskEventsAdapter } from '../desk/desk-events.adapter.ts';
import { findConsolidationCursor } from '../memory/org-memory-consolidation.store.ts';
import { ActorDirectoryAdapter } from '../org-sqlite/actor-directory.adapter.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { LlmModelAdapter } from '../provider/llm-model.adapter.ts';
import { LlmProviderAdapter } from '../provider/llm-provider.adapter.ts';
import { ThreadMemberRepositoryAdapter } from '../thread/thread-member-repository.adapter.ts';
import { ThreadRepositoryAdapter } from '../thread/thread-repository.adapter.ts';
import { ModelCatalog } from './model-catalog.ts';
import { createOrgRunStores, openRunStoreSession } from './org-run-stores.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
const NOW = '2026-12-02T00:00:00.000Z';

class NoopSecrets extends SecretStorePort {
  async get(): Promise<string | null> {
    return null;
  }
  async set(): Promise<void> {}
  async delete(): Promise<void> {}
  async listKeys(): Promise<string[]> {
    return [];
  }
}

describePostgres('memory after-run pass on Postgres', () => {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const agents = new AgentRegistryAdapter(provider, transactions, new DeskEventsAdapter());
  const threads = new ThreadRepositoryAdapter(provider);
  const threadMembers = new ThreadMemberRepositoryAdapter(provider);
  const actors = new ActorDirectoryAdapter(provider);
  const providers = new LlmProviderAdapter(provider);
  const models = new LlmModelAdapter(provider);
  const orgIds: string[] = [];
  const home = mkdtempSync(join(tmpdir(), 'harnesys-memory-after-run-'));

  async function seedOrg(): Promise<string> {
    const orgId = uniqueId('p42-memory-run');
    orgIds.push(orgId);
    const session = await provider.openOrg(orgId);
    await session.kysely
      .insertInto('orgs')
      .values({ id: orgId, name: `Org ${orgId}`, created_at: NOW, updated_at: NOW })
      .execute();
    await session.kysely
      .insertInto('llm_providers')
      .values({
        org_id: orgId,
        id: 'provider-test',
        name: 'test',
        driver: 'openai',
        api_url: null,
        api_key: null,
        headers: '{}',
        enabled: true,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('llm_models')
      .values({
        org_id: orgId,
        id: 'model-1',
        provider_id: 'provider-test',
        name: 'test-model',
        kind: 'chat',
        metadata: '{}',
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('agents')
      .values({
        org_id: orgId,
        id: 'agent-1',
        name: 'agent-1',
        role: 'worker',
        instructions: '',
        model: 'model-1',
        config: JSON.stringify({
          packs: { 'semantic-memory': true },
          memoryPolicyJson: { consolidate: true },
        }),
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('threads')
      .values({
        id: 'thread-1',
        org_id: orgId,
        title: 'Memory thread',
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    const agentActorId = crypto.randomUUID();
    await session.kysely
      .insertInto('actors')
      .values({
        id: agentActorId,
        org_id: orgId,
        kind: 'agent',
        ref_id: 'agent-1',
        display_name: 'agent-1',
        status: 'active',
        listed: 0,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('thread_members')
      .values({
        org_id: orgId,
        thread_id: 'thread-1',
        actor_id: agentActorId,
        role: 'member',
        joined_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('runs')
      .values({
        run_id: 'run-1',
        org_id: orgId,
        thread_id: 'thread-1',
        agent_id: 'agent-1',
        agent_name: 'agent-1',
        status: 'completed',
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    return orgId;
  }

  afterAll(async () => {
    const session = await provider.openOrg(orgIds[0] ?? 'cleanup');
    await session.kysely.deleteFrom('orgs').where('id', 'in', orgIds).execute();
    await provider.onModuleDestroy();
    rmSync(home, { recursive: true, force: true });
  });

  test('a completed run schedules the memory pass, which writes a PG cursor and no SQLite row', async () => {
    const orgId = await seedOrg();
    const catalog = new ModelCatalog(orgId, providers, models);
    await catalog.refresh();
    const session = await openRunStoreSession(provider, orgId);
    const deps = {
      orgId,
      persistence: provider,
      transactions,
      agents,
      threads,
      threadMembers,
      actors,
      providers,
      models,
      catalog,
      machineConfig: {
        get: () => ({
          id: 'test-host',
          name: 'test-host',
          listen: '',
          token: '',
        }),
        set: () => {},
      },
      secrets: new NoopSecrets(),
      logger: new RecordingLogger(),
    };
    const stores = createOrgRunStores(deps, session);

    await stores.runEvents.appendForThread('thread-1', 'run-1', [
      { type: 'user', text: 'hello' } as SessionEvent,
      { type: 'run.completed' } as SessionEvent,
    ]);

    let cursor = await findConsolidationCursor(session.kysely, orgId, 'agent-1', 'thread-1');
    for (let attempt = 0; cursor === undefined && attempt < 50; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      cursor = await findConsolidationCursor(session.kysely, orgId, 'agent-1', 'thread-1');
    }
    expect(cursor?.lastRunId).toBe('run-1');
    expect(cursor?.lastSeq).toBeGreaterThan(0);

    const memory = await provider.openOrg(orgId);
    const facts = await memory.kysely
      .selectFrom('memory_facts')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    expect(facts).toEqual([]);
    expect(existsSync(join(home, 'orgs', orgId, 'org.db'))).toBe(false);
  });
});
