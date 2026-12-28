import { Injectable } from '@harnesys/brix';
import type { EscalationEventKind } from '@harnesys/contracts';
import { type RawBuilder, sql } from 'kysely';
import {
  EscalationPolicyRepositoryPort,
  EscalationSubjectProviderPort,
  type EscalationSubjectQuery,
} from '../../domain/escalation/escalation.port.ts';
import type { EscalationSubjectCandidate } from '../../domain/escalation/escalation.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  ISSUE_OPEN_SQL,
  ISSUE_OWNING_DEPARTMENT_SQL,
  LATEST_BLOCKER_CLOSED_AT_SQL,
  NO_OPEN_BLOCKERS_SQL,
  notEscalatedClause,
  staleBeforeOf,
  unitFilterClause,
} from './escalation-subject.sql.ts';

interface StatusAgedSubjectRow {
  subject_id: string;
  board_id: string;
  status_key: string;
  anchor_at: string;
  owning_department_id: string | null;
  assignee_actor_id: string | null;
}

@Injectable()
export class IssueStatusAgedSubjectProvider extends EscalationSubjectProviderPort {
  readonly event: EscalationEventKind = 'issue.status_aged';

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly policies: EscalationPolicyRepositoryPort,
  ) {
    super();
  }

  async listDue(query: EscalationSubjectQuery): Promise<EscalationSubjectCandidate[]> {
    const statusKeys = requireStatusKeys(query);
    const session = await this.provider.openOrg(query.orgId);
    const rows = await sql<StatusAgedSubjectRow>`
      SELECT candidate.subject_id, candidate.board_id, candidate.status_key,
             candidate.anchor_at, candidate.owning_department_id,
             candidate.assignee_actor_id
      FROM (
        SELECT base.subject_id AS subject_id,
               base.board_id AS board_id,
               base.status_key AS status_key,
               CASE
                 WHEN base.blocker_closed_at IS NOT NULL
                   AND base.blocker_closed_at > base.entered_at
                   THEN base.blocker_closed_at
                 ELSE base.entered_at
               END AS anchor_at,
               base.owning_department_id AS owning_department_id,
               base.assignee_actor_id AS assignee_actor_id
        FROM (
          SELECT i.id AS subject_id,
                 i.board_id AS board_id,
                 i.status_key AS status_key,
                 i.status_entered_at AS entered_at,
                 ${LATEST_BLOCKER_CLOSED_AT_SQL} AS blocker_closed_at,
                 ${ISSUE_OWNING_DEPARTMENT_SQL} AS owning_department_id,
                 i.assignee_actor_id AS assignee_actor_id
          FROM issues i
          WHERE i.org_id = ${query.orgId}
            AND i.status_entered_at IS NOT NULL
            AND i.status_key IN (${statusKeys})
            AND ${ISSUE_OPEN_SQL}
            AND ${NO_OPEN_BLOCKERS_SQL}
            ${boardClause(query.boardId)}
        ) base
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
    const watched = await this.watchedStatusKeys(orgId);
    if (watched.length === 0) {
      return null;
    }
    const statusKeys = sql.join(
      watched.map((statusKey) => sql`${statusKey}`),
      sql`, `,
    );
    const session = await this.provider.openOrg(orgId);
    const row = await sql<StatusAgedSubjectRow>`
      SELECT base.subject_id AS subject_id,
             base.board_id AS board_id,
             base.status_key AS status_key,
             CASE
               WHEN base.blocker_closed_at IS NOT NULL
                 AND base.blocker_closed_at > base.entered_at
                 THEN base.blocker_closed_at
               ELSE base.entered_at
             END AS anchor_at,
             base.owning_department_id AS owning_department_id,
             base.assignee_actor_id AS assignee_actor_id
      FROM (
        SELECT i.id AS subject_id,
               i.board_id AS board_id,
               i.status_key AS status_key,
               i.status_entered_at AS entered_at,
               ${LATEST_BLOCKER_CLOSED_AT_SQL} AS blocker_closed_at,
               ${ISSUE_OWNING_DEPARTMENT_SQL} AS owning_department_id,
               i.assignee_actor_id AS assignee_actor_id
        FROM issues i
        WHERE i.org_id = ${orgId}
          AND i.id = ${subjectId}
          AND i.status_entered_at IS NOT NULL
          AND ${ISSUE_OPEN_SQL}
          AND ${NO_OPEN_BLOCKERS_SQL}
          AND i.status_key IN (${statusKeys})
      ) base
    `.execute(kyselyExecutorFor(orgId, session));
    const candidate = row.rows[0];
    return candidate === undefined ? null : toCandidate(candidate);
  }

  private async watchedStatusKeys(orgId: string): Promise<string[]> {
    const policies = await this.policies.list(orgId);
    return [
      ...new Set(
        policies
          .filter((policy) => policy.enabled && policy.event === 'issue.status_aged')
          .flatMap((policy) => policy.statusKeys ?? []),
      ),
    ];
  }
}

function requireStatusKeys(query: EscalationSubjectQuery): RawBuilder<unknown> {
  const statusKeys = query.statusKeys ?? [];
  if (statusKeys.length === 0) {
    throw new Error(
      `status_aged subject query for step ${query.step.id} is missing the policy status set; the policy must carry a non-empty statuses list`,
    );
  }
  return sql.join(
    statusKeys.map((statusKey) => sql`${statusKey}`),
    sql`, `,
  );
}

function boardClause(boardId: string | null | undefined): RawBuilder<unknown> {
  return boardId === undefined || boardId === null ? sql`` : sql`AND i.board_id = ${boardId}`;
}

function toCandidate(row: StatusAgedSubjectRow): EscalationSubjectCandidate {
  return {
    subjectKind: 'issue',
    subjectId: row.subject_id,
    anchorAt: row.anchor_at,
    owningDepartmentId: row.owning_department_id,
    assigneeActorId: row.assignee_actor_id,
    responsibleAgentId: null,
    boardId: row.board_id,
    statusKey: row.status_key,
  };
}
