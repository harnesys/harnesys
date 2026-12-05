import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { sessionProvider } from '../persistence/sqlite/persistence-session.fixture.ts';
import type { OrgTransactionHarness } from '../persistence/transaction/org-transaction.fixture.ts';
import { createOrgTransactionHarness } from '../persistence/transaction/org-transaction.fixture.ts';
import { OrgMemorySettingsStore } from './org-memory-settings.store.ts';

const ORG_ID = 'org-1';

describe('OrgMemorySettingsStore', () => {
  let harness: OrgTransactionHarness;
  let store: OrgMemorySettingsStore;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
    bindOrgTransactions(harness.store);
    store = new OrgMemorySettingsStore(sessionProvider(harness.sessions));
  });

  afterEach(() => {
    unbindOrgTransactions();
    harness.dispose();
  });

  test('model id pins roundtrip and clear to auto', async () => {
    expect(await store.embedModelId(ORG_ID)).toBeUndefined();
    expect(await store.decisionModelId(ORG_ID)).toBeUndefined();
    await store.setEmbedModelId(ORG_ID, 'm-embed-1');
    await store.setDecisionModelId(ORG_ID, 'm-decision-1');
    expect(await store.embedModelId(ORG_ID)).toBe('m-embed-1');
    expect(await store.decisionModelId(ORG_ID)).toBe('m-decision-1');
    await store.setEmbedModelId(ORG_ID, null);
    expect(await store.embedModelId(ORG_ID)).toBeUndefined();
    expect(await store.decisionModelId(ORG_ID)).toBe('m-decision-1');
  });

  test('crawl record persists and pins survive a crawl write', async () => {
    expect(await store.crawlInfo(ORG_ID)).toBeUndefined();
    await store.setEmbedModelId(ORG_ID, 'm-embed-1');
    await store.setDecisionModelId(ORG_ID, 'm-decision-1');
    await store.saveCrawlInfo(ORG_ID, {
      lastCrawlAt: '2026-10-24T06:00:00.000Z',
      lastCrawlSummary:
        '2 agents · 1 threads consolidated · 3 facts · 0 reflections · 0 promotions',
    });
    expect(await store.crawlInfo(ORG_ID)).toEqual({
      lastCrawlAt: '2026-10-24T06:00:00.000Z',
      lastCrawlSummary:
        '2 agents · 1 threads consolidated · 3 facts · 0 reflections · 0 promotions',
    });
    expect(await store.embedModelId(ORG_ID)).toBe('m-embed-1');
    expect(await store.decisionModelId(ORG_ID)).toBe('m-decision-1');
  });
});
