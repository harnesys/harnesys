import { Injectable } from '@harnesys/brix';
import type { EscalationEventKind } from '@harnesys/contracts';
import { sql } from 'kysely';
import {
  EscalationSubjectProviderPort,
  type EscalationSubjectQuery,
} from '../../domain/escalation/escalation.port.ts';
import type { EscalationSubjectCandidate } from '../../domain/escalation/escalation.ts';
import { issueDueDateAnchor } from '../../domain/escalation/escalation-due.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  ISSUE_NOT_FINISHED_SQL,
  ISSUE_OPEN_SQL,
  ISSUE_OWNING_DEPARTMENT_SQL,
  type OverdueSubjectRow,
  unitFilterClause,
} from './escalation-subject.sql.ts';

const DUE_PREFILTER_WINDOW_MS = 24 * 60 * 60 * 1000;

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
    const session = await this.provider.openOrg(query.orgId);
    const timeZone = (await this.orgSettings.load(query.orgId)).timezone;
    const cutoffLimit = new Date(
      Date.parse(query.cutoffAt) + DUE_PREFILTER_WINDOW_MS,
    ).toISOString();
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
          AND i.due_date <= ${cutoffLimit}
      ) candidate
      WHERE ${unitFilterClause(query.unitFilter)}
      ORDER BY candidate.due_date ASC, candidate.subject_id ASC
      LIMIT ${query.limit}
    `.execute(kyselyExecutorFor(query.orgId, session));
    const candidates: EscalationSubjectCandidate[] = [];
    for (const row of rows.rows) {
      const anchorAt = issueDueDateAnchor(row.due_date, timeZone);
      if (anchorAt === null || anchorAt > query.cutoffAt || anchorAt < query.effectiveFrom) {
        continue;
      }
      candidates.push({
        subjectKind: 'issue',
        subjectId: row.subject_id,
        anchorAt,
        owningDepartmentId: row.owning_department_id,
        assigneeActorId: row.assignee_actor_id,
        responsibleAgentId: null,
      });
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
    return {
      subjectKind: 'issue',
      subjectId: candidate.subject_id,
      anchorAt,
      owningDepartmentId: candidate.owning_department_id,
      assigneeActorId: candidate.assignee_actor_id,
      responsibleAgentId: null,
    };
  }
}
