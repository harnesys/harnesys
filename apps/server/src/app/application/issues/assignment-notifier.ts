import { Injectable, Logger } from '@harnesys/brix';
import type { ActorRef } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueAssignmentRecord } from '../../domain/issue/issue-assignment.ts';
import { NotificationService } from '../notifications/notification.service.ts';

@Injectable()
export class AssignmentNotifier {
  private readonly log: Logger;

  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly notifications: NotificationService,
    logger: Logger,
  ) {
    this.log = logger.child('assignment');
  }

  async humanAssigned(
    orgId: string,
    issue: IssueRecord,
    assignment: IssueAssignmentRecord,
    target: ActorRef,
  ): Promise<void> {
    try {
      await this.notifications.notify({
        orgId,
        kind: 'assignment',
        sourceKind: 'issue',
        sourceId: issue.id,
        dedupeKey: `assignment:${issue.id}:${assignment.id}`,
        title: 'Issue assigned to you',
        text: `You were assigned “${issue.title}”. Open the issue to see the board, description and comments.`,
        fields: [
          { label: 'Issue', value: issue.title },
          { label: 'Status', value: issue.statusKey },
        ],
        recipientActorIds: [target.id],
      });
    } catch (error) {
      this.log.warn(
        { orgId, issueId: issue.id, actorId: target.id, error: String(error) },
        'assignment notification failed',
      );
    }
  }

  async departed(
    orgId: string,
    actorId: string,
    issues: readonly IssueRecord[],
    issueIds: readonly string[],
  ): Promise<void> {
    const actor = await this.actors.findById(orgId, actorId);
    if (actor === null) {
      return;
    }
    const primary = (await this.memberships.listByActor(orgId, actorId)).find(
      (row) => row.isPrimary,
    );
    const cardsByLead = new Map<string, string[]>();
    for (const issue of issues) {
      if (!issueIds.includes(issue.id)) {
        continue;
      }
      const board = await this.boards.findById(orgId, issue.boardId);
      const departmentId = board?.departmentId ?? primary?.departmentId ?? null;
      if (departmentId === null) {
        continue;
      }
      const lead = await this.notifyLead(orgId, departmentId);
      if (lead === null) {
        continue;
      }
      const titles = cardsByLead.get(lead) ?? [];
      titles.push(issue.title);
      cardsByLead.set(lead, titles);
    }
    for (const [lead, titles] of cardsByLead) {
      const count = titles.length;
      try {
        await this.notifications.notify({
          orgId,
          kind: 'structure',
          sourceKind: 'actor',
          sourceId: actorId,
          dedupeKey: `structure:departure:${actorId}:${lead}`,
          title: `${actor.displayName} left; ${count} issue${count === 1 ? '' : 's'} unassigned`,
          text: `Assign the cards to another teammate from the board: ${titles
            .slice(0, 20)
            .map((title) => `“${title}”`)
            .join(', ')}`,
          fields: [
            { label: 'Actor', value: actor.displayName },
            { label: 'Issues', value: String(count) },
          ],
          recipientActorIds: [lead],
        });
      } catch (error) {
        this.log.warn(
          { orgId, actorId, leadActorId: lead, error: String(error) },
          'departure notification failed',
        );
      }
    }
  }

  private async notifyLead(orgId: string, departmentId: string): Promise<string | null> {
    const members = await this.memberships.listByDepartment(orgId, departmentId);
    const ordered = [
      ...members.filter((member) => member.role === 'lead'),
      ...members
        .filter((member) => member.role === 'deputy')
        .sort(
          (left, right) =>
            left.joinedAt.localeCompare(right.joinedAt) ||
            left.actorId.localeCompare(right.actorId),
        ),
    ];
    for (const member of ordered) {
      const actor = await this.actors.findById(orgId, member.actorId);
      if (actor?.kind === 'user' && actor.status === 'active') {
        return actor.id;
      }
    }
    return null;
  }
}
