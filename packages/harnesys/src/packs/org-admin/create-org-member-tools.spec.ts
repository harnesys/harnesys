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

function memberTool(overrides: Partial<OrgAdminPort> = {}) {
  const admin: OrgAdminPort = {
    unitCreate: unexpected(),
    unitUpdate: unexpected(),
    unitDelete: unexpected(),
    unitMemberAdd: unexpected(),
    unitMemberUpdate: unexpected(),
    unitMemberRemove: unexpected(),
    unitChain: unexpected(),
    actorPrimaryUnitSet: unexpected(),
    memberList: async () => ROWS,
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
    ...overrides,
  };
  const tool = createOrgMemberTools({ admin, resolveScope: () => SCOPE }).find(
    (entry) => entry.name === 'org_member',
  );
  if (tool === undefined) {
    throw new Error('org_member missing');
  }
  return tool;
}

describe('org_member tool', () => {
  test('exposes a single action-merged tool with flat action enum', () => {
    const tool = memberTool();
    expect(tool.input.properties?.action).toMatchObject({
      type: 'string',
      enum: ['list', 'update', 'remove'],
    });
    expect(tool.input.required).toEqual(['action']);
    expect(tool.input.additionalProperties).toBe(false);
    expect(tool.input.properties?.confirm).toBeDefined();
    expect(tool.input.properties?.acknowledge).toBeDefined();
    expect(tool.input.properties?.role).toBeDefined();
    expect(tool.input.properties?.capabilities).toBeDefined();
    expect(tool.input.properties?.query).toBeDefined();
    expect(tool.input.properties?.limit).toBeDefined();
    expect(tool.input.properties?.offset).toBeDefined();
  });

  test('sideEffectFor and operationsFor map each action', () => {
    const tool = memberTool();
    expect(tool.operationsFor?.({ action: 'list' })).toEqual(['read']);
    expect(tool.operationsFor?.({ action: 'update' })).toEqual(['write']);
    expect(tool.operationsFor?.({ action: 'remove' })).toEqual(['write']);
    expect(tool.sideEffectFor?.({ action: 'list' })).toBe('read');
    expect(tool.sideEffectFor?.({ action: 'update' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'remove' })).toBe('destructive');
  });

  test('unknown action returns an actionable error listing valid actions', async () => {
    const tool = memberTool();
    const result = (await tool.execute({ action: 'delete' }, CTX)) as { error: string };
    expect(result.error).toContain('unknown action: "delete"');
    expect(result.error).toContain('valid actions: list, update, remove');
    const missing = (await tool.execute({}, CTX)) as { error: string };
    expect(missing.error).toContain('unknown action: undefined');
    expect(missing.error).toContain('valid actions: list, update, remove');
  });

  test('list with action only keeps the raw member array', async () => {
    const result = await memberTool().execute({ action: 'list' }, CTX);
    expect(result).toEqual(ROWS);
  });

  test('list query filters over login/name/userId and limit/offset paginate', async () => {
    const list = memberTool();
    const first = (await list.execute({ action: 'list', query: 'ANNA', limit: 1 }, CTX)) as {
      items: OrgMemberRow[];
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(first.items.map((row) => row.userId)).toEqual(['user-1']);
    expect(first).toMatchObject({ count: 1, total: 2, offset: 0, limit: 1, nextOffset: 1 });

    const second = (await list.execute(
      { action: 'list', query: 'anna', limit: 1, offset: 1 },
      CTX,
    )) as {
      items: OrgMemberRow[];
      nextOffset?: number;
    };
    expect(second.items.map((row) => row.userId)).toEqual(['user-3']);
    expect(second).not.toHaveProperty('nextOffset');

    const byUserId = (await list.execute({ action: 'list', query: 'user-2' }, CTX)) as {
      items: OrgMemberRow[];
      total: number;
    };
    expect(byUserId.items.map((row) => row.userId)).toEqual(['user-2']);
    expect(byUserId.total).toBe(1);
  });

  test('list role filters including custom', async () => {
    const list = memberTool();
    const custom = (await list.execute({ action: 'list', role: 'custom' }, CTX)) as {
      items: OrgMemberRow[];
      total: number;
    };
    expect(custom.items.map((row) => row.userId)).toEqual(['user-2']);
    expect(custom.total).toBe(1);

    const viewer = (await list.execute({ action: 'list', role: 'viewer' }, CTX)) as {
      items: OrgMemberRow[];
      total: number;
    };
    expect(viewer.items.map((row) => row.userId)).toEqual(['user-3']);
    expect(viewer.total).toBe(1);
  });

  test('update passes exactly one role or capability set and forwards scope', async () => {
    const calls: unknown[] = [];
    const scopes: CapabilityScope[] = [];
    const tool = memberTool({
      memberUpdate: async (scope, input) => {
        scopes.push(scope);
        calls.push(input);
        return {
          userId: input.userId,
          role: 'operator',
          capabilities: [],
          updatedAt: '2026-01-01T00:00:00.000Z',
        };
      },
    });
    await tool.execute({ action: 'update', userId: 'user-1', role: 'operator' }, CTX);
    await tool.execute({ action: 'update', userId: 'user-1', capabilities: ['org.read'] }, CTX);
    const invalid = await tool.execute(
      { action: 'update', userId: 'user-1', role: 'owner', capabilities: [] },
      CTX,
    );
    const neither = await tool.execute({ action: 'update', userId: 'user-1' }, CTX);
    const listOnlyRole = await tool.execute(
      { action: 'update', userId: 'user-1', role: 'custom' },
      CTX,
    );
    expect(calls).toEqual([
      { userId: 'user-1', role: 'operator' },
      { userId: 'user-1', capabilities: ['org.read'] },
    ]);
    expect(scopes).toEqual([SCOPE, SCOPE]);
    expect(invalid).toEqual({ error: 'provide exactly one of role or capabilities' });
    expect(neither).toEqual({ error: 'provide exactly one of role or capabilities' });
    expect(listOnlyRole).toEqual({
      error: expect.stringContaining('role:'),
    });
  });

  test('remove requires confirm and forwards acknowledge', async () => {
    const calls: unknown[] = [];
    const tool = memberTool({
      memberRemove: async (_scope, input) => {
        calls.push(input);
      },
    });
    const missingConfirm = await tool.execute({ action: 'remove', userId: 'user-1' }, CTX);
    const missingUser = await tool.execute({ action: 'remove', confirm: true }, CTX);
    expect(missingConfirm).toEqual({ error: expect.stringContaining('confirm:') });
    expect(missingUser).toEqual({ error: expect.stringContaining('userId:') });
    expect(calls).toEqual([]);

    // confirm=false is forwarded; the server port refuses it with pass confirm=true.
    const unconfirmed = await tool.execute(
      { action: 'remove', userId: 'user-1', confirm: false },
      CTX,
    );
    expect(unconfirmed).toEqual({ ok: true, userId: 'user-1' });
    const removed = await tool.execute({ action: 'remove', userId: 'user-1', confirm: true }, CTX);
    expect(removed).toEqual({ ok: true, userId: 'user-1' });
    const acknowledged = await tool.execute(
      { action: 'remove', userId: 'user-2', confirm: true, acknowledge: true },
      CTX,
    );
    expect(acknowledged).toEqual({ ok: true, userId: 'user-2' });
    expect(calls).toEqual([
      { userId: 'user-1', confirm: false },
      { userId: 'user-1', confirm: true },
      { userId: 'user-2', confirm: true, acknowledge: true },
    ]);
  });
});
