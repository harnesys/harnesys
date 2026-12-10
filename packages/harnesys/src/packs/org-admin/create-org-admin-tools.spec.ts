import { describe, expect, test } from 'bun:test';
import type { DepartmentPublic, EscalationPolicyPublic } from '@harnesys/contracts';
import { resolveCapabilitySet } from '../../application/capability-set.ts';
import type { AgentDefinition } from '../../domain/agent-definition.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { registerPack } from '../../domain/pack.ts';
import type { OrgAdminPort } from '../../ports/org-admin.ts';
import { orgAdminCapability } from './index.ts';

const NAMES = [
  'org_actor_primary_unit_set',
  'org_agent_owner_set',
  'org_board_unit_set',
  'org_escalation_events',
  'org_escalation_policy_create',
  'org_escalation_policy_delete',
  'org_escalation_policy_list',
  'org_escalation_policy_preview',
  'org_escalation_policy_update',
  'org_member_list',
  'org_member_remove',
  'org_member_update',
  'org_team_bootstrap',
  'org_unit_chain',
  'org_unit_create',
  'org_unit_delete',
  'org_unit_member_add',
  'org_unit_member_remove',
  'org_unit_member_update',
  'org_unit_update',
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
  test('exposes all 20 administration tools and matching metadata', () => {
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
      'org_escalation_policy_delete',
      'org_member_remove',
      'org_unit_delete',
    ]);
    const memberRemove = tools.find((entry) => entry.name === 'org_unit_member_remove');
    expect(memberRemove?.sideEffect).toBe('write');
    expect(memberRemove?.description).toContain('no confirm is required');
    for (const entry of tools) {
      expect(entry.description).toContain('Root-level config.');
    }
    const built = orgAdminCapability.create({ ports: { admin }, spec: {}, scope: SCOPE });
    const notes = typeof built.notes === 'function' ? [built.notes] : (built.notes ?? []);
    const emitted = (await Promise.all(notes.map((provider) => provider({} as never)))).flat();
    expect(emitted.some((note) => note.tag === 'org-admin')).toBe(true);
    expect(emitted.find((note) => note.tag === 'org-admin')?.text).toContain('Root-level trust');
    for (const name of ['org_unit_delete', 'org_member_remove', 'org_escalation_policy_delete']) {
      const tool = tools.find((entry) => entry.name === name);
      expect(tool?.input.required).toContain('confirm');
      expect(tool?.description).toContain('confirm=true');
    }
  });

  test('org_member_update passes exactly one role or capability set', async () => {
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
    const update = tools.find((entry) => entry.name === 'org_member_update');
    if (update === undefined) {
      throw new Error('org_member_update missing');
    }
    await update.execute({ userId: 'user-1', role: 'operator' }, CTX);
    await update.execute({ userId: 'user-1', capabilities: ['org.read'] }, CTX);
    const invalid = await update.execute(
      { userId: 'user-1', role: 'owner', capabilities: [] },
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

  test('escalation create parses the contract body and defaults enabled', async () => {
    const calls: unknown[] = [];
    const tools = createTools(
      fakeAdmin({
        escalationPolicyCreate: async (_scope, body) => {
          calls.push(body);
          return {} as EscalationPolicyPublic;
        },
        escalationPolicyUpdate: async (_scope, policyId, body) => {
          calls.push({ policyId, body });
          return {} as EscalationPolicyPublic;
        },
      }),
    );
    const create = tools.find((entry) => entry.name === 'org_escalation_policy_create');
    const update = tools.find((entry) => entry.name === 'org_escalation_policy_update');
    if (create === undefined || update === undefined) {
      throw new Error('escalation tools missing');
    }
    expect(update.input.properties?.statuses).toBeDefined();
    const rejected = await create.execute(
      { name: 'Broken', event: 'not-an-event', steps: [] },
      CTX,
    );
    expect(rejected).toHaveProperty('error');
    const accepted = await create.execute(
      {
        name: 'Aged',
        event: 'issue.status_aged',
        statuses: ['blocked'],
        steps: [{ afterMinutes: 0, target: { kind: 'subject-lead' }, action: { kind: 'notify' } }],
      },
      CTX,
    );
    expect(calls[0]).toEqual({
      name: 'Aged',
      event: 'issue.status_aged',
      statuses: ['blocked'],
      enabled: true,
      steps: [{ afterMinutes: 0, target: { kind: 'subject-lead' }, action: { kind: 'notify' } }],
    });
    const policyId = crypto.randomUUID();
    await update.execute({ policyId, statuses: ['review'] }, CTX);
    expect(calls[1]).toEqual({ policyId, body: { statuses: ['review'] } });
    expect(accepted).not.toHaveProperty('error');
  });

  test('escalation events applies the default limit', async () => {
    const queries: unknown[] = [];
    const tools = createTools(
      fakeAdmin({
        escalationEvents: async (_scope, query) => {
          queries.push(query);
          return [];
        },
      }),
    );
    const events = tools.find((entry) => entry.name === 'org_escalation_events');
    if (events === undefined) {
      throw new Error('org_escalation_events missing');
    }
    await events.execute({ subjectKind: 'issue', subjectId: 'issue-1' }, CTX);
    expect(queries).toEqual([{ subjectKind: 'issue', subjectId: 'issue-1', limit: 100 }]);
  });

  test('escalation preview passes an optional issueId through to the port', async () => {
    const calls: Array<{ scopes: CapabilityScope; policyId: string; issueId?: string }> = [];
    const tools = createTools(
      fakeAdmin({
        escalationPolicyPreview: async (scope, policyId, issueId) => {
          calls.push({ scopes: scope, policyId, ...(issueId === undefined ? {} : { issueId }) });
          return { policy: {} as never, subject: null, steps: [] };
        },
      }),
    );
    const preview = tools.find((entry) => entry.name === 'org_escalation_policy_preview');
    if (preview === undefined) {
      throw new Error('org_escalation_policy_preview missing');
    }
    const policyId = '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d';
    const issueId = '7a2f4b1f-2d2f-4e2f-8b5f-2f1a1b1c1d1e';
    await preview.execute({ policyId }, CTX);
    await preview.execute({ policyId, issueId }, CTX);
    expect(calls).toEqual([
      { scopes: SCOPE, policyId },
      { scopes: SCOPE, policyId, issueId },
    ]);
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

  test('unit delete passes confirm through to the server adapter', async () => {
    const calls: unknown[] = [];
    const tools = createTools(
      fakeAdmin({
        unitDelete: async (_scope, input) => {
          calls.push(input);
        },
      }),
    );
    const remove = tools.find((entry) => entry.name === 'org_unit_delete');
    if (remove === undefined) {
      throw new Error('org_unit_delete missing');
    }
    const result = await remove.execute(
      { departmentId: '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d', confirm: true },
      CTX,
    );
    expect(result).toHaveProperty('ok', true);
    expect(calls).toEqual([
      { departmentId: '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d', confirm: true },
    ]);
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
    const list = tools.find((entry) => entry.name === 'org_member_list');
    if (list === undefined) {
      throw new Error('org_member_list missing');
    }
    const rows = await list.execute({}, CTX);
    expect(scopes).toEqual([SCOPE]);
    expect(rows).toHaveLength(1);
  });

  test('unit create returns the created unit', async () => {
    const unit = { id: 'unit-1', name: 'Platform' } as DepartmentPublic;
    const tools = createTools(
      fakeAdmin({
        unitCreate: async (_scope, body) => {
          expect(body.name).toBe('Platform');
          return unit;
        },
      }),
    );
    const create = tools.find((entry) => entry.name === 'org_unit_create');
    if (create === undefined) {
      throw new Error('org_unit_create missing');
    }
    expect(await create.execute({ name: 'Platform' }, CTX)).toBe(unit);
  });
});
