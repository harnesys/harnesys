import { describe, expect, test } from 'bun:test';
import type { DepartmentChainResponse, DepartmentPublic } from '@harnesys/contracts';
import type { OrgMemberRow } from 'harnesys';
import { ROLE_PRESETS } from '../../../domain/identity/role-presets.ts';
import { AGENT, actor, harness, NOW, ORG, SCOPE, useCases } from './org-admin.port.fixture.ts';

describe('OrgAdminPackPort acting agent', () => {
  test('rejects a departed acting agent before any use case runs', async () => {
    const { port } = harness({ actorRows: [actor({ status: 'departed' })] });
    await expect(port.memberList(SCOPE)).rejects.toThrow('departed');
  });

  test('rejects an inactive acting agent', async () => {
    const { port } = harness({ actorRows: [actor({ status: 'inactive' })] });
    await expect(port.memberList(SCOPE)).rejects.toThrow('inactive');
  });
});

describe('OrgAdminPackPort units', () => {
  test('creates, updates and chains units through use cases without a human principal', async () => {
    const inputs: unknown[] = [];
    const unit = { id: 'unit-1', name: 'Platform' } as DepartmentPublic;
    const chain: DepartmentChainResponse = {
      departmentId: 'unit-1',
      mode: 'accountable',
      steps: [],
      resolved: null,
      issues: [],
    };
    const port = harness({
      useCases: useCases({
        departments: {
          create: {
            execute: async (input: unknown) => {
              inputs.push(input);
              return unit;
            },
          },
          update: {
            execute: async (input: unknown) => {
              inputs.push(input);
              return unit;
            },
          },
          chain: {
            execute: async (input: unknown) => {
              inputs.push(input);
              return chain;
            },
          },
        },
      }),
    }).port;
    expect(await port.unitCreate(SCOPE, { name: 'Platform' })).toBe(unit);
    expect(await port.unitUpdate(SCOPE, { departmentId: 'unit-1', name: 'Renamed' })).toBe(unit);
    expect(await port.unitChain(SCOPE, { departmentId: 'unit-1', mode: 'any' })).toBe(chain);
    expect(inputs).toEqual([
      { orgId: ORG, body: { name: 'Platform' } },
      { orgId: ORG, departmentId: 'unit-1', body: { name: 'Renamed' } },
      { orgId: ORG, departmentId: 'unit-1', mode: 'any' },
    ]);
  });

  test('unit delete refuses unconfirmed deletes and forwards confirmation', async () => {
    const calls: unknown[] = [];
    const port = harness({
      useCases: useCases({
        departments: {
          delete: {
            execute: async (input: unknown) => {
              calls.push(input);
            },
          },
        },
      }),
    }).port;
    await expect(
      port.unitDelete(SCOPE, { departmentId: 'unit-1', confirm: false }),
    ).rejects.toThrow('pass confirm=true');
    await port.unitDelete(SCOPE, { departmentId: 'unit-1', confirm: true });
    expect(calls).toEqual([{ orgId: ORG, departmentId: 'unit-1' }]);
  });

  test('membership add/update/remove uses the membership use cases and returns the unit', async () => {
    const calls: unknown[] = [];
    const unit = { id: 'unit-1' } as DepartmentPublic;
    const port = harness({
      useCases: useCases({
        departments: {
          addMember: {
            execute: async (input: unknown) => {
              calls.push(input);
              return unit;
            },
          },
          updateMember: {
            execute: async (input: unknown) => {
              calls.push(input);
              return unit;
            },
          },
          removeMember: {
            execute: async (input: unknown) => {
              calls.push(input);
            },
          },
        },
      }),
    }).port;
    expect(
      await port.unitMemberAdd(SCOPE, {
        departmentId: 'unit-1',
        actorId: 'actor-1',
        role: 'deputy',
        isPrimary: false,
      }),
    ).toBe(unit);
    expect(
      await port.unitMemberUpdate(SCOPE, {
        departmentId: 'unit-1',
        actorId: 'actor-1',
        isPrimary: true,
      }),
    ).toBe(unit);
    await port.unitMemberRemove(SCOPE, { departmentId: 'unit-1', actorId: 'actor-1' });
    expect(calls).toEqual([
      {
        orgId: ORG,
        departmentId: 'unit-1',
        body: { actorId: 'actor-1', role: 'deputy', isPrimary: false },
      },
      { orgId: ORG, departmentId: 'unit-1', actorId: 'actor-1', body: { isPrimary: true } },
      { orgId: ORG, departmentId: 'unit-1', actorId: 'actor-1' },
    ]);
  });

  test('setPrimary goes through DepartmentMembershipService', async () => {
    const { port, memberships } = harness();
    const result = await port.actorPrimaryUnitSet(SCOPE, {
      actorId: 'actor-1',
      departmentId: 'unit-1',
    });
    expect(result).toEqual({ actorId: 'actor-1', departmentId: 'unit-1' });
    expect(memberships.primaryCalls).toEqual([
      { orgId: ORG, actorId: 'actor-1', departmentId: 'unit-1' },
    ]);
  });
});

describe('OrgAdminPackPort people', () => {
  test('member list derives the role preset from capabilities', async () => {
    const rows: OrgMemberRow[] = [
      {
        userId: 'user-owner',
        login: 'owner',
        name: 'Owner',
        color: null,
        role: 'owner',
        capabilities: [...ROLE_PRESETS.owner],
        updatedAt: NOW,
      },
      {
        userId: 'user-custom',
        login: 'custom',
        name: 'Custom',
        color: null,
        role: 'custom',
        capabilities: ['org.read'],
        updatedAt: NOW,
      },
    ];
    const port = harness({
      useCases: useCases({
        people: {
          list: {
            execute: async (input: unknown) => {
              expect(input).toEqual({ orgId: ORG });
              return rows;
            },
          },
        },
      }),
    }).port;
    const listed = await port.memberList(SCOPE);
    expect(listed.map((row) => row.role)).toEqual(['owner', 'custom']);
  });

  test('member update maps role presets and audits the acting agent', async () => {
    const inputs: unknown[] = [];
    const port = harness({
      useCases: useCases({
        people: {
          update: {
            execute: async (input: unknown) => {
              inputs.push(input);
              return {
                userId: 'user-1',
                orgId: ORG,
                capabilities: [...ROLE_PRESETS.operator],
                updatedAt: NOW,
              };
            },
          },
        },
      }),
    }).port;
    const updated = await port.memberUpdate(SCOPE, { userId: 'user-1', role: 'operator' });
    expect(updated).toEqual({
      userId: 'user-1',
      role: 'operator',
      capabilities: [...ROLE_PRESETS.operator],
      updatedAt: NOW,
    });
    expect(inputs).toEqual([
      {
        orgId: ORG,
        userId: 'user-1',
        capabilities: [...ROLE_PRESETS.operator],
        actorAgentId: AGENT,
      },
    ]);
  });

  test('member update rejects both/neither and unknown capabilities', async () => {
    const port = harness().port;
    await expect(
      port.memberUpdate(SCOPE, { userId: 'user-1', role: 'owner', capabilities: ['org.read'] }),
    ).rejects.toThrow('exactly one of role or capabilities');
    await expect(port.memberUpdate(SCOPE, { userId: 'user-1' })).rejects.toThrow(
      'exactly one of role or capabilities',
    );
    await expect(
      port.memberUpdate(SCOPE, { userId: 'user-1', capabilities: ['not-a-capability'] }),
    ).rejects.toThrow('known capability names');
  });

  test('member remove refuses unconfirmed removes and audits the acting agent', async () => {
    const inputs: unknown[] = [];
    const port = harness({
      useCases: useCases({
        people: {
          remove: {
            execute: async (input: unknown) => {
              inputs.push(input);
            },
          },
        },
      }),
    }).port;
    await expect(port.memberRemove(SCOPE, { userId: 'user-1', confirm: false })).rejects.toThrow(
      'pass confirm=true',
    );
    await port.memberRemove(SCOPE, { userId: 'user-1', confirm: true });
    expect(inputs).toEqual([
      { orgId: ORG, userId: 'user-1', actorAgentId: AGENT, acknowledge: false },
    ]);
  });
});
