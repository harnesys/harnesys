import type { EscalationSubjectKind } from '@harnesys/contracts';
import { type RawBuilder, sql } from 'kysely';
import type { EscalationSubjectQuery } from '../../domain/escalation/escalation.port.ts';
import type { EscalationUnitFilter } from '../../domain/escalation/escalation.ts';
import { ESCALATION_STALE_CLAIM_MS } from '../../domain/escalation/escalation-policy.ts';

export interface EscalationSubjectRow {
  subject_id: string;
  anchor_at: string;
  owning_department_id: string | null;
  assignee_actor_id: string | null;
  responsible_agent_id: string | null;
}

export interface OverdueSubjectRow {
  subject_id: string;
  due_date: string;
  owning_department_id: string | null;
  assignee_actor_id: string | null;
}

export function staleBeforeOf(query: Pick<EscalationSubjectQuery, 'now' | 'staleBefore'>): string {
  if (query.staleBefore !== undefined) {
    return query.staleBefore;
  }
  return new Date(Date.parse(query.now) - ESCALATION_STALE_CLAIM_MS).toISOString();
}

export function notEscalatedClause(input: {
  orgId: string;
  stepId: string;
  subjectKind: EscalationSubjectKind;
  subjectIdExpr: RawBuilder<unknown>;
  anchorAtExpr: RawBuilder<unknown>;
  staleBefore: string;
}): RawBuilder<unknown> {
  return sql`NOT EXISTS (
    SELECT 1 FROM escalation_events ev
    WHERE ev.org_id = ${input.orgId}
      AND ev.step_id = ${input.stepId}
      AND ev.subject_kind = ${input.subjectKind}
      AND ev.subject_id = ${input.subjectIdExpr}
      AND ev.anchor_at = ${input.anchorAtExpr}
      AND (ev.state <> 'claimed' OR ev.claimed_at > ${input.staleBefore})
  )`;
}

export function unitFilterClause(filter: EscalationUnitFilter): RawBuilder<unknown> {
  if (filter.departmentIds.length === 0) {
    return filter.kind === 'include' ? sql`1 = 0` : sql`1 = 1`;
  }
  const ids = sql.join(
    filter.departmentIds.map((id) => sql`${id}`),
    sql`, `,
  );
  return filter.kind === 'include'
    ? sql`candidate.owning_department_id IN (${ids})`
    : sql`(candidate.owning_department_id IS NULL OR candidate.owning_department_id NOT IN (${ids}))`;
}

export const ISSUE_OWNING_DEPARTMENT_SQL: RawBuilder<unknown> = sql`COALESCE(
  (SELECT board.department_id FROM issue_boards board
    WHERE board.org_id = i.org_id AND board.id = i.board_id),
  (SELECT member.department_id FROM department_members member
    WHERE member.org_id = i.org_id
      AND member.actor_id = i.assignee_actor_id
      AND member.is_primary = 1
    LIMIT 1)
)`;

export const APPROVAL_OWNING_DEPARTMENT_SQL: RawBuilder<unknown> = sql`COALESCE(
  (SELECT member.department_id
    FROM department_members member
    JOIN actors agent_actor
      ON agent_actor.org_id = member.org_id
     AND agent_actor.kind = 'agent'
     AND agent_actor.ref_id = ap.agent_id
    WHERE member.org_id = ap.org_id
      AND member.actor_id = agent_actor.id
      AND member.is_primary = 1
    LIMIT 1),
  (SELECT member.department_id
    FROM agents parent_agent
    JOIN actors parent_actor
      ON parent_actor.org_id = parent_agent.org_id
     AND parent_actor.kind = 'agent'
     AND parent_actor.ref_id = parent_agent.parent_id
    JOIN department_members member
      ON member.org_id = parent_actor.org_id
     AND member.actor_id = parent_actor.id
     AND member.is_primary = 1
    JOIN actors child_actor
      ON child_actor.org_id = parent_agent.org_id
     AND child_actor.kind = 'agent'
     AND child_actor.ref_id = parent_agent.id
    WHERE parent_agent.org_id = ap.org_id
      AND child_actor.ref_id = ap.agent_id
    LIMIT 1)
)`;

export const ISSUE_STARTED_SQL: RawBuilder<unknown> = sql`EXISTS (
  SELECT 1 FROM board_statuses status
  WHERE status.org_id = i.org_id
    AND status.board_id = i.board_id
    AND status.key = i.status_key
    AND status.category = 'started'
)`;

export const ISSUE_NOT_FINISHED_SQL: RawBuilder<unknown> = sql`EXISTS (
  SELECT 1 FROM board_statuses status
  WHERE status.org_id = i.org_id
    AND status.board_id = i.board_id
    AND status.key = i.status_key
    AND status.category IN ('backlog', 'started')
)`;

export const ISSUE_OPEN_SQL: RawBuilder<unknown> = sql`i.archived_at IS NULL AND i.closed_at IS NULL`;

export const STALLED_ANCHOR_SQL: RawBuilder<unknown> = sql`(
  SELECT MAX(activity.value) FROM (
    SELECT i.updated_at AS value
    UNION ALL
    SELECT (SELECT MAX(comment.created_at) FROM issue_comments comment
      WHERE comment.org_id = i.org_id AND comment.issue_id = i.id)
    UNION ALL
    SELECT (SELECT MAX(execution.updated_at) FROM issue_executions execution
      WHERE execution.org_id = i.org_id AND execution.issue_id = i.id)
    UNION ALL
    SELECT (SELECT MAX(assignment.created_at) FROM issue_assignments assignment
      WHERE assignment.org_id = i.org_id AND assignment.issue_id = i.id)
  ) activity
)`;

export const NO_OPEN_BLOCKERS_SQL: RawBuilder<unknown> = sql`NOT EXISTS (
  SELECT 1 FROM issue_dependencies dependency
  JOIN issues blocker
    ON blocker.org_id = dependency.org_id
   AND blocker.id = dependency.depends_on_issue_id
  LEFT JOIN board_statuses blocker_status
    ON blocker_status.org_id = blocker.org_id
   AND blocker_status.board_id = blocker.board_id
   AND blocker_status.key = blocker.status_key
  WHERE dependency.org_id = i.org_id
    AND dependency.issue_id = i.id
    AND dependency.type = 'blocks'
    AND blocker.archived_at IS NULL
    AND blocker.closed_at IS NULL
    AND COALESCE(blocker_status.category, '') NOT IN ('finished', 'cancelled')
)`;

export const LATEST_BLOCKER_CLOSED_AT_SQL: RawBuilder<unknown> = sql`(
  SELECT MAX(COALESCE(blocker.closed_at, blocker.archived_at))
  FROM issue_dependencies dependency
  JOIN issues blocker
    ON blocker.org_id = dependency.org_id
   AND blocker.id = dependency.depends_on_issue_id
  WHERE dependency.org_id = i.org_id
    AND dependency.issue_id = i.id
    AND dependency.type = 'blocks'
)`;

export const NO_ACTIVE_EXECUTION_SQL: RawBuilder<unknown> = sql`NOT EXISTS (
  SELECT 1 FROM issue_executions execution
  WHERE execution.org_id = i.org_id
    AND execution.issue_id = i.id
    AND execution.state IN ('reserved', 'active')
)`;
