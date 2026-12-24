import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { type ModelsPort, NOOP_LOGGER } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentPromotionAdapter } from '../../../infra/agent-memory/agent-promotion.adapter.ts';
import { pendingPromotions } from '../../../infra/memory/org-memory-promotion.store.ts';
import { listMemoryTraces } from '../../../infra/memory/org-memory-trace.store.ts';
import type { SqliteOrgSession } from '../../../infra/persistence/persistence-provider.ts';
import { sessionProvider } from '../../../infra/persistence/sqlite/persistence-session.fixture.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../../../infra/persistence/transaction/org-transaction.fixture.ts';
import { PromoteFactsUseCase } from './promote-facts.use-case.ts';

const ORG_ID = 'org-1';
const AGENT_NAME = 'agent-1';
const STAMP = '2026-12-02T00:00:00.000Z';

const failingModels: ModelsPort = {
  get: () => Promise.reject(new Error('triage unavailable')),
};

const agent: AgentRecord = {
  id: 'agent-1',
  orgId: ORG_ID,
  name: AGENT_NAME,
  role: 'worker',
  instructions: '',
  budgetUsdDaily: null,
  level: 'top',
  parentId: null,
  departmentId: null,
  ownerActorId: null,
  executionProfileId: null,
  status: 'active',
  sharedSourceIds: [],
  sourceLevels: {},
  secretNames: [],
  skills: [],
  mcpServers: [],
  enabledPlugins: {},
  defaultModeId: null,
  config: { memoryPolicyJson: { promote: true, promoteThreshold: 8 } },
  hooks: [],
  createdAt: STAMP,
  updatedAt: STAMP,
};

async function seedFact(session: SqliteOrgSession, id: string): Promise<void> {
  await session.kysely
    .insertInto('memory_facts')
    .values({
      id,
      org_id: ORG_ID,
      agent_name: AGENT_NAME,
      scope: 'long',
      text: `fact ${id}`,
      key: null,
      thread_id: null,
      source: 'agent',
      created_at: STAMP,
      updated_at: STAMP,
      importance: 9,
      last_accessed_at: null,
      superseded_by: null,
      archived_at: null,
      embedding: null,
      embedding_model: null,
      embed_error: null,
    })
    .execute();
}

describe('PromoteFactsUseCase', () => {
  let harness: OrgTransactionHarness;
  let session: SqliteOrgSession;
  let useCase: PromoteFactsUseCase;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
    session = harness.sessionOf(ORG_ID);
    useCase = new PromoteFactsUseCase({
      promotions: new AgentPromotionAdapter(sessionProvider(harness.sessions), harness.store),
      logger: NOOP_LOGGER,
      triageRubric: 'Only durable conventions qualify.',
      models: failingModels,
      record: async () => {},
      decisionCoords: async () => ({ provider: 'test', model: 'decision' }),
    });
  });

  afterEach(() => {
    harness.dispose();
  });

  test('triage failure fails closed and records fallback traces', async () => {
    await seedFact(session, 'fact-1');
    await seedFact(session, 'fact-2');

    await useCase.execute(ORG_ID, agent);

    const pending = await pendingPromotions(session.kysely, ORG_ID, AGENT_NAME);
    expect(pending).toEqual([]);
    const traces = await listMemoryTraces(session.kysely, ORG_ID, AGENT_NAME, 10);
    expect(traces).toHaveLength(2);
    expect(traces.every((row) => row.verdict === 'fallback')).toBe(true);
    expect(traces.every((row) => row.reason === 'triage unavailable')).toBe(true);
    expect(traces.every((row) => row.model === 'test / decision')).toBe(true);
  });

  test('promoteOnMissingModel opts into legacy promote-all fallback', async () => {
    await seedFact(session, 'fact-1');
    await useCase.execute(ORG_ID, {
      ...agent,
      config: {
        memoryPolicyJson: { promote: true, promoteThreshold: 8, promoteOnMissingModel: true },
      },
    });
    const pending = await pendingPromotions(session.kysely, ORG_ID, AGENT_NAME);
    expect(pending.map((row) => row.factId)).toEqual(['fact-1']);
  });

  test('missing decision model fails closed by default', async () => {
    await seedFact(session, 'fact-1');
    const noModel = new PromoteFactsUseCase({
      promotions: new AgentPromotionAdapter(sessionProvider(harness.sessions), harness.store),
      logger: NOOP_LOGGER,
      triageRubric: 'Only durable conventions qualify.',
      record: async () => {},
    });
    await noModel.execute(ORG_ID, agent);
    expect(await pendingPromotions(session.kysely, ORG_ID, AGENT_NAME)).toEqual([]);
    const traces = await listMemoryTraces(session.kysely, ORG_ID, AGENT_NAME, 10);
    expect(traces.map((row) => row.verdict)).toEqual(['fallback']);
  });
});
