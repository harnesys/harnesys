import { Injectable } from '@harnesys/brix';
import type { EscalationEventKind } from '@harnesys/contracts';
import { sql } from 'kysely';
import {
  EscalationSubjectProviderPort,
  type EscalationSubjectQuery,
} from '../../domain/escalation/escalation.port.ts';
import type { EscalationSubjectCandidate } from '../../domain/escalation/escalation.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  type EscalationSubjectRow,
  ISSUE_OPEN_SQL,
  ISSUE_OWNING_DEPARTMENT_SQL,
  ISSUE_STARTED_SQL,
  NO_ACTIVE_EXECUTION_SQL,
  notEscalatedClause,
  STALLED_ANCHOR_SQL,
  staleBeforeOf,
  unitFilterClause,
} from './escalation-subject.sql.ts';

@Injectable()
export class IssueStalledSubjectProvider extends EscalationSubjectProviderPort {
  readonly event: EscalationEventKind = 'issue.stalled';

  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listDue(query: EscalationSubjectQuery): Promise<EscalationSubjectCandidate[]> {
    const session = await this.provider.openOrg(query.orgId);
    const rows = await sql<EscalationSubjectRow>`
      SELECT candidate.subject_id, candidate.anchor_at, candidate.owning_department_id,
             candidate.assignee_actor_id, NULL AS responsible_agent_id
      FROM (
        SELECT i.id AS subject_id,
               ${STALLED_ANCHOR_SQL} AS anchor_at,
               ${ISSUE_OWNING_DEPARTMENT_SQL} AS owning_department_id,
               i.assignee_actor_id AS assignee_actor_id
        FROM issues i
        WHERE i.org_id = ${query.orgId}
          AND i.assignee_actor_id IS NOT NULL
          AND ${ISSUE_OPEN_SQL}
          AND ${ISSUE_STARTED_SQL}
          AND ${NO_ACTIVE_EXECUTION_SQL}
          AND i.updated_at < ${query.cutoffAt}
      ) candidate
      WHERE candidate.anchor_at <= ${query.cutoffAt}
        AND candidate.anchor_at >= ${query.effectiveFrom}
        AND ${unitFilterClause(query.unitFilter)}
        AND ${notEscalatedClause({
          orgId: query.orgId,
          stepId: query.step.id,
          subjectKind: 'issue',
          subjectIdExpr: sql`candidate.subject_id`,
          anchorAtExpr: sql`candidate.anchor_at`,
          staleBefore: staleBeforeOf(query),
        })}
      ORDER BY candidate.anchor_at ASC, candidate.subject_id ASC
      LIMIT ${query.limit}
    `.execute(kyselyExecutorFor(query.orgId, session));
    return rows.rows.map(toCandidate);
  }

  async findSubject(orgId: string, subjectId: string): Promise<EscalationSubjectCandidate | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await sql<EscalationSubjectRow>`
      SELECT i.id AS subject_id,
             ${STALLED_ANCHOR_SQL} AS anchor_at,
             ${ISSUE_OWNING_DEPARTMENT_SQL} AS owning_department_id,
             i.assignee_actor_id AS assignee_actor_id,
             NULL AS responsible_agent_id
      FROM issues i
      WHERE i.org_id = ${orgId}
        AND i.id = ${subjectId}
        AND i.assignee_actor_id IS NOT NULL
        AND ${ISSUE_OPEN_SQL}
        AND ${ISSUE_STARTED_SQL}
        AND ${NO_ACTIVE_EXECUTION_SQL}
    `.execute(kyselyExecutorFor(orgId, session));
    const candidate = row.rows[0];
    return candidate === undefined ? null : toCandidate(candidate);
  }
}

function toCandidate(row: EscalationSubjectRow): EscalationSubjectCandidate {
  return {
    subjectKind: 'issue',
    subjectId: row.subject_id,
    anchorAt: row.anchor_at,
    owningDepartmentId: row.owning_department_id,
    assigneeActorId: row.assignee_actor_id,
    responsibleAgentId: row.responsible_agent_id,
  };
}
