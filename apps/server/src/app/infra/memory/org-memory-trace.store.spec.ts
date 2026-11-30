import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { CREATE_MEMORY_TRACES_SQL } from '../org-sqlite/org-sql-memory.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import { MEMORY_TRACES_KEEP, OrgMemoryTraceStore } from './org-memory-trace.store.ts';

function setup() {
  const sqlite = new Database(':memory:');
  sqlite.exec(CREATE_MEMORY_TRACES_SQL);
  const db = drizzle(sqlite, { schema });
  return { store: new OrgMemoryTraceStore(db), close: () => sqlite.close() };
}

function seedRow(index: number) {
  const stamp = new Date(Date.UTC(2026, 9, 1, 0, 0, index)).toISOString();
  return {
    id: `trace-${String(index).padStart(3, '0')}`,
    agentName: 'agent-1',
    factId: `fact-${index}`,
    text: `fact ${index}`,
    importance: 8,
    verdict: 'promoted' as const,
    probability: 0.9,
    threshold: 0.5,
    model: 'openai / decision',
    reason: null,
    instructions: `rubric snapshot ${String(index)}`,
    createdAt: stamp,
  };
}

describe('OrgMemoryTraceStore', () => {
  test('recordAll inserts and list returns newest first up to the limit', () => {
    const { store, close } = setup();
    try {
      store.recordAll('org-1', [seedRow(1), seedRow(2)]);
      const rows = store.list('org-1', 'agent-1', 1);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.factId).toBe('fact-2');
      expect(rows[0]?.verdict).toBe('promoted');
      expect(rows[0]?.threshold).toBe(0.5);
    } finally {
      close();
    }
  });

  test('instructions roundtrip and rows recorded without instructions read back null', () => {
    const { store, close } = setup();
    try {
      store.recordAll('org-1', [
        seedRow(1),
        { ...seedRow(2), id: 'trace-2-legacy', instructions: undefined },
      ]);
      const rows = store.list('org-1', 'agent-1', 10);
      expect(rows.find((row) => row.factId === 'fact-1')?.instructions).toBe('rubric snapshot 1');
      expect(rows.find((row) => row.factId === 'fact-2')?.instructions).toBeNull();
    } finally {
      close();
    }
  });

  test('recordAll prunes to the newest kept rows per agent', () => {
    const { store, close } = setup();
    try {
      const batch = Array.from({ length: MEMORY_TRACES_KEEP + 20 }, (_, index) => seedRow(index));
      store.recordAll('org-1', batch);
      const rows = store.list('org-1', 'agent-1', 500);
      expect(rows).toHaveLength(MEMORY_TRACES_KEEP);
      expect(rows[0]?.factId).toBe(`fact-${MEMORY_TRACES_KEEP + 19}`);
      expect(rows.at(-1)?.factId).toBe('fact-20');
    } finally {
      close();
    }
  });

  test('prune keeps the newest rows of other agents untouched', () => {
    const { store, close } = setup();
    try {
      const other = { ...seedRow(1), id: 'trace-other', agentName: 'agent-2' };
      store.recordAll(
        'org-1',
        Array.from({ length: MEMORY_TRACES_KEEP + 5 }, (_, i) => seedRow(i)),
      );
      store.recordAll('org-1', [other]);
      expect(store.list('org-1', 'agent-1', 500)).toHaveLength(MEMORY_TRACES_KEEP);
      expect(store.list('org-1', 'agent-2', 500)).toHaveLength(1);
    } finally {
      close();
    }
  });
});
