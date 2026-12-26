import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import type { PendingSessionEvent } from 'harnesys';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  RecordingLogger,
  sessionProvider,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createDetachedRunStores } from './detached-run-stores.ts';

const ORG = 'org-detached';
const THREAD = 'thread-detached';
const THREAD2 = 'thread-detached-2';
const AT = '2026-01-01T00:00:00.000Z';

class RecordingApprovals extends ApprovalStorePort {
  readonly cancelledRuns: string[] = [];
  override async markRunCancelled(_orgId: string, runId: string): Promise<ApprovalRecord[]> {
    this.cancelledRuns.push(runId);
    return [];
  }
  request(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  decide(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  list(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  get(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  getByRunInterrupt(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  listResumable(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  markResumeApplied(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  markResumeCancelled(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  setArchived(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
}

function setup() {
  const sqlite = new Database(':memory:');
  ensureOrgSchema((sql) => sqlite.exec(sql));
  sqlite.exec(`
    INSERT INTO threads (id, org_id, title, created_at, updated_at)
    VALUES ('${THREAD}', '${ORG}', 't', '${AT}', '${AT}');
    INSERT INTO agents (id, org_id, name, role, instructions, config, level, placement, status, created_at, updated_at)
    VALUES ('agent-1', '${ORG}', 'Genie', 'worker', '', '{}', 'top', '{"prefer":"any"}', 'active', '${AT}', '${AT}');
    INSERT INTO actors (id, org_id, kind, ref_id, display_name, status, listed, created_at, updated_at)
    VALUES ('actor-agent-1', '${ORG}', 'agent', 'agent-1', 'Genie', 'active', 1, '${AT}', '${AT}');
    INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, attempt, lease_epoch, last_seq, start_thread_seq, via, created_at, updated_at)
    VALUES ('run-cancel', '${ORG}', '${THREAD}', 'agent-1', 'Genie', 'running', 1, 1, 0, 0, 'direct', '${AT}', '${AT}');
  `);
  sqlite
    .query(`INSERT INTO threads (id, org_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
    .run(THREAD2, ORG, 't2', AT, AT);
  sqlite
    .query(
      `INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, attempt, lease_epoch, last_seq, start_thread_seq, via, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run('run-complete', ORG, THREAD2, 'agent-1', 'Genie', 'running', 1, 1, 0, 0, 'direct', AT, AT);
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session: OrgSession = {
    orgId: ORG,
    dialect: 'sqlite',
    sqlite,
    kysely,
    kyselyReader: kysely,
  };
  const persistence = sessionProvider(new Map([[ORG, session]]));
  const transactions = new OrgTransactionStore(persistence, new RecordingLogger());
  bindOrgTransactions(transactions);
  return { sqlite, persistence, transactions };
}

afterEach(() => {
  unbindOrgTransactions();
});

describe('detached control run stores', () => {
  test('prepares run events and runs cancel/terminal observers', async () => {
    const { sqlite, persistence, transactions } = setup();
    const approvals = new RecordingApprovals();
    const stores = await createDetachedRunStores({
      orgId: ORG,
      persistence,
      transactions,
      approvals,
      logger: new RecordingLogger(),
    });

    await stores.lifecycle.transition('run-cancel', 1, {
      from: 'running',
      to: 'cancelled',
      events: [{ type: 'run.cancelled', reason: 'test cancel' } as PendingSessionEvent],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(approvals.cancelledRuns).toEqual(['run-cancel']);

    await stores.lifecycle.transition('run-complete', 1, {
      from: 'running',
      to: 'completed',
      events: [{ type: 'run.completed' } as PendingSessionEvent],
    });
    const row = sqlite
      .query(`SELECT metadata FROM run_events WHERE run_id = ? AND type = 'run.completed'`)
      .get('run-complete') as { metadata: string } | null;
    expect(row).not.toBeNull();
    const metadata = JSON.parse(row?.metadata ?? '{}') as {
      author?: { provider?: string; providerUserId?: string; actorId?: string };
    };
    expect(metadata.author).toMatchObject({
      provider: 'agent',
      providerUserId: 'agent-1',
      actorId: 'actor-agent-1',
    });
  });
});
