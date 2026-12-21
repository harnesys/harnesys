import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { OrgAdminPort, OrgMemberRow } from '../../ports/org-admin.ts';
import { createOrgMemberTools } from './create-org-member-tools.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-master',
  sourceIds: [],
  threadId: 'thread-1',
};
const CTX = { cwd: '/', paths: { allow: [] } };

const ROWS: OrgMemberRow[] = [
  {
    userId: 'user-1',
    login: 'anna',
    name: 'Anna Admin',
    color: null,
    role: 'admin',
    capabilities: ['org.read'],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    userId: 'user-2',
    login: 'ben',
    name: 'Ben Builder',
    color: null,
    role: 'custom',
    capabilities: ['board.write'],
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
  {
    userId: 'user-3',
    login: 'anna2',
    name: 'Anna Two',
    color: null,
    role: 'viewer',
    capabilities: [],
    updatedAt: '2026-01-03T00:00:00.000Z',
  },
];

function unexpected(): () => Promise<never> {
  return () => Promise.reject(new Error('unexpected port call'));
}

function memberListTool(rows: OrgMemberRow[] = ROWS) {
  const admin: OrgAdminPort = {
    unitCreate: unexpected(),
    unitUpdate: unexpected(),
    unitDelete: unexpected(),
    unitMemberAdd: unexpected(),
    unitMemberUpdate: unexpected(),
    unitMemberRemove: unexpected(),
    unitChain: unexpected(),
    actorPrimaryUnitSet: unexpected(),
    memberList: async () => rows,
    memberUpdate: unexpected(),
    memberRemove: unexpected(),
    agentOwnerSet: unexpected(),
    boardUnitSet: unexpected(),
    escalationPolicyList: unexpected(),
    escalationPolicyCreate: unexpected(),
    escalationPolicyUpdate: unexpected(),
    escalationPolicyDelete: unexpected(),
    escalationPolicyPreview: unexpected(),
    escalationEvents: unexpected(),
    teamBootstrap: unexpected(),
  };
  const tool = createOrgMemberTools({ admin, resolveScope: () => SCOPE }).find(
    (entry) => entry.name === 'org_member_list',
  );
  if (tool === undefined) {
    throw new Error('org_member_list missing');
  }
  return tool;
}

describe('org_member_list filtering and pagination', () => {
  test('no params keeps the raw member array', async () => {
    const result = await memberListTool().execute({}, CTX);
    expect(result).toEqual(ROWS);
  });

  test('query filters over login/name/userId and limit/offset paginate', async () => {
    const list = memberListTool();
    const first = (await list.execute({ query: 'ANNA', limit: 1 }, CTX)) as {
      items: OrgMemberRow[];
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(first.items.map((row) => row.userId)).toEqual(['user-1']);
    expect(first).toMatchObject({ count: 1, total: 2, offset: 0, limit: 1, nextOffset: 1 });

    const second = (await list.execute({ query: 'anna', limit: 1, offset: 1 }, CTX)) as {
      items: OrgMemberRow[];
      nextOffset?: number;
    };
    expect(second.items.map((row) => row.userId)).toEqual(['user-3']);
    expect(second).not.toHaveProperty('nextOffset');

    const byUserId = (await list.execute({ query: 'user-2' }, CTX)) as {
      items: OrgMemberRow[];
      total: number;
    };
    expect(byUserId.items.map((row) => row.userId)).toEqual(['user-2']);
    expect(byUserId.total).toBe(1);
  });

  test('role filters including custom', async () => {
    const list = memberListTool();
    const custom = (await list.execute({ role: 'custom' }, CTX)) as {
      items: OrgMemberRow[];
      total: number;
    };
    expect(custom.items.map((row) => row.userId)).toEqual(['user-2']);
    expect(custom.total).toBe(1);

    const viewer = (await list.execute({ role: 'viewer' }, CTX)) as {
      items: OrgMemberRow[];
      total: number;
    };
    expect(viewer.items.map((row) => row.userId)).toEqual(['user-3']);
    expect(viewer.total).toBe(1);
  });

  test('schema forbids additional properties', () => {
    expect(memberListTool().input.additionalProperties).toBe(false);
  });
});
