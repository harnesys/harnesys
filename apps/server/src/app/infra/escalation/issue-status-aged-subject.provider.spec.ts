import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Kysely, sql } from 'kysely';
import type { EscalationSubjectQuery } from '../../domain/escalation/escalation.port.ts';
import type { EscalationStepRecord } from '../../domain/escalation/escalation.ts';
import { EscalationPolicyStore } from '../org-sqlite/escalation-policy.store.ts';
import { type PersistenceHarness, sqliteHarness } from '../persistence/org-persistence.fixture.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueStatusAgedSubjectProvider } from './issue-status-aged-subject.provider.ts';

const NOW = '2026-12-03T12:00:00.000Z';
const ENTERED = '2026-12-01T08:00:00.000Z';
const COMMENT_AT = '2026-12-02T09:00:00.000Z';
const BLOCKER_CLOSED_AT = '2026-12-02T10:00:00.000Z';

let harness: PersistenceHarness;
let orgId: string;

beforeAll(async () => {
  harness = sqliteHarness(mkdtempSync(join(tmpdir(), 'harnesys-status-aged-')));
  orgId = harness.orgId('status-aged');
  const session = await harness.provider.openOrg(orgId);
  const db = session.kysely;
  await db
    .insertInto('departments')
    .values({
      id: 'unit-1',
      org_id: orgId,
      name: 'Platform',
      parent_id: null,
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
  await sql`
    INSERT INTO issue_boards (id, org_id, name, department_id, created_at, updated_at)
    VALUES ('board-1', ${orgId}, 'Desk', 'unit-1', ${NOW}, ${NOW}),
           ('board-2', ${orgId}, 'Lab', NULL, ${NOW}, ${NOW})
  `.execute(db);
  await sql`
    INSERT INTO board_statuses (id, org_id, board_id, key, label, category, "order", is_entry)
    VALUES
      ('status-blocked-b1', ${orgId}, 'board-1', 'blocked', 'Blocked', 'started', 0, 0),
      ('status-review-b1', ${orgId}, 'board-1', 'review', 'Review', 'started', 1, 0),
      ('status-blocked-b2', ${orgId}, 'board-2', 'blocked', 'Blocked', 'started', 0, 0)
  `.execute(db);
  await insertIssue(db, {
    id: 'issue-blocked',
    boardId: 'board-1',
    statusKey: 'blocked',
    enteredAt: ENTERED,
    archivedAt: null,
  });
  await insertIssue(db, {
    id: 'issue-review',
    boardId: 'board-1',
    statusKey: 'review',
    enteredAt: ENTERED,
    archivedAt: null,
  });
  await insertIssue(db, {
    id: 'issue-never-entered',
    boardId: 'board-1',
    statusKey: 'blocked',
    enteredAt: null,
    archivedAt: null,
  });
  await insertIssue(db, {
    id: 'issue-archived',
    boardId: 'board-1',
    statusKey: 'blocked',
    enteredAt: ENTERED,
    archivedAt: ENTERED,
  });
  await insertIssue(db, {
    id: 'issue-closed',
    boardId: 'board-1',
    statusKey: 'blocked',
    enteredAt: ENTERED,
    archivedAt: null,
    closedAt: ENTERED,
  });
  await insertIssue(db, {
    id: 'issue-blocked-lab',
    boardId: 'board-2',
    statusKey: 'blocked',
    enteredAt: ENTERED,
    archivedAt: null,
  });
  await insertIssue(db, {
    id: 'issue-waiting',
    boardId: 'board-1',
    statusKey: 'blocked',
    enteredAt: ENTERED,
    archivedAt: null,
  });
  await insertIssue(db, {
    id: 'issue-waiting-closed',
    boardId: 'board-1',
    statusKey: 'blocked',
    enteredAt: ENTERED,
    archivedAt: null,
  });
  await insertIssue(db, {
    id: 'issue-related',
    boardId: 'board-1',
    statusKey: 'blocked',
    enteredAt: ENTERED,
    archivedAt: null,
  });
  await insertIssue(db, {
    id: 'issue-blocker-late',
    boardId: 'board-1',
    statusKey: 'blocked',
    enteredAt: ENTERED,
    archivedAt: null,
    closedAt: BLOCKER_CLOSED_AT,
  });
  await insertIssue(db, {
    id: 'issue-waiting-late',
    boardId: 'board-1',
    statusKey: 'blocked',
    enteredAt: ENTERED,
    archivedAt: null,
  });
  await sql`
    INSERT INTO issue_dependencies (org_id, issue_id, depends_on_issue_id, type, created_at)
    VALUES
      (${orgId}, 'issue-waiting', 'issue-blocked', 'blocks', ${NOW}),
      (${orgId}, 'issue-waiting-closed', 'issue-closed', 'blocks', ${NOW}),
      (${orgId}, 'issue-waiting-late', 'issue-blocker-late', 'blocks', ${NOW}),
      (${orgId}, 'issue-related', 'issue-blocked', 'relates', ${NOW})
  `.execute(db);
  await sql`
    INSERT INTO issue_comments (id, org_id, issue_id, author_type, author_agent_id, body, created_at)
    VALUES ('comment-1', ${orgId}, 'issue-blocked', 'agent', NULL, 'still blocked', ${COMMENT_AT})
  `.execute(db);
  await sql`
    INSERT INTO escalation_policies
      (id, org_id, department_id, board_id, name, event, status_keys, enabled, effective_from, created_at, updated_at)
    VALUES
      ('policy-watch', ${orgId}, NULL, NULL, 'Watchdog', 'issue.status_aged',
       ${JSON.stringify(['blocked'])}, 1, ${NOW}, ${NOW}, ${NOW})
  `.execute(db);
});

afterAll(async () => {
  await harness.close();
});

async function insertIssue(
  db: Kysely<OrgDB>,
  input: {
    id: string;
    boardId: string;
    statusKey: string;
    enteredAt: string | null;
    archivedAt: string | null;
    closedAt?: string | null;
  },
): Promise<void> {
  await sql`
    INSERT INTO issues
      (id, org_id, board_id, title, status_key, assignee_actor_id, due_date,
       status_entered_at, archived_at, closed_at, created_at, updated_at)
    VALUES
      (${input.id}, ${orgId}, ${input.boardId}, ${`Issue ${input.id}`}, ${input.statusKey},
       NULL, NULL, ${input.enteredAt}, ${input.archivedAt}, ${input.closedAt ?? null}, ${ENTERED}, ${ENTERED})
  `.execute(db);
}

function step(id: string): EscalationStepRecord {
  return {
    id,
    orgId,
    policyId: 'policy-watch',
    position: 0,
    afterMinutes: 60,
    target: { kind: 'subject-lead' },
    action: { kind: 'notify' },
  };
}

function query(input: { statusKeys?: string[]; boardId?: string | null }): EscalationSubjectQuery {
  return {
    orgId,
    step: step('step-1'),
    now: NOW,
    cutoffAt: '2026-12-03T11:00:00.000Z',
    effectiveFrom: '2026-11-01T00:00:00.000Z',
    unitFilter: { kind: 'exclude', departmentIds: [] },
    limit: 50,
    statusKeys: input.statusKeys ?? ['blocked'],
    boardId: input.boardId ?? null,
  };
}

describe('issue.status_aged subject provider', () => {
  test('subjects are open issues whose status is in the set, anchored on status_entered_at', async () => {
    const provider = new IssueStatusAgedSubjectProvider(harness.provider, policyStore(harness));
    const rows = await provider.listDue(query({ statusKeys: ['blocked', 'review'] }));
    expect(rows.map((row) => row.subjectId).sort()).toEqual([
      'issue-blocked',
      'issue-blocked-lab',
      'issue-related',
      'issue-review',
      'issue-waiting-closed',
      'issue-waiting-late',
    ]);
    const blocked = rows.find((row) => row.subjectId === 'issue-blocked');
    expect(blocked?.anchorAt).toBe(ENTERED);
    expect(blocked?.boardId).toBe('board-1');
    expect(blocked?.owningDepartmentId).toBe('unit-1');
  });

  test('a later comment does not reset the anchor', async () => {
    const provider = new IssueStatusAgedSubjectProvider(harness.provider, policyStore(harness));
    const rows = await provider.listDue(query({}));
    const blocked = rows.find((row) => row.subjectId === 'issue-blocked');
    expect(blocked?.anchorAt).toBe(ENTERED);
    expect(blocked?.anchorAt).not.toBe(COMMENT_AT);
  });

  test('issues without status_entered_at, archived and closed issues never subject', async () => {
    const provider = new IssueStatusAgedSubjectProvider(harness.provider, policyStore(harness));
    const rows = await provider.listDue(query({}));
    const ids = rows.map((row) => row.subjectId);
    expect(ids).not.toContain('issue-never-entered');
    expect(ids).not.toContain('issue-archived');
    expect(ids).not.toContain('issue-closed');
  });

  test('a board-scoped query only sees issues on that board', async () => {
    const provider = new IssueStatusAgedSubjectProvider(harness.provider, policyStore(harness));
    const rows = await provider.listDue(query({ boardId: 'board-1' }));
    expect(rows.map((row) => row.subjectId).sort()).toEqual([
      'issue-blocked',
      'issue-related',
      'issue-waiting-closed',
      'issue-waiting-late',
    ]);
  });

  test('an issue with an open blocks dependency is not status-aged until its blocker closes', async () => {
    const provider = new IssueStatusAgedSubjectProvider(harness.provider, policyStore(harness));
    const rows = await provider.listDue(query({ statusKeys: ['blocked', 'review'] }));
    const ids = rows.map((row) => row.subjectId);
    expect(ids).not.toContain('issue-waiting');
    expect(ids).toContain('issue-waiting-closed');
    expect(ids).toContain('issue-related');
    expect(await provider.findSubject(orgId, 'issue-waiting')).toBeNull();
    expect((await provider.findSubject(orgId, 'issue-waiting-closed'))?.subjectId).toBe(
      'issue-waiting-closed',
    );
  });

  test('waiting time on an open blocker does not count: the anchor restarts at the blocker close', async () => {
    const provider = new IssueStatusAgedSubjectProvider(harness.provider, policyStore(harness));
    const rows = await provider.listDue(query({ statusKeys: ['blocked', 'review'] }));
    const late = rows.find((row) => row.subjectId === 'issue-waiting-late');
    expect(late?.anchorAt).toBe(BLOCKER_CLOSED_AT);
    const waitless = rows.find((row) => row.subjectId === 'issue-waiting-closed');
    expect(waitless?.anchorAt).toBe(ENTERED);
    expect((await provider.findSubject(orgId, 'issue-waiting-late'))?.anchorAt).toBe(
      BLOCKER_CLOSED_AT,
    );
  });

  test('findSubject accepts issues watched by an enabled policy and rejects unwatched statuses', async () => {
    const store = policyStore(harness);
    const provider = new IssueStatusAgedSubjectProvider(harness.provider, store);
    const stored = await store.findById(orgId, 'policy-watch');
    expect(stored?.statusKeys).toEqual(['blocked']);
    expect(stored?.boardId ?? null).toBeNull();
    const watched = await provider.findSubject(orgId, 'issue-blocked');
    expect(watched?.subjectId).toBe('issue-blocked');
    expect(watched?.anchorAt).toBe(ENTERED);
    expect(await provider.findSubject(orgId, 'issue-never-entered')).toBeNull();
    expect(await provider.findSubject(orgId, 'issue-review')).toBeNull();
  });
});

const policyStore = (harness: PersistenceHarness): EscalationPolicyStore =>
  new EscalationPolicyStore(
    harness.provider,
    new OrgTransactionStore(harness.provider, new RecordingLogger()),
  );
