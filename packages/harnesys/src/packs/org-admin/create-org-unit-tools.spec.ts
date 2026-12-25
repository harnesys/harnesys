import { describe, expect, test } from 'bun:test';
import type { DepartmentPublic } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { OrgAdminPort } from '../../ports/org-admin.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createOrgUnitTools } from './create-org-unit-tools.ts';
import { orgAdminCapability } from './index.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-master',
  sourceIds: [],
  threadId: 'thread-1',
};

const CTX = { cwd: '/', paths: { allow: [] } };

const OLD_NAMES = [
  'org_actor_primary_unit_set',
  'org_unit_chain',
  'org_unit_create',
  'org_unit_delete',
  'org_unit_member_add',
  'org_unit_member_remove',
  'org_unit_member_update',
  'org_unit_update',
] as const;

function unexpected(name: string): () => never {
  return () => {
    throw new Error(`unexpected ${name}`);
  };
}

function fakeAdmin(overrides: Partial<OrgAdminPort>): OrgAdminPort {
  return {
    unitCreate: unexpected('unitCreate'),
    unitUpdate: unexpected('unitUpdate'),
    unitDelete: unexpected('unitDelete'),
    unitMemberAdd: unexpected('unitMemberAdd'),
    unitMemberUpdate: unexpected('unitMemberUpdate'),
    unitMemberRemove: unexpected('unitMemberRemove'),
    unitChain: unexpected('unitChain'),
    actorPrimaryUnitSet: unexpected('actorPrimaryUnitSet'),
    memberList: unexpected('memberList'),
    memberUpdate: unexpected('memberUpdate'),
    memberRemove: unexpected('memberRemove'),
    agentOwnerSet: unexpected('agentOwnerSet'),
    boardUnitSet: unexpected('boardUnitSet'),
    escalationPolicyList: unexpected('escalationPolicyList'),
    escalationPolicyCreate: unexpected('escalationPolicyCreate'),
    escalationPolicyUpdate: unexpected('escalationPolicyUpdate'),
    escalationPolicyDelete: unexpected('escalationPolicyDelete'),
    escalationPolicyPreview: unexpected('escalationPolicyPreview'),
    escalationEvents: unexpected('escalationEvents'),
    teamBootstrap: unexpected('teamBootstrap'),
    ...overrides,
  };
}

function unitTool(admin: OrgAdminPort = fakeAdmin({})): ToolDefinition {
  const found = createOrgUnitTools({
    admin,
    resolveScope: () => SCOPE,
  }).find((entry) => entry.name === 'org_unit');
  if (found === undefined) {
    throw new Error('org_unit missing');
  }
  return found;
}

describe('org_unit action tool', () => {
  test('replaces the eight unit tools with one flat action schema in code and meta', () => {
    const names = createOrgUnitTools({
      admin: fakeAdmin({}),
      resolveScope: () => SCOPE,
    }).map((entry) => entry.name);
    expect(names).toEqual(['org_unit']);
    for (const old of OLD_NAMES) {
      expect(names).not.toContain(old);
      expect(orgAdminCapability.meta.tools.map((entry) => entry.name)).not.toContain(old);
    }
    expect(orgAdminCapability.meta.tools.map((entry) => entry.name)).toContain('org_unit');
    const schema = unitTool().input as {
      properties: Record<string, { enum?: string[]; oneOf?: unknown }>;
      required?: string[];
    };
    expect(schema).not.toHaveProperty('oneOf');
    for (const field of ['departmentId', 'parentId', 'leadActorId']) {
      expect(schema.properties[field]).not.toHaveProperty('oneOf');
    }
    expect(schema.properties.action?.enum).toEqual([
      'create',
      'update',
      'delete',
      'chain',
      'member_add',
      'member_update',
      'member_remove',
      'actor_primary_unit_set',
    ]);
    expect(schema.required).toEqual(['action']);
    for (const field of [
      'action',
      'departmentId',
      'actorId',
      'name',
      'kind',
      'description',
      'parentId',
      'leadActorId',
      'role',
      'isPrimary',
      'mode',
      'confirm',
    ]) {
      expect(schema.properties).toHaveProperty(field);
    }
  });

  test('resolves side effects and operations per action', () => {
    const tool = unitTool();
    expect(tool.sideEffect).toBe('destructive');
    expect(tool.sideEffectFor?.({ action: 'chain' })).toBe('read');
    expect(tool.operationsFor?.({ action: 'chain' })).toEqual(['read']);
    for (const action of [
      'create',
      'update',
      'member_add',
      'member_update',
      'member_remove',
      'actor_primary_unit_set',
    ]) {
      expect(tool.sideEffectFor?.({ action })).toBe('write');
      expect(tool.operationsFor?.({ action })).toEqual(['write']);
    }
    expect(tool.sideEffectFor?.({ action: 'delete' })).toBe('destructive');
    expect(tool.operationsFor?.({ action: 'delete' })).toEqual(['write']);
    expect(tool.operationsFor?.({ action: 'bogus' })).toEqual([]);
  });

  test('actions create and update keep contract parsing and defaults', async () => {
    const calls: unknown[] = [];
    const unit = { id: 'unit-1', name: 'Platform' } as DepartmentPublic;
    const tool = unitTool(
      fakeAdmin({
        unitCreate: async (_scope, body) => {
          calls.push({ kind: 'create', body });
          return unit;
        },
        unitUpdate: async (_scope, input) => {
          calls.push({ kind: 'update', input });
          return unit;
        },
      }),
    );
    expect(await tool.execute({ action: 'create', name: ' Platform ' }, CTX)).toBe(unit);
    await tool.execute(
      { action: 'update', departmentId: crypto.randomUUID(), name: 'Rewritten' },
      CTX,
    );
    const rejected = await tool.execute({ action: 'create', name: '   ' }, CTX);
    expect(rejected).toHaveProperty('error');
    expect(calls[0]).toEqual({ kind: 'create', body: { name: 'Platform' } });
    expect(calls[1]).toEqual({
      kind: 'update',
      input: { departmentId: expect.any(String), name: 'Rewritten' },
    });
  });

  test('action delete requires confirm=true and returns ok', async () => {
    const deletes: unknown[] = [];
    const tool = unitTool(
      fakeAdmin({
        unitDelete: async (_scope, input) => {
          deletes.push(input);
        },
      }),
    );
    const departmentId = '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d';
    const missingConfirm = await tool.execute({ action: 'delete', departmentId }, CTX);
    expect(missingConfirm).toHaveProperty('error');
    expect(deletes).toHaveLength(0);
    const deleted = await tool.execute({ action: 'delete', departmentId, confirm: true }, CTX);
    expect(deleted).toEqual({ ok: true, departmentId });
    expect(deletes).toEqual([{ departmentId, confirm: true }]);
  });

  test('member actions keep validation, defaults and returns', async () => {
    const calls: unknown[] = [];
    const unit = { id: 'unit-1', name: 'Platform' } as DepartmentPublic;
    const tool = unitTool(
      fakeAdmin({
        unitMemberAdd: async (_scope, input) => {
          calls.push({ kind: 'add', input });
          return unit;
        },
        unitMemberUpdate: async (_scope, input) => {
          calls.push({ kind: 'update', input });
          return unit;
        },
        unitMemberRemove: async (_scope, input) => {
          calls.push({ kind: 'remove', input });
        },
      }),
    );
    const departmentId = '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d';
    const actorId = '7a2f4b1f-2d2f-4e2f-8b5f-2f1a1b1c1d1e';
    expect(await tool.execute({ action: 'member_add', departmentId, actorId }, CTX)).toBe(unit);
    const missingFields = await tool.execute(
      { action: 'member_update', departmentId, actorId },
      CTX,
    );
    expect(missingFields).toEqual({ error: 'provide role or isPrimary' });
    await tool.execute({ action: 'member_update', departmentId, actorId, role: 'lead' }, CTX);
    expect(await tool.execute({ action: 'member_remove', departmentId, actorId }, CTX)).toEqual({
      ok: true,
      departmentId,
      actorId,
    });
    expect(calls).toEqual([
      { kind: 'add', input: { departmentId, actorId, role: 'member', isPrimary: false } },
      { kind: 'update', input: { departmentId, actorId, role: 'lead' } },
      { kind: 'remove', input: { departmentId, actorId } },
    ]);
  });

  test('chain defaults to accountable and actor_primary_unit_set accepts null', async () => {
    const calls: unknown[] = [];
    const tool = unitTool(
      fakeAdmin({
        unitChain: async (_scope, input) => {
          calls.push({ kind: 'chain', input });
          return {
            departmentId: input.departmentId,
            mode: input.mode,
            steps: [],
            resolved: null,
            issues: [],
          };
        },
        actorPrimaryUnitSet: async (_scope, input) => {
          calls.push({ kind: 'primary', input });
          return input;
        },
      }),
    );
    const departmentId = '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d';
    const actorId = '7a2f4b1f-2d2f-4e2f-8b5f-2f1a1b1c1d1e';
    await tool.execute({ action: 'chain', departmentId }, CTX);
    await tool.execute({ action: 'chain', departmentId, mode: 'any' }, CTX);
    expect(
      await tool.execute({ action: 'actor_primary_unit_set', actorId, departmentId: null }, CTX),
    ).toEqual({ actorId, departmentId: null });
    expect(calls).toEqual([
      { kind: 'chain', input: { departmentId, mode: 'accountable' } },
      { kind: 'chain', input: { departmentId, mode: 'any' } },
      { kind: 'primary', input: { actorId, departmentId: null } },
    ]);
  });

  test('unknown action returns an error naming the valid actions', async () => {
    const result = (await unitTool().execute({ action: 'rename' }, CTX)) as { error?: string };
    expect(result.error).toContain('unknown action: "rename"');
    expect(result.error).toContain(
      'create, update, delete, chain, member_add, member_update, member_remove, actor_primary_unit_set',
    );
    expect(result.error).toContain('org_directory');
  });
});
