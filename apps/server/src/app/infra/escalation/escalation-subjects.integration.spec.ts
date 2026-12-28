import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type OrgSettings, OrgSettingsSchema } from '@harnesys/contracts';
import { type Kysely, sql } from 'kysely';
import type { EscalationSubjectQuery } from '../../domain/escalation/escalation.port.ts';
import type { EscalationStepRecord } from '../../domain/escalation/escalation.ts';
import { issueDueDateAnchor } from '../../domain/escalation/escalation-due.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { type PersistenceHarness, sqliteHarness } from '../persistence/org-persistence.fixture.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { ApprovalPendingSubjectProvider } from './approval-pending-subject.provider.ts';
import { IssueOverdueSubjectProvider } from './issue-overdue-subject.provider.ts';
import { IssueStalledSubjectProvider } from './issue-stalled-subject.provider.ts';
import { IssueUnassignedSubjectProvider } from './issue-unassigned-subject.provider.ts';

const NOW = '2026-12-03T12:00:00.000Z';
const OLD = '2026-12-01T08:00:00.000Z';
const COMMENT_AT = '2026-12-02T09:00:00.000Z';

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

beforeAll(async () => {
  harness = sqliteHarness(mkdtempSync(join(tmpdir(), 'harnesys-escalation-subjects-')));
  orgId = harness.orgId('escalation-subjects');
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
  await db
    .insertInto('actors')
    .values([
      {
        id: 'actor-user-1',
        org_id: orgId,
        kind: 'user',
        ref_id: 'user-1',
        display_name: 'Ada',
        handle: 'ada',
        avatar: null,
        color: null,
        status: 'active',
        listed: 1,
        created_at: NOW,
        updated_at: NOW,
      },
      {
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
      },
    ])
    .execute();
  await sql`
    INSERT INTO issue_boards (id, org_id, name, department_id, created_at, updated_at)
    VALUES ('board-1', ${orgId}, 'Desk', 'unit-1', ${NOW}, ${NOW})
  `.execute(db);
  await sql`
    INSERT INTO board_statuses (id, org_id, board_id, key, label, category, "order", is_entry)
    VALUES
      ('status-backlog', ${orgId}, 'board-1', 'backlog', 'Backlog', 'backlog', 0, 1),
      ('status-started', ${orgId}, 'board-1', 'started', 'In progress', 'started', 1, 0)
  `.execute(db);
  await insertIssue(db, {
    id: 'issue-backlog',
    statusKey: 'backlog',
    assigneeActorId: null,
    archivedAt: null,
    dueDate: '2026-12-05',
  });
  await insertIssue(db, {
    id: 'issue-started',
    statusKey: 'started',
    assigneeActorId: null,
    archivedAt: null,
    dueDate: null,
  });
  await insertIssue(db, {
    id: 'issue-archived',
    statusKey: 'started',
    assigneeActorId: null,
    archivedAt: OLD,
    dueDate: null,
  });
  await insertIssue(db, {
    id: 'issue-stalled',
    statusKey: 'started',
    assigneeActorId: 'actor-agent-1',
    archivedAt: null,
    dueDate: null,
  });
  await insertIssue(db, {
    id: 'issue-active',
    statusKey: 'started',
    assigneeActorId: 'actor-agent-1',
    archivedAt: null,
    dueDate: null,
  });
  await insertIssue(db, {
    id: 'issue-overdue',
    statusKey: 'backlog',
    assigneeActorId: null,
    archivedAt: null,
    dueDate: '2026-12-01',
  });
  await sql`
    INSERT INTO issue_comments (id, org_id, issue_id, author_type, author_agent_id, body, created_at)
    VALUES ('comment-1', ${orgId}, 'issue-stalled', 'agent', NULL, 'working', ${COMMENT_AT})
  `.execute(db);
  await sql`
    INSERT INTO issue_executions
      (id, org_id, issue_id, run_id, agent_id, correlation_id, state, requested_status, created_at, updated_at)
    VALUES
      ('execution-active', ${orgId}, 'issue-active', NULL, 'agent-1', 'corr-1', 'active', 'started', ${OLD}, ${OLD})
  `.execute(db);
  await sql`
    INSERT INTO approvals
      (id, org_id, run_id, agent_id, interrupt_id, kind, question, options, status, created_at)
    VALUES
      ('approval-1', ${orgId}, 'run-1', 'agent-1', 'ask-1', 'tool', 'Proceed?', '[]', 'pending', ${OLD})
  `.execute(db);
});

afterAll(async () => {
  await harness.close();
});

async function insertIssue(
  db: Kysely<OrgDB>,
  input: {
    id: string;
    statusKey: string;
    assigneeActorId: string | null;
    archivedAt: string | null;
    dueDate: string | null;
  },
): Promise<void> {
  await sql`
    INSERT INTO issues
      (id, org_id, board_id, title, status_key, assignee_actor_id, due_date,
       archived_at, created_at, updated_at)
    VALUES
      (${input.id}, ${orgId}, 'board-1', ${`Issue ${input.id}`}, ${input.statusKey},
       ${input.assigneeActorId}, ${input.dueDate}, ${input.archivedAt}, ${OLD}, ${OLD})
  `.execute(db);
}

function step(id: string): EscalationStepRecord {
  return {
    id,
    orgId,
    policyId: 'policy-1',
    position: 0,
    afterMinutes: 60,
    target: { kind: 'assignee' },
    action: { kind: 'notify' },
  };
}

function query(eventStep: EscalationStepRecord): EscalationSubjectQuery {
  return {
    orgId,
    step: eventStep,
    now: NOW,
    cutoffAt: '2026-12-03T11:00:00.000Z',
    effectiveFrom: '2026-11-01T00:00:00.000Z',
    unitFilter: { kind: 'exclude', departmentIds: [] },
    limit: 50,
  };
}

describe('escalation subject providers', () => {
  test('issue.unassigned only sees open started cards without an assignee', async () => {
    const provider = new IssueUnassignedSubjectProvider(harness.provider);
    const rows = await provider.listDue(query(step('unassigned')));
    expect(rows.map((row) => row.subjectId)).toEqual(['issue-started']);
    expect(rows[0]?.owningDepartmentId).toBe('unit-1');
    expect(rows[0]?.assigneeActorId).toBeNull();
  });

  test('issue.stalled ignores backlog, archived and actively executed cards and anchors on the latest activity', async () => {
    const provider = new IssueStalledSubjectProvider(harness.provider);
    const rows = await provider.listDue(query(step('stalled')));
    expect(rows.map((row) => row.subjectId)).toEqual(['issue-stalled']);
    expect(rows[0]?.anchorAt).toBe(COMMENT_AT);
    expect(rows[0]?.assigneeActorId).toBe('actor-agent-1');
  });

  test('unit filters include and exclude the owning unit subtree', async () => {
    const provider = new IssueUnassignedSubjectProvider(harness.provider);
    const base = query(step('unassigned'));
    expect(
      (
        await provider.listDue({
          ...base,
          unitFilter: { kind: 'include', departmentIds: ['unit-1'] },
        })
      ).map((row) => row.subjectId),
    ).toEqual(['issue-started']);
    expect(
      await provider.listDue({
        ...base,
        unitFilter: { kind: 'include', departmentIds: ['other-unit'] },
      }),
    ).toEqual([]);
    expect(
      await provider.listDue({
        ...base,
        unitFilter: { kind: 'exclude', departmentIds: ['unit-1'] },
      }),
    ).toEqual([]);
  });

  test('issue.overdue anchors on the end of the due calendar day', async () => {
    const provider = new IssueOverdueSubjectProvider(
      harness.provider,
      new FixedTimeZoneSettings('UTC'),
    );
    const rows = await provider.listDue(query(step('overdue')));
    expect(rows.map((row) => row.subjectId)).toEqual(['issue-overdue']);
    expect(rows[0]?.anchorAt ?? null).toBe(issueDueDateAnchor('2026-12-01', 'UTC'));
  });

  test('approval.pending resolves the requesting agent unit', async () => {
    const provider = new ApprovalPendingSubjectProvider(harness.provider);
    const rows = await provider.listDue(query(step('approval')));
    expect(rows.map((row) => row.subjectId)).toEqual(['approval-1']);
    expect(rows[0]?.anchorAt).toBe(OLD);
    expect(rows[0]?.responsibleAgentId).toBe('agent-1');
    expect(rows[0]?.owningDepartmentId).toBeNull();
  });

  test('approval.pending ignores archived approvals', async () => {
    const session = await harness.provider.openOrg(orgId);
    await sql`
      INSERT INTO approvals
        (id, org_id, run_id, agent_id, interrupt_id, kind, question, options, status, created_at, archived_at)
      VALUES
        ('approval-archived', ${orgId}, 'run-2', 'agent-1', 'ask-2', 'tool', 'Proceed?', '[]', 'pending', ${OLD}, ${NOW})
    `.execute(session.kysely);
    const provider = new ApprovalPendingSubjectProvider(harness.provider);
    const rows = await provider.listDue(query(step('approval-archived')));
    expect(rows.map((row) => row.subjectId)).toEqual(['approval-1']);
    await expect(provider.findSubject(orgId, 'approval-archived')).resolves.toBeNull();
    await expect(provider.findSubject(orgId, 'approval-1')).resolves.toMatchObject({
      subjectId: 'approval-1',
    });
  });
});
