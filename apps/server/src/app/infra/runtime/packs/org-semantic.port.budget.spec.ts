import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import type { MemoryScopeId, SemanticProjectQueryInput } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import { CREATE_AGENT_MEMORY_SQL } from '../../org-sqlite/org-sql.ts';
import {
  inMemorySqliteProvider,
  RecordingLogger,
} from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import { OrgSemanticPort } from './org-semantic.port.ts';

const SCOPE: MemoryScopeId = { orgId: 'org-1', agentName: 'agent-1', threadId: 'thread-1' };

const INPUT: SemanticProjectQueryInput = {
  query: 'kubernetes deployment',
  scopes: ['long'],
  topK: 10,
  budgetTokens: 200,
  clipChars: 100,
  halfLifeDays: 30,
};

function setup() {
  const sqlite = new Database(':memory:');
  sqlite.exec(CREATE_AGENT_MEMORY_SQL);
  const provider = inMemorySqliteProvider(sqlite);
  bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  return {
    port: new OrgSemanticPort(provider),
    close: () => {
      unbindOrgTransactions();
      sqlite.close();
    },
  };
}

describe('OrgSemanticPort projection budget', () => {
  test('budget counts clipped lines and fills multiple facts', async () => {
    const { port, close } = setup();
    try {
      await port.upsert(SCOPE, { scope: 'long', text: 'x'.repeat(10_000), source: 'agent' });
      await port.upsert(SCOPE, { scope: 'long', text: 'small fact one', source: 'agent' });
      await port.upsert(SCOPE, { scope: 'long', text: 'small fact two', source: 'agent' });
      await port.upsert(SCOPE, { scope: 'long', text: 'small fact three', source: 'agent' });
      const projected = await port.projectForQuery(SCOPE, INPUT);
      expect(projected).toContain('x'.repeat(50));
      expect(projected).toContain('small fact one');
      expect(projected).toContain('small fact two');
      expect(projected).toContain('small fact three');
    } finally {
      close();
    }
  });
});
