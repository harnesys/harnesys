import { Injectable } from '@harnesys/brix';
import type { ActorKind, ActorRef, ActorStatus, AssignmentReason } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import { type IssueAssignmentInput } from '../../domain/issue/issue.ts';
import { IssueAssignmentPort } from '../../domain/issue/issue-assignment.port.ts';
import type {
  IssueAssignmentRecord,
  OpenAssignmentCount,
} from '../../domain/issue/issue-assignment.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueAssignmentsTable, OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type AssignmentRow = IssueAssignmentsTable;

@Injectable()
export class IssueAssignmentAdapter extends IssueAssignmentPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async write(input: IssueAssignmentInput): Promise<IssueAssignmentRecord> {
    return await this.transactions.runInTransaction(input.orgId, async () => {
      const session = await this.provider.openOrg(input.orgId);
      const executor = writeExecutorFor(input.orgId, session);
      const assigned = input.toActorId !== null;
      await executor
        .updateTable('issues')
        .set({
          assignee_actor_id: input.toActorId,
          assigned_by_actor_id: assigned ? input.byActorId : null,
          assigned_at: assigned ? input.at : null,
          updated_at: input.at,
        })
        .where('org_id', '=', input.orgId)
        .where('id', '=', input.issueId)
        .execute();
      const row = await executor
        .insertInto('issue_assignments')
        .values({
          id: crypto.randomUUID(),
          org_id: input.orgId,
          issue_id: input.issueId,
          from_actor_id: input.fromActorId,
          to_actor_id: input.toActorId,
          by_actor_id: input.byActorId,
          reason: input.reason,
          rule_id: input.ruleId ?? null,
          escalation_event_id: input.escalationEventId ?? null,
          note: input.note ?? null,
          created_at: input.at,
        })
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw new Error(`issue assignment for ${input.issueId} was not stored`);
      }
      const [record] = await this.mapRows(input.orgId, [row], executor);
      if (record === undefined) {
        throw new Error('issue assignment was not read back');
      }
      return record;
    });
  }

  async listByIssue(orgId: string, issueId: string): Promise<IssueAssignmentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = session.kyselyReader;
    const rows = await executor
      .selectFrom('issue_assignments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .execute();
    return await this.mapRows(orgId, rows, executor);
  }

  async countOpenAssignments(
    orgId: string,
    actorIds: readonly string[],
  ): Promise<OpenAssignmentCount[]> {
    if (actorIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const rows = await session.kyselyReader
      .selectFrom('issues')
      .select('assignee_actor_id')
      .where('org_id', '=', orgId)
      .where('assignee_actor_id', 'in', [...actorIds])
      .where('archived_at', 'is', null)
      .where('closed_at', 'is', null)
      .execute();
    const counts = new Map<string, number>();
    for (const row of rows) {
      if (row.assignee_actor_id !== null) {
        counts.set(row.assignee_actor_id, (counts.get(row.assignee_actor_id) ?? 0) + 1);
      }
    }
    return [...counts.entries()].map(([actorId, count]) => ({ actorId, count }));
  }

  private async mapRows(
    orgId: string,
    rows: readonly AssignmentRow[],
    executor: OrgExecutor,
  ): Promise<IssueAssignmentRecord[]> {
    const actorIds = new Set<string>();
    for (const row of rows) {
      for (const id of [row.from_actor_id, row.to_actor_id, row.by_actor_id]) {
        if (id !== null) {
          actorIds.add(id);
        }
      }
    }
    const actors = new Map<string, ActorRef>();
    if (actorIds.size > 0) {
      const actorRows = await executor
        .selectFrom('actors')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', 'in', [...actorIds])
        .execute();
      for (const actor of actorRows) {
        actors.set(actor.id, {
          id: actor.id,
          kind: actor.kind as ActorKind,
          displayName: actor.display_name,
          handle: actor.handle,
          avatar: actor.avatar,
          color: actor.color,
          status: actor.status as ActorStatus,
        });
      }
    }
    return rows.map((row) => ({
      id: row.id,
      orgId: row.org_id,
      issueId: row.issue_id,
      fromActorId: row.from_actor_id,
      from: row.from_actor_id === null ? null : (actors.get(row.from_actor_id) ?? null),
      toActorId: row.to_actor_id,
      to: row.to_actor_id === null ? null : (actors.get(row.to_actor_id) ?? null),
      byActorId: row.by_actor_id,
      by: row.by_actor_id === null ? null : (actors.get(row.by_actor_id) ?? null),
      reason: row.reason as AssignmentReason,
      ruleId: row.rule_id,
      escalationEventId: row.escalation_event_id,
      note: row.note,
      createdAt: row.created_at,
    }));
  }
}
