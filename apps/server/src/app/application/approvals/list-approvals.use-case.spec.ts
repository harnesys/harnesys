import { describe, expect, test } from 'bun:test';
import type { ApprovalListFilter, ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import {
  type NotificationTargetHarness,
  notificationTargetHarness,
} from '../notifications/notification-target.fixture.ts';
import { ApprovalAuthorityService } from './approval-authority.service.ts';
import { EligibleApprovalsReader } from './eligible-approvals.reader.ts';
import { ListApprovalsUseCase } from './list-approvals.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

class MemoryApprovals extends ApprovalStorePort {
  readonly rows: ApprovalRecord[] = [];

  seed(row: Partial<ApprovalRecord> & Pick<ApprovalRecord, 'id' | 'question'>): void {
    this.rows.push({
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
    });
  }

  async request(): Promise<{ id: string; created: boolean }> {
    throw new Error('not used');
  }

  async decide(): Promise<never> {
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

  async get(): Promise<ApprovalRecord | null> {
    return null;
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
      row.archivedAt ??= new Date().toISOString();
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
  harness.memberships.items.push({ userId: id, orgId: ORG, capabilities, updatedAt: NOW });
  const actor = await harness.directory.ensureUserActor(ORG, id);
  if (actor === null) {
    throw new Error(`actor missing for ${id}`);
  }
  return actor.id;
}

async function setup(): Promise<{
  useCase: ListApprovalsUseCase;
  approvals: MemoryApprovals;
  alice: string;
  bob: string;
}> {
  const harness = notificationTargetHarness();
  const alice = await addUser(harness, 'alice', ['desk.read', 'desk.write']);
  const bob = await addUser(harness, 'bob', ['desk.read', 'desk.write']);
  await addUser(harness, 'carol', ['desk.read', 'org.update']);
  const authority = new ApprovalAuthorityService(
    harness.actors,
    harness.agents,
    harness.departments,
    harness.departmentMembers,
    harness.memberships,
  );
  const approvals = new MemoryApprovals();
  return {
    useCase: new ListApprovalsUseCase(new EligibleApprovalsReader(approvals), authority),
    approvals,
    alice,
    bob,
  };
}

function seedBehindIneligible(approvals: MemoryApprovals, alice: string, bob: string): void {
  for (let index = 0; index < 60; index += 1) {
    approvals.seed({
      id: `approval-blocked-${String(index).padStart(2, '0')}`,
      question: `Blocked ${index}`,
      targetActorId: bob,
      createdAt: '2026-12-03T00:00:01.000Z',
    });
  }
  approvals.seed({
    id: 'approval-alice',
    question: 'Alice approval',
    targetActorId: alice,
    createdAt: '2026-12-02T23:59:59.000Z',
  });
}

describe('ListApprovalsUseCase', () => {
  test('finds an eligible approval behind a full page of ineligible rows', async () => {
    const { useCase, approvals, alice, bob } = await setup();
    seedBehindIneligible(approvals, alice, bob);
    const response = await useCase.execute({
      orgId: ORG,
      query: { limit: 50 },
      acting: { kind: 'user', refId: 'alice' },
    });
    expect(response.items.map((item) => item.id)).toEqual(['approval-alice']);
  });

  test('an org.update holder lists every approval', async () => {
    const { useCase, approvals, alice, bob } = await setup();
    seedBehindIneligible(approvals, alice, bob);
    const response = await useCase.execute({
      orgId: ORG,
      query: { limit: 100 },
      acting: { kind: 'user', refId: 'carol' },
    });
    expect(response.items).toHaveLength(61);
    expect(response.items.some((item) => item.id === 'approval-alice')).toBe(true);
  });

  test('excludes archived approvals by default and includeArchived returns all', async () => {
    const { useCase, approvals, alice } = await setup();
    approvals.seed({ id: 'active', question: 'Active', targetActorId: alice });
    approvals.seed({
      id: 'archived',
      question: 'Archived',
      targetActorId: alice,
      archivedAt: '2026-12-03T02:00:00.000Z',
    });
    const active = await useCase.execute({
      orgId: ORG,
      query: { limit: 50 },
      acting: { kind: 'user', refId: 'carol' },
    });
    expect(active.items.map((item) => item.id)).toEqual(['active']);
    const all = await useCase.execute({
      orgId: ORG,
      query: { limit: 50, includeArchived: 'true' },
      acting: { kind: 'user', refId: 'carol' },
    });
    expect(all.items.map((item) => item.id).sort()).toEqual(['active', 'archived']);
    expect(all.items.find((item) => item.id === 'archived')?.archivedAt).toBe(
      '2026-12-03T02:00:00.000Z',
    );
  });

  test('pages past the store page limit before applying eligibility', async () => {
    const { useCase, approvals, alice, bob } = await setup();
    for (let index = 0; index < 600; index += 1) {
      approvals.seed({
        id: `approval-blocked-${String(index).padStart(3, '0')}`,
        question: `Blocked ${index}`,
        targetActorId: bob,
        createdAt: '2026-12-03T00:00:01.000Z',
      });
    }
    approvals.seed({
      id: 'approval-alice',
      question: 'Alice approval',
      targetActorId: alice,
      createdAt: '2026-12-02T23:59:59.000Z',
    });
    const response = await useCase.execute({
      orgId: ORG,
      query: { limit: 50 },
      acting: { kind: 'user', refId: 'alice' },
    });
    expect(response.items.map((item) => item.id)).toEqual(['approval-alice']);
  });
});
