import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import type { OrgTransactionHarness } from '../persistence/transaction/org-transaction.fixture.ts';
import { createOrgTransactionHarness } from '../persistence/transaction/org-transaction.fixture.ts';
import { MemoryCrawler } from './memory-crawler.ts';

const ORG_ID = 'org-1';

function agentRecord(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG_ID,
    name: 'agent-1',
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
    config: {},
    hooks: [],
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  };
}

describe('MemoryCrawler pass chaining', () => {
  let harness: OrgTransactionHarness;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
  });

  afterEach(() => {
    harness.dispose();
  });

  test('one crawl agent pass calls reflect and promote once each', async () => {
    const crawler = new MemoryCrawler(
      {} as never,
      harness.provider,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      harness.store,
      {} as never,
      {} as never,
      new RecordingLogger(),
    );
    const calls = { consolidate: 0, reflect: 0, promote: 0 };
    const crawlAgent = Reflect.get(crawler, 'crawlAgent') as (
      orgId: string,
      input: {
        agent: AgentRecord;
        consolidate: { execute: () => Promise<void> };
        reflect: { execute: () => Promise<void> };
        promote: { execute: () => Promise<void> };
        nowMs: number;
      },
    ) => Promise<unknown>;
    await crawlAgent.call(crawler, ORG_ID, {
      agent: agentRecord(),
      consolidate: {
        execute: async () => {
          calls.consolidate += 1;
        },
      },
      reflect: {
        execute: async () => {
          calls.reflect += 1;
        },
      },
      promote: {
        execute: async () => {
          calls.promote += 1;
        },
      },
      nowMs: Date.now(),
    });
    expect(calls.consolidate).toBe(0);
    expect(calls.reflect).toBe(1);
    expect(calls.promote).toBe(1);
  });
});
