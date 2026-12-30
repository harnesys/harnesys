import type {
  ApprovalListFilter,
  ApprovalRecord,
  ApprovalStatus,
} from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import type {
  NotificationAppendResult,
  NotificationKind,
  NotificationListFilter,
  NotificationRecord,
  NotificationUnreadSummary,
} from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { ApprovalAuthorityService } from '../approvals/approval-authority.service.ts';
import { EligibleApprovalsReader } from '../approvals/eligible-approvals.reader.ts';
import { ListSkillProposalsUseCase } from '../skills/list-skill-proposals.use-case.ts';
import { InboxService } from './inbox.service.ts';
import { InboxPromotions, InboxSkillProposals } from './inbox-promotions.fixture.ts';
import {
  type NotificationTargetHarness,
  notificationTargetHarness,
} from './notification-target.fixture.ts';

export const ORG = 'org-1';
export const NOW = '2026-12-03T00:00:00.000Z';

export class InboxStore extends NotificationStorePort {
  readonly rows: NotificationRecord[] = [];

  seed(record: Partial<NotificationRecord> & Pick<NotificationRecord, 'id' | 'title'>): void {
    this.rows.push({
      orgId: ORG,
      channel: 'inbox',
      text: '',
      fields: [],
      readAt: null,
      createdAt: record.createdAt ?? NOW,
      instanceId: null,
      recipientActorId: null,
      kind: 'system',
      sourceKind: null,
      sourceId: null,
      deliveredAt: null,
      ...record,
      archivedAt: record.archivedAt ?? null,
    });
  }

  async append(): Promise<NotificationAppendResult> {
    throw new Error('not used');
  }

  async list(): Promise<NotificationRecord[]> {
    return this.rows;
  }

  async listForActor(
    _orgId: string,
    actorId: string,
    filter?: NotificationListFilter,
  ): Promise<NotificationRecord[]> {
    const rows = this.rows
      .filter((row) => row.recipientActorId === actorId || row.recipientActorId === null)
      .filter((row) => (filter?.unread === true ? row.readAt === null : true))
      .filter((row) =>
        filter?.archived === true ? row.archivedAt !== null : row.archivedAt === null,
      )
      .filter((row) => (filter?.kind === undefined ? true : row.kind === filter.kind))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    return filter?.limit === undefined ? rows : rows.slice(0, filter.limit);
  }

  async markRead(): Promise<NotificationRecord | null> {
    return null;
  }

  async markReadForActor(
    _orgId: string,
    id: string,
    actorId: string,
  ): Promise<NotificationRecord | null> {
    const row = this.rows.find((entry) => entry.id === id && entry.recipientActorId === actorId);
    if (row === undefined) {
      return null;
    }
    row.readAt ??= '2026-12-03T01:00:00.000Z';
    return row;
  }

  async markDeliveredForActor(): Promise<number> {
    return 0;
  }

  async markAllReadForActor(_orgId: string, actorId: string): Promise<number> {
    let updated = 0;
    for (const row of this.rows) {
      if (row.recipientActorId === actorId && row.readAt === null && row.archivedAt === null) {
        row.readAt = '2026-12-03T01:00:00.000Z';
        updated += 1;
      }
    }
    return updated;
  }

  async deleteForActor(_orgId: string, id: string, actorId: string): Promise<boolean> {
    const index = this.rows.findIndex(
      (row) => row.id === id && (row.recipientActorId === actorId || row.recipientActorId === null),
    );
    if (index === -1) {
      return false;
    }
    this.rows.splice(index, 1);
    return true;
  }

  async archiveForActor(
    _orgId: string,
    id: string,
    actorId: string,
    archived: boolean,
  ): Promise<NotificationRecord | null> {
    const row = this.rows.find(
      (entry) =>
        entry.id === id && (entry.recipientActorId === actorId || entry.recipientActorId === null),
    );
    if (row === undefined) {
      return null;
    }
    if (archived) {
      row.archivedAt ??= '2026-12-03T02:00:00.000Z';
    } else {
      row.archivedAt = null;
    }
    return row;
  }

  async unreadCount(): Promise<number> {
    return this.rows.filter(
      (row) => row.recipientActorId === null && row.readAt === null && row.archivedAt === null,
    ).length;
  }

  async unreadCountForActor(
    _orgId: string,
    actorId: string,
    kind?: NotificationKind,
  ): Promise<number> {
    return this.rows.filter(
      (row) =>
        row.recipientActorId === actorId &&
        row.readAt === null &&
        row.archivedAt === null &&
        (kind === undefined || row.kind === kind),
    ).length;
  }

  async unreadSummaryForActor(): Promise<NotificationUnreadSummary> {
    return { unread: 0, assignments: 0, mentions: 0 };
  }
}

export class InboxApprovals extends ApprovalStorePort {
  rows: ApprovalRecord[] = [];

  seed(row: Partial<ApprovalRecord> & Pick<ApprovalRecord, 'id' | 'question'>): ApprovalRecord {
    const record: ApprovalRecord = {
      runId: crypto.randomUUID(),
      agentId: 'agent-1',
      threadId: null,
      interruptId: `int-${this.rows.length}`,
      kind: 'tool',
      options: ['approve', 'deny'],
      context: { source: 'permission' },
      status: 'pending',
      targetActorId: null,
      decidedBy: null,
      decidedByActorId: null,
      decidedAt: null,
      decisionSeq: 0,
      resumeState: 'pending',
      createdAt: NOW,
      ...row,
      archivedAt: row.archivedAt ?? null,
    };
    this.rows.push(record);
    return record;
  }

  async request(): Promise<{ id: string; created: boolean }> {
    throw new Error('not used');
  }

  async decide(): Promise<{ winner: boolean; status: ApprovalStatus }> {
    throw new Error('not used');
  }

  async list(_orgId: string, filter: ApprovalListFilter = {}): Promise<ApprovalRecord[]> {
    const before = filter.before;
    return this.rows
      .filter((row) => (filter.status === undefined ? true : row.status === filter.status))
      .filter((row) =>
        filter.statuses === undefined ? true : filter.statuses.includes(row.status),
      )
      .filter((row) => {
        if (filter.archived === true) {
          return row.archivedAt !== null;
        }
        if (filter.archived === false || filter.includeArchived !== true) {
          return row.archivedAt === null;
        }
        return true;
      })
      .filter((row) =>
        before === undefined
          ? true
          : row.createdAt < before.createdAt ||
            (row.createdAt === before.createdAt && row.id < before.id),
      )
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
      )
      .slice(0, filter.limit ?? 50);
  }

  async get(_orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    return this.rows.find((row) => row.id === approvalId) ?? null;
  }

  async getByRunInterrupt(): Promise<ApprovalRecord | null> {
    return null;
  }

  async markRunCancelled(): Promise<ApprovalRecord[]> {
    return [];
  }

  async listResumable(): Promise<ApprovalRecord[]> {
    return [];
  }

  async markResumeApplied(): Promise<ApprovalRecord | null> {
    return null;
  }

  async markResumeCancelled(): Promise<ApprovalRecord | null> {
    return null;
  }

  async setArchived(
    _orgId: string,
    approvalId: string,
    archived: boolean,
  ): Promise<ApprovalRecord | null> {
    const row = this.rows.find((entry) => entry.id === approvalId);
    if (row === undefined) {
      return null;
    }
    if (archived) {
      row.archivedAt ??= '2026-12-03T02:00:00.000Z';
    } else {
      row.archivedAt = null;
    }
    return row;
  }
}

async function addUser(
  harness: NotificationTargetHarness,
  id: string,
  capabilities: string[],
): Promise<string> {
  harness.users.items.set(id, {
    id,
    login: id,
    name: id,
    avatar: null,
    color: null,
    passwordHash: 'hash',
    createdAt: NOW,
    updatedAt: NOW,
    isHostAdmin: false,
  });
  harness.memberships.items.push({
    userId: id,
    orgId: ORG,
    capabilities,
    updatedAt: NOW,
  });
  const actor = await harness.directory.ensureUserActor(ORG, id);
  if (actor === null) {
    throw new Error(`actor missing for ${id}`);
  }
  return actor.id;
}

export interface InboxHarness {
  harness: NotificationTargetHarness;
  store: InboxStore;
  approvals: InboxApprovals;
  promotions: InboxPromotions;
  skillProposals: InboxSkillProposals;
  service: InboxService;
  alice: string;
  bob: string;
  carol: string;
}

export async function setup(): Promise<InboxHarness> {
  const harness = notificationTargetHarness();
  const alice = await addUser(harness, 'alice', ['desk.read', 'desk.write']);
  const bob = await addUser(harness, 'bob', ['desk.read', 'desk.write']);
  const carol = await addUser(harness, 'carol', ['desk.read', 'org.update']);
  const authority = new ApprovalAuthorityService(
    harness.actors,
    harness.agents,
    harness.departments,
    harness.departmentMembers,
    harness.memberships,
  );
  const store = new InboxStore();
  const approvals = new InboxApprovals();
  const promotions = new InboxPromotions();
  const skillProposals = new InboxSkillProposals();
  const service = new InboxService(
    store,
    new EligibleApprovalsReader(approvals),
    authority,
    harness.directory,
    harness.agents,
    promotions,
    new ListSkillProposalsUseCase(skillProposals),
  );
  return { harness, store, approvals, promotions, skillProposals, service, alice, bob, carol };
}

export function principal(userId: string, capabilities: string[]): UserPrincipal {
  return { kind: 'user', userId, orgId: ORG, capabilities, isHostAdmin: false };
}
