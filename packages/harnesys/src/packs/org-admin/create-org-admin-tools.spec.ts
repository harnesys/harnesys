import { describe, expect, test } from 'bun:test';
import { resolveCapabilitySet } from '../../application/capability-set.ts';
import type { AgentDefinition } from '../../domain/agent-definition.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { registerPack } from '../../domain/pack.ts';
import type { OrgAdminPort } from '../../ports/org-admin.ts';
import { orgAdminCapability } from './index.ts';

const NAMES = [
  'org_agent_owner_set',
  'org_board_unit_set',
  'org_escalation_policy',
  'org_member',
  'org_team_bootstrap',
  'org_unit',
];

const CTX = { cwd: '/', paths: { allow: [] } };

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-master',
  sourceIds: [],
  threadId: 'thread-1',
};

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

function createTools(admin: OrgAdminPort) {
  return (
    orgAdminCapability.create({
      ports: { admin },
      spec: {},
      scope: SCOPE,
    }).tools ?? []
  );
}

function agentWith(packs: Record<string, boolean>): AgentDefinition {
  return {
    id: 'agent-master',
    prompts: { main: { instructions: '' } },
    packs,
    graph: {
      nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
      edges: [{ from: 'start', to: 'end' }],
    },
  };
}

describe('org-admin pack', () => {
  test('exposes all administration tools and matching metadata', () => {
    const tools = createTools(fakeAdmin({}));
    expect(tools.map((entry) => entry.name).sort()).toEqual(NAMES);
    expect(orgAdminCapability.meta.tools.map((entry) => entry.name).sort()).toEqual(NAMES);
    expect(orgAdminCapability.meta.tools).toHaveLength(tools.length);
  });

  test('declares root-level trust and destructive confirmation on tools', async () => {
    const admin = fakeAdmin({});
    const tools = createTools(admin);
    const destructive = tools.filter((entry) => entry.sideEffect === 'destructive');
    expect(destructive.map((entry) => entry.name).sort()).toEqual([
      'org_escalation_policy',
      'org_member',
      'org_unit',
    ]);
    const unit = tools.find((entry) => entry.name === 'org_unit');
    expect(unit?.sideEffectFor?.({ action: 'member_remove' })).toBe('write');
    expect(unit?.description).toContain('no confirm is required');
    for (const entry of tools) {
      expect(entry.description).toContain('Root-level config.');
    }
    const built = orgAdminCapability.create({ ports: { admin }, spec: {}, scope: SCOPE });
    expect(built.instructions).toContain('Root-level trust');
    const member = tools.find((entry) => entry.name === 'org_member');
    expect(member?.input.required).toEqual(['action']);
    expect(member?.input.properties?.confirm).toBeDefined();
    expect(member?.input.properties?.acknowledge).toBeDefined();
    expect(member?.description).toContain('confirm=true');
    expect(member?.description).toContain('acknowledge=true');
    expect(member?.sideEffectFor?.({ action: 'list' })).toBe('read');
    expect(member?.sideEffectFor?.({ action: 'update' })).toBe('write');
    expect(member?.sideEffectFor?.({ action: 'remove' })).toBe('destructive');
    expect(member?.operationsFor?.({ action: 'list' })).toEqual(['read']);
    expect(member?.operationsFor?.({ action: 'update' })).toEqual(['write']);
    expect(member?.operationsFor?.({ action: 'remove' })).toEqual(['write']);
    expect(unit?.input.properties?.confirm).toBeDefined();
    expect(unit?.description).toContain('confirm=true');
    expect(unit?.sideEffectFor?.({ action: 'delete' })).toBe('destructive');
    const escalation = tools.find((entry) => entry.name === 'org_escalation_policy');
    expect(escalation?.input.properties?.confirm).toBeDefined();
    expect(escalation?.description).toContain('confirm=true');
    expect(escalation?.sideEffectFor?.({ action: 'delete' })).toBe('destructive');
  });

  test('org_member action update passes exactly one role or capability set', async () => {
    const calls: unknown[] = [];
    const tools = createTools(
      fakeAdmin({
        memberUpdate: async (_scope, input) => {
          calls.push(input);
          return {
            userId: input.userId,
            role: 'operator',
            capabilities: [],
            updatedAt: '2026-01-01T00:00:00.000Z',
          };
        },
      }),
    );
    const update = tools.find((entry) => entry.name === 'org_member');
    if (update === undefined) {
      throw new Error('org_member missing');
    }
    await update.execute({ action: 'update', userId: 'user-1', role: 'operator' }, CTX);
    await update.execute({ action: 'update', userId: 'user-1', capabilities: ['org.read'] }, CTX);
    const invalid = await update.execute(
      { action: 'update', userId: 'user-1', role: 'owner', capabilities: [] },
      CTX,
    );
    expect(calls).toEqual([
      { userId: 'user-1', role: 'operator' },
      { userId: 'user-1', capabilities: ['org.read'] },
    ]);
    expect(invalid).toEqual({
      error: 'provide exactly one of role or capabilities',
    });
  });

  test('grants org-admin tools only when the pack is assigned', () => {
    const registration = registerPack(orgAdminCapability, {
      ports: { admin: fakeAdmin({}) },
      resolveScope: () => SCOPE,
    });
    const universe = {
      registrations: [registration as never],
      baseRegistry: new Map(),
      roster: [],
      makeLoadTools: () => ({
        name: 'load_tools',
        description: 'stub',
        input: { type: 'object', properties: {} },
        execute: () => null,
      }),
    };
    const without = resolveCapabilitySet(agentWith({ core: true }), universe);
    const withPack = resolveCapabilitySet(agentWith({ core: true, 'org-admin': true }), universe);
    expect([...without.registry.keys()].filter((name) => name.startsWith('org_'))).toEqual([]);
    for (const name of NAMES) {
      expect(withPack.registry.has(name)).toBe(true);
    }
  });

  test('member list forwards the live scope and returns rows', async () => {
    const scopes: CapabilityScope[] = [];
    const tools = createTools(
      fakeAdmin({
        memberList: async (scope) => {
          scopes.push(scope);
          return [
            {
              userId: 'user-1',
              login: 'anna',
              name: 'Anna',
              color: null,
              role: 'admin',
              capabilities: ['org.read'],
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ];
        },
      }),
    );
    const list = tools.find((entry) => entry.name === 'org_member');
    if (list === undefined) {
      throw new Error('org_member missing');
    }
    const rows = await list.execute({ action: 'list' }, CTX);
    expect(scopes).toEqual([SCOPE]);
    expect(rows).toHaveLength(1);
  });
});
