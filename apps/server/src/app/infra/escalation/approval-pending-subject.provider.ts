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
  APPROVAL_OWNING_DEPARTMENT_SQL,
  type EscalationSubjectRow,
  notEscalatedClause,
  staleBeforeOf,
  unitFilterClause,
} from './escalation-subject.sql.ts';

@Injectable()
export class ApprovalPendingSubjectProvider extends EscalationSubjectProviderPort {
  readonly event: EscalationEventKind = 'approval.pending';

  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listDue(query: EscalationSubjectQuery): Promise<EscalationSubjectCandidate[]> {
    const session = await this.provider.openOrg(query.orgId);
    const rows = await sql<EscalationSubjectRow>`
      SELECT candidate.subject_id, candidate.anchor_at, candidate.owning_department_id,
             candidate.assignee_actor_id, candidate.responsible_agent_id
      FROM (
        SELECT ap.id AS subject_id,
               ap.created_at AS anchor_at,
               ${APPROVAL_OWNING_DEPARTMENT_SQL} AS owning_department_id,
               NULL AS assignee_actor_id,
               ap.agent_id AS responsible_agent_id
        FROM approvals ap
        WHERE ap.org_id = ${query.orgId}
          AND ap.status = 'pending'
          AND ap.archived_at IS NULL
          AND ap.created_at <= ${query.cutoffAt}
          AND ap.created_at >= ${query.effectiveFrom}
      ) candidate
      WHERE ${unitFilterClause(query.unitFilter)}
        AND ${notEscalatedClause({
          orgId: query.orgId,
          stepId: query.step.id,
          subjectKind: 'approval',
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
      SELECT ap.id AS subject_id,
             ap.created_at AS anchor_at,
             ${APPROVAL_OWNING_DEPARTMENT_SQL} AS owning_department_id,
             NULL AS assignee_actor_id,
             ap.agent_id AS responsible_agent_id
      FROM approvals ap
      WHERE ap.org_id = ${orgId}
        AND ap.id = ${subjectId}
        AND ap.status = 'pending'
        AND ap.archived_at IS NULL
    `.execute(kyselyExecutorFor(orgId, session));
    const candidate = row.rows[0];
    return candidate === undefined ? null : toCandidate(candidate);
  }
}

function toCandidate(row: EscalationSubjectRow): EscalationSubjectCandidate {
  return {
    subjectKind: 'approval',
    subjectId: row.subject_id,
    anchorAt: row.anchor_at,
    owningDepartmentId: row.owning_department_id,
    assigneeActorId: row.assignee_actor_id,
    responsibleAgentId: row.responsible_agent_id,
  };
}
