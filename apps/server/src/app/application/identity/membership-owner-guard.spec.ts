import { describe, expect, test } from 'bun:test';
import type { IdentityAuditRow } from '../../domain/identity/identity-audit.port.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { RemoveMembershipUseCase } from './remove-membership.use-case.ts';
import { UpdateMembershipUseCase } from './update-membership.use-case.ts';

const ORG = 'org-1';
const OWNER = 'user-owner';
const ADMIN = 'user-admin';
const NOW = '2026-01-01T00:00:00.000Z';

class MemoryMemberships extends MembershipRepository {
  constructor(readonly rows: MembershipRecord[]) {
    super();
  }

  async upsert(input: MembershipRecord): Promise<void> {
    const index = this.rows.findIndex(
      (row) => row.userId === input.userId && row.orgId === input.orgId,
    );
    if (index === -1) {
      this.rows.push(input);
      return;
    }
    this.rows[index] = input;
  }

  async upsertSync(input: MembershipRecord): Promise<void> {
    await this.upsert(input);
  }

  async findByUserAndOrg(userId: string, orgId: string): Promise<MembershipRecord | null> {
    return this.rows.find((row) => row.userId === userId && row.orgId === orgId) ?? null;
  }

  async listByUser(userId: string): Promise<MembershipRecord[]> {
    return this.rows.filter((row) => row.userId === userId);
  }

  async listByOrg(orgId: string): Promise<MembershipRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }

  async remove(userId: string, orgId: string): Promise<void> {
    const index = this.rows.findIndex((row) => row.userId === userId && row.orgId === orgId);
    if (index !== -1) {
      this.rows.splice(index, 1);
    }
  }
}

function principal(capabilities: string[]): Principal {
  return { kind: 'user', userId: 'admin-session', orgId: ORG, capabilities, isHostAdmin: false };
}

function updateCase(rows: MembershipRecord[], audit: IdentityAuditRow[] = []) {
  return new UpdateMembershipUseCase(
    new MemoryMemberships(rows),
    {
      append: async (row) => {
        audit.push(row);
      },
    },
    { afterUserWrite: async () => {} } as never,
  );
}

function removeCase(rows: MembershipRecord[]) {
  const departures: string[] = [];
  return {
    departures,
    useCase: new RemoveMembershipUseCase(
      new MemoryMemberships(rows),
      { revokeUserFamilies: async () => {} } as never,
      { append: async () => {} } as never,
      { afterUserRemoval: async () => {} } as never,
      { findByRef: async () => null } as never,
      { removeActor: async () => {} } as never,
      { departActor: async () => ({ actorId: 'actor', issueIds: [] }) } as never,
      {
        departActor: async () => {
          departures.push('threads');
          return { actorId: 'actor', threadIds: [], promotedThreadIds: [] };
        },
      } as never,
      {
        compute: async () => ({
          actorId: 'actor',
          units: [],
          openAssignments: 0,
          ownedAgents: [],
          chatThreads: 0,
          ownedChatThreads: 0,
          escalationSteps: [],
        }),
      } as never,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { child: () => ({ warn: () => {} }) } as never,
    ),
  };
}

function ownerRow(userId: string): MembershipRecord {
  return { userId, orgId: ORG, capabilities: ['org.delete', 'member.manage'], updatedAt: NOW };
}

function adminRow(userId: string): MembershipRecord {
  return { userId, orgId: ORG, capabilities: ['member.manage'], updatedAt: NOW };
}

describe('last-owner guard', () => {
  test('refuses demoting the only owner and leaves the membership intact', async () => {
    const rows = [ownerRow(OWNER)];
    const useCase = updateCase(rows);
    await expect(
      useCase.execute({
        principal: principal(['org.delete', 'member.manage']),
        orgId: ORG,
        userId: OWNER,
        capabilities: ['member.manage'],
      }),
    ).rejects.toThrow('grant org.delete to another member first');
    expect(rows[0]?.capabilities).toEqual(['org.delete', 'member.manage']);
  });

  test('allows demoting an owner when another owner remains', async () => {
    const rows = [ownerRow(OWNER), ownerRow(ADMIN)];
    const useCase = updateCase(rows);
    await useCase.execute({
      principal: principal(['org.delete', 'member.manage']),
      orgId: ORG,
      userId: OWNER,
      capabilities: ['member.manage'],
    });
    expect(rows.find((row) => row.userId === OWNER)?.capabilities).toEqual(['member.manage']);
  });

  test('refuses removing the only owner', async () => {
    const { useCase } = removeCase([ownerRow(OWNER)]);
    await expect(
      useCase.execute({
        principal: principal(['org.delete', 'member.manage']),
        orgId: ORG,
        userId: OWNER,
      }),
    ).rejects.toThrow('grant org.delete to another member first');
  });

  test('allows removing a non-owner', async () => {
    const rows = [ownerRow(OWNER), adminRow(ADMIN)];
    const { useCase } = removeCase(rows);
    await useCase.execute({
      principal: principal(['member.manage']),
      orgId: ORG,
      userId: ADMIN,
    });
    expect(rows.map((row) => row.userId)).toEqual([OWNER]);
  });
});

describe('membership use cases optional principal', () => {
  test('REST callers without member.manage stay forbidden', async () => {
    const useCase = updateCase([ownerRow(OWNER)]);
    await expect(
      useCase.execute({
        principal: principal([]),
        orgId: ORG,
        userId: OWNER,
        capabilities: ['member.manage'],
      }),
    ).rejects.toThrow('member.manage capability is required');
    const remove = removeCase([ownerRow(OWNER)]).useCase;
    await expect(
      remove.execute({ principal: principal([]), orgId: ORG, userId: OWNER }),
    ).rejects.toThrow('member.manage capability is required');
  });

  test('trusted agent path audits actorKind agent and actorId agentId', async () => {
    const audit: IdentityAuditRow[] = [];
    const rows = [ownerRow(OWNER), ownerRow(ADMIN)];
    const useCase = updateCase(rows, audit);
    await useCase.execute({
      orgId: ORG,
      userId: ADMIN,
      capabilities: ['member.manage'],
      actorAgentId: 'agent-master',
    });
    expect(audit[0]).toMatchObject({
      actorKind: 'agent',
      actorId: 'agent-master',
      action: 'member_updated',
    });
  });

  test('trusted path without an acting person or agent is refused', async () => {
    const useCase = updateCase([ownerRow(OWNER), ownerRow(ADMIN)]);
    await expect(
      useCase.execute({
        orgId: ORG,
        userId: ADMIN,
        capabilities: ['member.manage'],
      }),
    ).rejects.toThrow('acting person or agent is required');
  });
});
