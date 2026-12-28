import { Injectable } from '@harnesys/brix';
import type { EscalationEventKind } from '@harnesys/contracts';
import { type Kysely, sql, type Transaction } from 'kysely';
import {
  EscalationSubjectProviderPort,
  type EscalationSubjectQuery,
} from '../../domain/escalation/escalation.port.ts';
import type { EscalationSubjectCandidate } from '../../domain/escalation/escalation.ts';
import { issueDueDateAnchor } from '../../domain/escalation/escalation-due.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  ISSUE_NOT_FINISHED_SQL,
  ISSUE_OPEN_SQL,
  ISSUE_OWNING_DEPARTMENT_SQL,
  notEscalatedClause,
  type OverdueSubjectRow,
  staleBeforeOf,
  unitFilterClause,
} from './escalation-subject.sql.ts';

const DUE_PREFILTER_WINDOW_MS = 24 * 60 * 60 * 1000;

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface OverdueCursor {
  dueDate: string;
  subjectId: string;
}

@Injectable()
export class IssueOverdueSubjectProvider extends EscalationSubjectProviderPort {
  readonly event: EscalationEventKind = 'issue.overdue';

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly orgSettings: OrgSettingsPort,
  ) {
    super();
  }

  async listDue(query: EscalationSubjectQuery): Promise<EscalationSubjectCandidate[]> {
    const window = prefilterWindowOf(query);
    if (window === null || query.limit <= 0) {
      return [];
    }
    const session = await this.provider.openOrg(query.orgId);
    const timeZone = (await this.orgSettings.load(query.orgId)).timezone;
    const staleBefore = staleBeforeOf(query);
    const executor = kyselyExecutorFor(query.orgId, session);
    const batchSize = Math.max(query.limit, 1);
    const candidates: EscalationSubjectCandidate[] = [];
    let cursor: OverdueCursor | null = null;
    while (candidates.length < query.limit) {
      const batch = await fetchOverdueBatch({
        executor,
        query,
        effectiveLower: window.effectiveLower,
        cutoffLimit: window.cutoffLimit,
        staleBefore,
        cursor,
        batchSize,
      });
      if (batch.length === 0) {
        break;
      }
      const due = await filterDueBatch({
        executor,
        query,
        timeZone,
        staleBefore,
        batch,
        remaining: query.limit - candidates.length,
      });
      candidates.push(...due);
      if (batch.length < batchSize) {
        break;
      }
      const last = batch[batch.length - 1];
      if (last === undefined) {
        break;
      }
      cursor = { dueDate: last.due_date, subjectId: last.subject_id };
    }
    return candidates;
  }

  async findSubject(orgId: string, subjectId: string): Promise<EscalationSubjectCandidate | null> {
    const session = await this.provider.openOrg(orgId);
    const timeZone = (await this.orgSettings.load(orgId)).timezone;
    const row = await sql<OverdueSubjectRow>`
      SELECT i.id AS subject_id,
             i.due_date AS due_date,
             ${ISSUE_OWNING_DEPARTMENT_SQL} AS owning_department_id,
             i.assignee_actor_id AS assignee_actor_id
      FROM issues i
      WHERE i.org_id = ${orgId}
        AND i.id = ${subjectId}
        AND i.due_date IS NOT NULL
        AND ${ISSUE_OPEN_SQL}
        AND ${ISSUE_NOT_FINISHED_SQL}
    `.execute(kyselyExecutorFor(orgId, session));
    const candidate = row.rows[0];
    if (candidate === undefined) {
      return null;
    }
    const anchorAt = issueDueDateAnchor(candidate.due_date, timeZone);
    if (anchorAt === null) {
      return null;
    }
    return toCandidate(candidate, anchorAt);
  }
}

function prefilterWindowOf(
  query: EscalationSubjectQuery,
): { effectiveLower: string; cutoffLimit: string } | null {
  const effectiveMs = Date.parse(query.effectiveFrom);
  const cutoffMs = Date.parse(query.cutoffAt);
  if (!Number.isFinite(effectiveMs) || !Number.isFinite(cutoffMs)) {
    return null;
  }
  return {
    effectiveLower: new Date(effectiveMs - DUE_PREFILTER_WINDOW_MS).toISOString().slice(0, 10),
    cutoffLimit: new Date(cutoffMs + DUE_PREFILTER_WINDOW_MS).toISOString(),
  };
}

async function fetchOverdueBatch(input: {
  executor: OrgExecutor;
  query: EscalationSubjectQuery;
  effectiveLower: string;
  cutoffLimit: string;
  staleBefore: string;
  cursor: OverdueCursor | null;
  batchSize: number;
}): Promise<OverdueSubjectRow[]> {
  const { query, cursor } = input;
  const cursorClause =
    cursor === null
      ? sql``
      : sql`AND (candidate.due_date > ${cursor.dueDate}
            OR (candidate.due_date = ${cursor.dueDate} AND candidate.subject_id > ${cursor.subjectId}))`;
  const rows = await sql<OverdueSubjectRow>`
    SELECT candidate.subject_id, candidate.due_date, candidate.owning_department_id,
           candidate.assignee_actor_id
    FROM (
      SELECT i.id AS subject_id,
             i.due_date AS due_date,
             ${ISSUE_OWNING_DEPARTMENT_SQL} AS owning_department_id,
             i.assignee_actor_id AS assignee_actor_id
      FROM issues i
      WHERE i.org_id = ${query.orgId}
        AND i.due_date IS NOT NULL
        AND ${ISSUE_OPEN_SQL}
        AND ${ISSUE_NOT_FINISHED_SQL}
        AND i.due_date >= ${input.effectiveLower}
        AND i.due_date <= ${input.cutoffLimit}
    ) candidate
    WHERE ${unitFilterClause(query.unitFilter)}
      AND ${notEscalatedClause({
        orgId: query.orgId,
        stepId: query.step.id,
        subjectKind: 'issue',
        subjectIdExpr: sql`candidate.subject_id`,
        anchorAtExpr: sql`candidate.due_date`,
        staleBefore: input.staleBefore,
      })}
      ${cursorClause}
    ORDER BY candidate.due_date ASC, candidate.subject_id ASC
    LIMIT ${input.batchSize}
  `.execute(input.executor);
  return rows.rows;
}

async function filterDueBatch(input: {
  executor: OrgExecutor;
  query: EscalationSubjectQuery;
  timeZone: string;
  staleBefore: string;
  batch: readonly OverdueSubjectRow[];
  remaining: number;
}): Promise<EscalationSubjectCandidate[]> {
  const eligible: Array<{ row: OverdueSubjectRow; anchorAt: string }> = [];
  for (const row of input.batch) {
    const anchorAt = issueDueDateAnchor(row.due_date, input.timeZone);
    if (
      anchorAt !== null &&
      anchorAt <= input.query.cutoffAt &&
      anchorAt >= input.query.effectiveFrom
    ) {
      eligible.push({ row, anchorAt });
    }
  }
  const nonCanonicalIds = [
    ...new Set(
      eligible
        .filter((item) => item.anchorAt !== item.row.due_date)
        .map((item) => item.row.subject_id),
    ),
  ];
  const blockedKeys =
    nonCanonicalIds.length === 0
      ? new Set<string>()
      : await loadBlockedAnchorKeys({
          executor: input.executor,
          orgId: input.query.orgId,
          stepId: input.query.step.id,
          staleBefore: input.staleBefore,
          subjectIds: nonCanonicalIds,
        });
  const candidates: EscalationSubjectCandidate[] = [];
  for (const { row, anchorAt } of eligible) {
    if (blockedKeys.has(`${row.subject_id}\0${anchorAt}`)) {
      continue;
    }
    candidates.push(toCandidate(row, anchorAt));
    if (candidates.length >= input.remaining) {
      break;
    }
  }
  return candidates;
}

function toCandidate(row: OverdueSubjectRow, anchorAt: string): EscalationSubjectCandidate {
  return {
    subjectKind: 'issue',
    subjectId: row.subject_id,
    anchorAt,
    owningDepartmentId: row.owning_department_id,
    assigneeActorId: row.assignee_actor_id,
    responsibleAgentId: null,
  };
}

async function loadBlockedAnchorKeys(input: {
  executor: OrgExecutor;
  orgId: string;
  stepId: string;
  staleBefore: string;
  subjectIds: readonly string[];
}): Promise<Set<string>> {
  const ids = sql.join(
    input.subjectIds.map((id) => sql`${id}`),
    sql`, `,
  );
  const rows = await sql<{ subject_id: string; anchor_at: string }>`
    SELECT ev.subject_id, ev.anchor_at
    FROM escalation_events ev
    WHERE ev.org_id = ${input.orgId}
      AND ev.step_id = ${input.stepId}
      AND ev.subject_kind = 'issue'
      AND ev.subject_id IN (${ids})
      AND (ev.state <> 'claimed' OR ev.claimed_at > ${input.staleBefore})
  `.execute(input.executor);
  return new Set(rows.rows.map((row) => `${row.subject_id}\0${row.anchor_at}`));
}
