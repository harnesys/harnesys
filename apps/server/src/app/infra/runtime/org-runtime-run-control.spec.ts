import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { SessionEvent } from 'harnesys';
import { CREATE_THREAD_MESSAGE_QUEUE_SQL } from '../org-sqlite/org-sql.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import {
  backgroundReportTextOf,
  createBackgroundReportFn,
  tailTextOf,
} from './org-runtime-run-control.ts';

function delta(text: string): SessionEvent {
  return { type: 'text-delta', text };
}

function reasoning(text: string): SessionEvent {
  return { type: 'reasoning-delta', text };
}

function toolEvent(name: string, phase: 'completed' | 'failed' | 'requested'): SessionEvent {
  return { type: 'tool', name, phase, toolCallId: `call-${name}` };
}

describe('tailTextOf', () => {
  test('merges streamed text fragments into readable text', () => {
    expect(tailTextOf(['f', 'oto', 'n', 'e', 't'].map(delta))).toBe('fotonet');
  });

  test('keeps tool markers between text runs', () => {
    const tail = tailTextOf([
      delta('check'),
      delta('ing out'),
      toolEvent('shell', 'completed'),
      delta('next step'),
    ]);
    expect(tail).toBe('checking out | shell:completed | next step');
  });

  test('tags reasoning runs', () => {
    expect(tailTextOf([reasoning('hmm '), delta('ok')])).toBe('thinking: hmm | ok');
  });

  test('caps the tail length and keeps the newest text', () => {
    const events: SessionEvent[] = Array.from({ length: 300 }, (_, i) => delta(`word${i} `));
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
    const text = backgroundReportTextOf({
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
    });
    expect(text).toContain('**uploader** (`spn-1`) was stopped.');
    expect(text).toContain('Write effects performed (8):');
    expect(text).toContain('- `mcp__api__upload` {"status":201,"id":"f-1"}');
    expect(text).toContain('- `shell` → FAILED connection reset');
    expect(text).toContain('+6 more write operations not shown');
  });

  test('keeps the plain stop line when there are no write effects', () => {
    expect(
      backgroundReportTextOf({
        spawnId: 'spn-9',
        agentId: 'agent-1',
        error: { code: 'spawn_aborted', message: 'spawn aborted before the child finished' },
        effects: { entries: [], omitted: 0 },
      }),
    ).toBe('Background agent **agent-1** (`spn-9`) was stopped.');
  });

  test('appends absent capabilities to the stop report', () => {
    const text = backgroundReportTextOf({
      spawnId: 'spn-3',
      agentId: 'coder',
      error: { code: 'spawn_aborted', message: 'spawn aborted before the child finished' },
      caps: ['wait — interactive tool: this run has no user to answer'],
    });
    expect(text).toContain('Capabilities absent for this agent:');
    expect(text).toContain('- wait — interactive tool');
  });

  test('finished report points to agents_status for the full output', () => {
    expect(
      backgroundReportTextOf({
        spawnId: 'spn-7',
        agentName: 'researcher',
        agentId: 'agent-9',
        output: 'done here',
      }),
    ).toBe(
      'Background agent **researcher** (`spn-7`) finished.\n\ndone here\n\n' +
        'Use `agents_status` with spawnId `spn-7` and `output: true` for the full output.',
    );
  });

  test('empty finished report still carries the agents_status hint', () => {
    expect(backgroundReportTextOf({ spawnId: 'spn-8', agentId: 'agent-9', output: '' })).toBe(
      'Background agent **agent-9** (`spn-8`) finished.\n\n' +
        'Use `agents_status` with spawnId `spn-8` and `output: true` for the full output.',
    );
  });

  test('failure reports never point at the agents_status board', () => {
    const text = backgroundReportTextOf({
      spawnId: 'spn-5',
      agentId: 'agent-9',
      error: { code: 'restart_orphaned', message: 'superseded by respawn' },
    });
    expect(text).toBe(
      'Background agent **agent-9** (`spn-5`) failed.\n\n`restart_orphaned`: superseded by respawn',
    );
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
    const db = drizzle(sqlite, { schema }) as OrgSqliteDb;
    const failures: Failure[] = [];
    const report = createBackgroundReportFn(db, undefined, (failure) => failures.push(failure));
    return { report, failures };
  }

  test('a failed spawn surfaces the failure with code and message', () => {
    const { report, failures } = reportFn();
    report({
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

  test('a user-initiated stop is not a failure', () => {
    const { report, failures } = reportFn();
    report({
      threadId: 'th-1',
      parentAgentId: 'ag-1',
      spawnId: 'spn-2',
      agentId: 'agent-9',
      error: { code: 'spawn_aborted', message: 'spawn aborted before the child finished' },
    });
    expect(failures).toHaveLength(0);
  });

  test('a successful spawn reports no failure', () => {
    const { report, failures } = reportFn();
    report({
      threadId: 'th-1',
      parentAgentId: 'ag-1',
      spawnId: 'spn-3',
      agentId: 'agent-9',
      output: 'done',
    });
    expect(failures).toHaveLength(0);
  });
});
