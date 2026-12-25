import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { parseThreadEventText } from '@harnesys/studio-shared';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { SessionEvent } from 'harnesys';
import { CREATE_THREAD_MESSAGE_QUEUE_SQL } from '../org-sqlite/org-sql.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  sessionProvider,
  transactionStoreOf,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import {
  backgroundReportTextOf,
  createBackgroundReportFn,
  tailTextOf,
} from './org-runtime-run-control.ts';

function answer(text: string): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
    text,
  };
}

function reasoning(text: string): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
    reasoning: text,
  };
}

function toolEvent(name: string, phase: 'completed' | 'failed' | 'requested'): SessionEvent {
  return { type: 'tool', name, phase, toolCallId: `call-${name}` };
}

describe('tailTextOf', () => {
  test('merges adjacent block text into readable text', () => {
    expect(tailTextOf(['f', 'oto', 'n', 'e', 't'].map(answer))).toBe('fotonet');
  });

  test('keeps tool markers between text runs', () => {
    const tail = tailTextOf([
      answer('check'),
      answer('ing out'),
      toolEvent('shell', 'completed'),
      answer('next step'),
    ]);
    expect(tail).toBe('checking out | shell:completed | next step');
  });

  test('tags reasoning runs', () => {
    expect(tailTextOf([reasoning('hmm '), answer('ok')])).toBe('thinking: hmm | ok');
  });

  test('caps the tail length and keeps the newest text', () => {
    const events: SessionEvent[] = Array.from({ length: 300 }, (_, i) => answer(`word${i} `));
    const tail = tailTextOf(events) ?? '';
    expect(tail.length).toBeLessThanOrEqual(600);
    expect(tail.endsWith('word299')).toBe(true);
  });

  test('returns undefined when no tail content exists', () => {
    expect(tailTextOf([])).toBeUndefined();
  });
});

describe('backgroundReportTextOf', () => {
  test('lists the performed write effects when an agent was stopped', () => {
    const event = parseThreadEventText(
      backgroundReportTextOf({
        spawnId: 'spn-1',
        agentName: 'uploader',
        agentId: 'agent-1',
        error: { code: 'spawn_aborted', message: 'spawn aborted before the child finished' },
        effects: {
          entries: [
            { tool: 'mcp__api__upload', ok: true, note: '{"status":201,"id":"f-1"}' },
            { tool: 'shell', ok: false, note: 'connection reset' },
          ],
          omitted: 6,
        },
      }),
    );
    expect(event?.kind).toBe('background');
    expect(event?.status).toBe('stopped');
    expect(event?.source).toBe('uploader');
    expect(event?.code).toBe('spn-1');
    expect(event?.body).toContain('Write effects performed (8):');
    expect(event?.body).toContain('- `mcp__api__upload` {"status":201,"id":"f-1"}');
    expect(event?.body).toContain('- `shell` → FAILED connection reset');
    expect(event?.body).toContain('+6 more write operations not shown');
    expect(event?.instructions).toBe('');
  });

  test('keeps a bare stop event when there are no write effects', () => {
    const event = parseThreadEventText(
      backgroundReportTextOf({
        spawnId: 'spn-9',
        agentId: 'agent-1',
        error: { code: 'spawn_aborted', message: 'spawn aborted before the child finished' },
        effects: { entries: [], omitted: 0 },
      }),
    );
    expect(event?.kind).toBe('background');
    expect(event?.status).toBe('stopped');
    expect(event?.source).toBe('agent-1');
    expect(event?.code).toBe('spn-9');
    expect(event?.body).toBe('');
  });

  test('appends unavailable capabilities to the stop report', () => {
    const event = parseThreadEventText(
      backgroundReportTextOf({
        spawnId: 'spn-3',
        agentId: 'coder',
        error: { code: 'spawn_aborted', message: 'spawn aborted before the child finished' },
        caps: ['wait — interactive tool: this run has no user to answer'],
      }),
    );
    expect(event?.status).toBe('stopped');
    expect(event?.body).toContain('Capabilities unavailable for this agent:');
    expect(event?.body).toContain('- wait — interactive tool');
  });

  test('lists blocked tool calls on a failure report', () => {
    const event = parseThreadEventText(
      backgroundReportTextOf({
        spawnId: 'spn-6',
        agentId: 'coder',
        error: {
          code: 'delegated_ask',
          message: 'background child requested a permission ask: write_file (tool:write_file)',
        },
        blocked: [{ tool: 'write_file', reason: 'tool:write_file: allow tool:write_file?' }],
      }),
    );
    expect(event?.status).toBe('failed');
    expect(event?.body).toContain('Blocked tool calls (1):');
    expect(event?.body).toContain('- `write_file`: tool:write_file: allow tool:write_file?');
  });

  test('finished report points to agents_run status for the full output', () => {
    const event = parseThreadEventText(
      backgroundReportTextOf({
        spawnId: 'spn-7',
        agentName: 'researcher',
        agentId: 'agent-9',
        output: 'done here',
      }),
    );
    expect(event?.kind).toBe('background');
    expect(event?.status).toBe('finished');
    expect(event?.source).toBe('researcher');
    expect(event?.code).toBe('spn-7');
    expect(event?.body).toBe('done here');
    expect(event?.instructions).toContain('agents_run');
    expect(event?.instructions).toContain('spn-7');
  });

  test('empty finished report still carries the agents_run status hint', () => {
    const event = parseThreadEventText(
      backgroundReportTextOf({ spawnId: 'spn-8', agentId: 'agent-9', output: '' }),
    );
    expect(event?.status).toBe('finished');
    expect(event?.body).toBe('');
    expect(event?.instructions).toContain(
      'Use `agents_run` action `status` with spawnId `spn-8` and `output: true` for the full output.',
    );
  });

  test('failure reports never point at the agents_run board', () => {
    const event = parseThreadEventText(
      backgroundReportTextOf({
        spawnId: 'spn-5',
        agentId: 'agent-9',
        error: { code: 'restart_orphaned', message: 'superseded by respawn' },
      }),
    );
    expect(event?.kind).toBe('background');
    expect(event?.status).toBe('failed');
    expect(event?.body).toContain('`restart_orphaned`: superseded by respawn');
    expect(event?.instructions).toBe('');
  });
});

describe('createBackgroundReportFn report identity', () => {
  test('a settlement reported twice enqueues one message with a stable client event id', async () => {
    const sqlite = new Database(':memory:');
    ensureOrgSchema((sql) => sqlite.exec(sql));
    const db = drizzle(sqlite, { schema });
    const kysely = createBunSqliteKysely<OrgDB>(sqlite);
    const orgId = 'org-1';
    const now = new Date().toISOString();
    db.insert(schema.agentsTable)
      .values({
        id: 'ag-1',
        orgId,
        name: 'parent',
        role: 'worker',
        instructions: 'x',
        level: 'top',
        parentId: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(schema.threadsTable)
      .values({ id: 'th-1', orgId, title: 't', createdAt: now, updatedAt: now })
      .run();
    const session: OrgSession = {
      orgId,
      dialect: 'sqlite',
      db,
      sqlite,
      kysely,
      kyselyReader: kysely,
    };
    const persistence = sessionProvider(new Map([[orgId, session]]));
    let queued = 0;
    let resolveBoth: () => void = () => {};
    const bothQueued = new Promise<void>((resolve) => {
      resolveBoth = resolve;
    });
    const report = createBackgroundReportFn({
      transactions: transactionStoreOf(session),
      persistence,
      orgId,
      onQueued: () => {
        queued += 1;
        if (queued === 2) {
          resolveBoth();
        }
      },
    });
    const input = {
      threadId: 'th-1',
      parentAgentId: 'ag-1',
      spawnId: 'spn-dup',
      agentId: 'ag-1',
      output: 'done',
    };
    const reports = [report(input), report(input)];
    await bothQueued;
    await Promise.all(reports);
    const rows = sqlite
      .query('SELECT client_event_id FROM thread_message_queue ORDER BY queued_at')
      .all() as Array<{ client_event_id: string | null }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.client_event_id).toBe('bg-report:spn-dup');
  });
});

describe('createBackgroundReportFn spawn failure signal', () => {
  interface Failure {
    threadId: string;
    spawnId: string;
    code: string;
    message: string;
  }

  function reportFn() {
    const sqlite = new Database(':memory:');
    sqlite.exec(CREATE_THREAD_MESSAGE_QUEUE_SQL);
    const db = drizzle(sqlite, { schema });
    const kysely = createBunSqliteKysely<OrgDB>(sqlite);
    const orgId = 'org-1';
    const session: OrgSession = {
      orgId,
      dialect: 'sqlite',
      db,
      sqlite,
      kysely,
      kyselyReader: kysely,
    };
    const persistence = sessionProvider(new Map([[orgId, session]]));
    const failures: Failure[] = [];
    const report = createBackgroundReportFn({
      transactions: transactionStoreOf(session),
      persistence,
      orgId,
      onSpawnFailed: (failure) => failures.push(failure),
    });
    return { report, failures };
  }

  test('a failed spawn surfaces the failure with code and message', async () => {
    const { report, failures } = reportFn();
    await report({
      threadId: 'th-1',
      parentAgentId: 'ag-1',
      spawnId: 'spn-1',
      agentId: 'agent-9',
      error: { code: 'budget_exceeded', message: 'budget exhausted' },
    });
    expect(failures).toEqual([
      { threadId: 'th-1', spawnId: 'spn-1', code: 'budget_exceeded', message: 'budget exhausted' },
    ]);
  });

  test('a user-initiated stop is not a failure', async () => {
    const { report, failures } = reportFn();
    await report({
      threadId: 'th-1',
      parentAgentId: 'ag-1',
      spawnId: 'spn-2',
      agentId: 'agent-9',
      error: { code: 'spawn_aborted', message: 'spawn aborted before the child finished' },
    });
    expect(failures).toHaveLength(0);
  });

  test('a successful spawn reports no failure', async () => {
    const { report, failures } = reportFn();
    await report({
      threadId: 'th-1',
      parentAgentId: 'ag-1',
      spawnId: 'spn-3',
      agentId: 'agent-9',
      output: 'done',
    });
    expect(failures).toHaveLength(0);
  });
});
