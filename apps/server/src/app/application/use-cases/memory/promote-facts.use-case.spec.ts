import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { type ModelsPort, NOOP_LOGGER } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentPromotionAdapter } from '../../../infra/agent-memory/agent-promotion.adapter.ts';
import { OrgMemoryPromotionStore } from '../../../infra/memory/org-memory-promotion.store.ts';
import { OrgMemoryTraceStore } from '../../../infra/memory/org-memory-trace.store.ts';
import type { OrgSqliteDb } from '../../../infra/org-sqlite/org-sqlite-session.ts';
import { memoryFactsTable } from '../../../infra/org-sqlite/schema/agent-memory.ts';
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
  modelId: 'model-1',
  budgetUsdDaily: null,
  level: 'top',
  parentId: null,
  departmentId: null,
  executionProfileId: null,
  status: 'active',
  sharedSourceIds: [],
  sourceLevels: {},
  secretNames: [],
  skills: [],
  mcpServers: [],
  enabledPlugins: {},
  defaultModeId: null,
  defaultRunDirectory: null,
  config: { memoryPolicyJson: { promote: true, promoteThreshold: 8 } },
  hooks: [],
  createdAt: STAMP,
  updatedAt: STAMP,
};

function seedFact(db: OrgSqliteDb, id: string): void {
  db.insert(memoryFactsTable)
    .values({
      id,
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      scope: 'long',
      text: `fact ${id}`,
      source: 'agent',
      importance: 9,
      createdAt: STAMP,
      updatedAt: STAMP,
    })
    .run();
}

describe('PromoteFactsUseCase', () => {
  let harness: OrgTransactionHarness;
  let db: OrgSqliteDb;
  let useCase: PromoteFactsUseCase;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
    db = harness.sessionOf(ORG_ID).db;
    useCase = new PromoteFactsUseCase({
      promotions: new AgentPromotionAdapter(harness.layout, harness.store),
      logger: NOOP_LOGGER,
      triageRubric: 'Only durable conventions qualify.',
      models: failingModels,
      decisionCoords: async () => ({ provider: 'test', model: 'decision' }),
    });
  });

  afterEach(() => {
    harness.dispose();
  });

  test('triage failure applies fallback verdicts and records traces', async () => {
    seedFact(db, 'fact-1');
    seedFact(db, 'fact-2');

    await useCase.execute(ORG_ID, agent);

    const pending = new OrgMemoryPromotionStore(db).pendingOf(ORG_ID, AGENT_NAME);
    expect(pending.map((row) => row.factId).sort()).toEqual(['fact-1', 'fact-2']);
    const traces = new OrgMemoryTraceStore(db).list(ORG_ID, AGENT_NAME, 10);
    expect(traces).toHaveLength(2);
    expect(traces.every((row) => row.verdict === 'fallback')).toBe(true);
    expect(traces.every((row) => row.reason === 'triage unavailable')).toBe(true);
    expect(traces.every((row) => row.model === 'test / decision')).toBe(true);
  });
});
