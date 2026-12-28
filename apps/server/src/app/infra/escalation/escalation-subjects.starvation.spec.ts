import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type OrgSettings, OrgSettingsSchema } from '@harnesys/contracts';
import { type Kysely, sql } from 'kysely';
import type { EscalationSubjectQuery } from '../../domain/escalation/escalation.port.ts';
import type { EscalationStepRecord } from '../../domain/escalation/escalation.ts';
import { issueDueDateAnchor } from '../../domain/escalation/escalation-due.ts';
import { ESCALATION_STALE_CLAIM_MS } from '../../domain/escalation/escalation-policy.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { EscalationPolicyStore } from '../org-sqlite/escalation-policy.store.ts';
import { type PersistenceHarness, sqliteHarness } from '../persistence/org-persistence.fixture.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ApprovalPendingSubjectProvider } from './approval-pending-subject.provider.ts';
import { IssueOverdueSubjectProvider } from './issue-overdue-subject.provider.ts';
import { IssueStalledSubjectProvider } from './issue-stalled-subject.provider.ts';
import { IssueStatusAgedSubjectProvider } from './issue-status-aged-subject.provider.ts';
import { IssueUnassignedSubjectProvider } from './issue-unassigned-subject.provider.ts';

const NOW = '2026-12-10T12:00:00.000Z';
const CUTOFF = '2026-12-10T11:00:00.000Z';
const EFFECTIVE_FROM = '2026-12-01T00:00:00.000Z';
const STALE_BEFORE = new Date(Date.parse(NOW) - ESCALATION_STALE_CLAIM_MS).toISOString();
const FRESH_CLAIMED_AT = new Date(Date.parse(NOW) - 60_000).toISOString();
const STALE_CLAIMED_AT = new Date(
  Date.parse(NOW) - ESCALATION_STALE_CLAIM_MS - 60_000,
).toISOString();
const TERMINAL_STATES: readonly ('done' | 'skipped' | 'failed')[] = ['done', 'skipped', 'failed'];

class FixedTimeZoneSettings extends OrgSettingsPort {
  constructor(private readonly timeZone: string) {
    super();
  }
  override get(): OrgSettings {
    return OrgSettingsSchema.parse({ timezone: this.timeZone });
  }
  override load(): Promise<OrgSettings> {
    return Promise.resolve(this.get());
  }
  override async set(): Promise<never> {
    throw new Error('not used');
  }
  override evict(): void {}
}

let harness: PersistenceHarness;
let orgId: string;
let db: Kysely<OrgDB>;

beforeAll(async () => {
  harness = sqliteHarness(mkdtempSync(join(tmpdir(), 'harnesys-escalation-starvation-')));
  orgId = harness.orgId('escalation-starvation');
  const session = await harness.provider.openOrg(orgId);
  db = session.kysely;
  await db
    .insertInto('actors')
    .values({
      id: 'actor-agent-1',
      org_id: orgId,
      kind: 'agent',
      ref_id: 'agent-1',
      display_name: 'Coder',
      handle: 'coder',
      avatar: null,
      color: null,
      status: 'active',
      listed: 1,
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
  await sql`
    INSERT INTO issue_boards (id, org_id, name, department_id, created_at, updated_at)
    VALUES ('board-1', ${orgId}, 'Desk', NULL, ${NOW}, ${NOW})
  `.execute(db);
  await sql`
    INSERT INTO board_statuses (id, org_id, board_id, key, label, category, "order", is_entry)
    VALUES
      ('status-backlog', ${orgId}, 'board-1', 'backlog', 'Backlog', 'backlog', 0, 1),
      ('status-started', ${orgId}, 'board-1', 'started', 'In progress', 'started', 1, 0),
      ('status-blocked', ${orgId}, 'board-1', 'blocked', 'Blocked', 'started', 2, 0)
  `.execute(db);
});

afterAll(async () => {
  await harness.close();
});

const pad = (index: number): string => String(index).padStart(3, '0');

const isoAtMinute = (day: number, minuteOffset: number): string =>
  new Date(Date.UTC(2026, 11, day, 8, 0, 0) + minuteOffset * 60_000).toISOString();

function baseQuery(
  stepId: string,
  overrides: Partial<EscalationSubjectQuery> = {},
): EscalationSubjectQuery {
  const step: EscalationStepRecord = {
    id: stepId,
    orgId,
    policyId: `policy-${stepId}`,
    position: 0,
    afterMinutes: 60,
    target: { kind: 'assignee' },
    action: { kind: 'notify' },
  };
  return {
    orgId,
    step,
    now: NOW,
    cutoffAt: CUTOFF,
    staleBefore: STALE_BEFORE,
    effectiveFrom: EFFECTIVE_FROM,
    unitFilter: { kind: 'exclude', departmentIds: [] },
    limit: 50,
    ...overrides,
  };
}

async function insertEscalationEvent(input: {
  id: string;
  stepId: string;
  subjectKind: 'issue' | 'approval';
  subjectId: string;
  anchorAt: string;
  state: 'claimed' | 'done' | 'skipped' | 'failed';
  claimedAt: string;
}): Promise<void> {
  await sql`
    INSERT INTO escalation_events
      (id, org_id, policy_id, policy_name, step_id, step_position, subject_kind, subject_id,
       anchor_at, state, attempts, action_kind, claimed_at, finished_at)
    VALUES
      (${input.id}, ${orgId}, ${`policy-${input.stepId}`}, 'Policy', ${input.stepId}, 0,
       ${input.subjectKind}, ${input.subjectId}, ${input.anchorAt}, ${input.state}, 1,
       'notify', ${input.claimedAt}, ${input.state === 'claimed' ? null : NOW})
  `.execute(db);
}

async function seedStarvationEvent(input: {
  index: number;
  stepId: string;
  subjectKind: 'issue' | 'approval';
  subjectId: string;
  anchorAt: string;
}): Promise<void> {
  if (input.index <= 50) {
    await insertEscalationEvent({
      id: `ev-${input.subjectId}`,
      stepId: input.stepId,
      subjectKind: input.subjectKind,
      subjectId: input.subjectId,
      anchorAt: input.anchorAt,
      state: TERMINAL_STATES[input.index % TERMINAL_STATES.length] ?? 'done',
      claimedAt: STALE_CLAIMED_AT,
    });
    return;
  }
  if (input.index === 56 || input.index === 57) {
    await insertEscalationEvent({
      id: `ev-${input.subjectId}`,
      stepId: input.stepId,
      subjectKind: input.subjectKind,
      subjectId: input.subjectId,
      anchorAt: input.anchorAt,
      state: 'claimed',
      claimedAt: input.index === 56 ? FRESH_CLAIMED_AT : STALE_CLAIMED_AT,
    });
  }
}

const expectedTail = (prefix: string): string[] => [
  `${prefix}-051`,
  `${prefix}-052`,
  `${prefix}-053`,
  `${prefix}-054`,
  `${prefix}-055`,
  `${prefix}-057`,
];

describe('escalation subject providers avoid sweep starvation', () => {
  test('issue.unassigned skips finalized & active-claimed rows, returns #51..55 and retries stale claims', async () => {
    const stepId = 'step-unassigned-starve';
    for (let i = 1; i <= 57; i += 1) {
      const id = `unassigned-${pad(i)}`;
      const ts = isoAtMinute(2, i);
      await sql`
        INSERT INTO issues
          (id, org_id, board_id, title, status_key, assignee_actor_id, created_at, updated_at)
        VALUES (${id}, ${orgId}, 'board-1', ${id}, 'started', NULL, ${ts}, ${ts})
      `.execute(db);
      await seedStarvationEvent({
        index: i,
        stepId,
        subjectKind: 'issue',
        subjectId: id,
        anchorAt: ts,
      });
    }
    const rows = await new IssueUnassignedSubjectProvider(harness.provider).listDue(
      baseQuery(stepId),
    );
    expect(rows.map((row) => row.subjectId)).toEqual(expectedTail('unassigned'));
  });

  test('issue.stalled skips finalized & active-claimed rows, returns #51..55 and retries stale claims', async () => {
    const stepId = 'step-stalled-starve';
    for (let i = 1; i <= 57; i += 1) {
      const id = `stalled-${pad(i)}`;
      const ts = isoAtMinute(3, i);
      await sql`
        INSERT INTO issues
          (id, org_id, board_id, title, status_key, assignee_actor_id, created_at, updated_at)
        VALUES (${id}, ${orgId}, 'board-1', ${id}, 'started', 'actor-agent-1', ${ts}, ${ts})
      `.execute(db);
      await seedStarvationEvent({
        index: i,
        stepId,
        subjectKind: 'issue',
        subjectId: id,
        anchorAt: ts,
      });
    }
    const rows = await new IssueStalledSubjectProvider(harness.provider).listDue(baseQuery(stepId));
    expect(rows.map((row) => row.subjectId)).toEqual(expectedTail('stalled'));
  });

  test('issue.status_aged skips finalized & active-claimed rows, returns #51..55 and retries stale claims', async () => {
    const stepId = 'step-status-aged-starve';
    for (let i = 1; i <= 57; i += 1) {
      const id = `aged-${pad(i)}`;
      const ts = isoAtMinute(4, i);
      await sql`
        INSERT INTO issues
          (id, org_id, board_id, title, status_key, status_entered_at, created_at, updated_at)
        VALUES (${id}, ${orgId}, 'board-1', ${id}, 'blocked', ${ts}, ${ts}, ${ts})
      `.execute(db);
      await seedStarvationEvent({
        index: i,
        stepId,
        subjectKind: 'issue',
        subjectId: id,
        anchorAt: ts,
      });
    }
    const policyStore = new EscalationPolicyStore(
      harness.provider,
      new OrgTransactionStore(harness.provider, new RecordingLogger()),
    );
    const rows = await new IssueStatusAgedSubjectProvider(harness.provider, policyStore).listDue(
      baseQuery(stepId, { statusKeys: ['blocked'], boardId: 'board-1' }),
    );
    expect(rows.map((row) => row.subjectId)).toEqual(expectedTail('aged'));
  });

  test('approval.pending skips finalized & active-claimed rows, returns #51..55 and retries stale claims', async () => {
    const stepId = 'step-approval-starve';
    for (let i = 1; i <= 57; i += 1) {
      const id = `approval-${pad(i)}`;
      const ts = isoAtMinute(5, i);
      await sql`
        INSERT INTO approvals
          (id, org_id, run_id, agent_id, interrupt_id, kind, question, options, status, created_at)
        VALUES
          (${id}, ${orgId}, ${`run-${i}`}, 'agent-1', ${`ask-${i}`}, 'tool', 'Proceed?', '[]',
           'pending', ${ts})
      `.execute(db);
      await seedStarvationEvent({
        index: i,
        stepId,
        subjectKind: 'approval',
        subjectId: id,
        anchorAt: ts,
      });
    }
    const rows = await new ApprovalPendingSubjectProvider(harness.provider).listDue(
      baseQuery(stepId),
    );
    expect(rows.map((row) => row.subjectId)).toEqual(expectedTail('approval'));
  });

  test('issue.overdue avoids starvation from pre-effectiveFrom backlog and finalized rows for both ISO and date-only due dates', async () => {
    const stepId = 'step-overdue-starve';
    const timeZone = 'Europe/Moscow';
    for (let i = 1; i <= 60; i += 1) {
      const id = `overdue-old-${pad(i)}`;
      const dueDate = i <= 50 ? '2026-11-15' : '2026-11-30T12:00:00.000Z';
      await sql`
        INSERT INTO issues
          (id, org_id, board_id, title, status_key, due_date, created_at, updated_at)
        VALUES (${id}, ${orgId}, 'board-1', ${id}, 'backlog', ${dueDate}, ${EFFECTIVE_FROM}, ${EFFECTIVE_FROM})
      `.execute(db);
    }
    for (let i = 1; i <= 57; i += 1) {
      const id = `overdue-new-${pad(i)}`;
      const dueDate = i <= 30 ? '2026-12-03' : isoAtMinute(4, i);
      const anchorAt = issueDueDateAnchor(dueDate, timeZone) ?? '';
      await sql`
        INSERT INTO issues
          (id, org_id, board_id, title, status_key, due_date, created_at, updated_at)
        VALUES (${id}, ${orgId}, 'board-1', ${id}, 'backlog', ${dueDate}, ${EFFECTIVE_FROM}, ${EFFECTIVE_FROM})
      `.execute(db);
      await seedStarvationEvent({
        index: i,
        stepId,
        subjectKind: 'issue',
        subjectId: id,
        anchorAt,
      });
    }
    await sql`
      INSERT INTO issues
        (id, org_id, board_id, title, status_key, due_date, created_at, updated_at)
      VALUES
        ('overdue-moved', ${orgId}, 'board-1', 'overdue-moved', 'backlog', '2026-12-05',
         ${EFFECTIVE_FROM}, ${EFFECTIVE_FROM})
    `.execute(db);
    await insertEscalationEvent({
      id: 'ev-overdue-moved-old',
      stepId,
      subjectKind: 'issue',
      subjectId: 'overdue-moved',
      anchorAt: issueDueDateAnchor('2026-12-02', timeZone) ?? '',
      state: 'done',
      claimedAt: STALE_CLAIMED_AT,
    });
    const provider = new IssueOverdueSubjectProvider(
      harness.provider,
      new FixedTimeZoneSettings(timeZone),
    );
    const rows = await provider.listDue(baseQuery(stepId));
    expect(rows.map((row) => row.subjectId)).toEqual([
      ...expectedTail('overdue-new'),
      'overdue-moved',
    ]);
  });
});
