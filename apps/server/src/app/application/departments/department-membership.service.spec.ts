import { describe, expect, test } from 'bun:test';
import { DepartmentHasChildrenException } from '../../domain/department/department.error.ts';
import { DeleteDepartmentUseCase } from './delete-department.use-case.ts';
import {
  departmentRecord,
  memberRecord,
  membershipHarness,
  ORG_ID,
  principal,
  seedActor,
} from './department-membership.fixture.ts';

describe('DepartmentMembershipService', () => {
  test('a lead change demotes the old lead in one transition', async () => {
    const env = membershipHarness();
    const first = await seedActor(env.actors, 'user', 'user-1', 'Anna');
    const second = await seedActor(env.actors, 'user', 'user-2', 'Bob');
    await env.departments.insert(departmentRecord('dep-1', 'Engineering'));

    await env.service.setLead(ORG_ID, 'dep-1', first.id);
    await env.service.setLead(ORG_ID, 'dep-1', second.id);

    const leads = env.memberships.rows.filter((row) => row.role === 'lead');
    expect(leads).toEqual([expect.objectContaining({ departmentId: 'dep-1', actorId: second.id })]);
    expect(env.memberships.rows.find((row) => row.actorId === first.id)?.role).toBe('member');
  });

  test('clearing the lead demotes the old lead to member and keeps primary', async () => {
    const env = membershipHarness();
    const lead = await seedActor(env.actors, 'user', 'user-1', 'Anna');
    await env.departments.insert(departmentRecord('dep-1', 'Engineering'));
    await env.memberships.upsert(memberRecord('dep-1', lead.id, 'lead', true));

    await env.service.setLead(ORG_ID, 'dep-1', null);

    expect(env.memberships.rows).toEqual([
      expect.objectContaining({ actorId: lead.id, role: 'member', isPrimary: true }),
    ]);
    expect(env.notifications.appended).toHaveLength(1);
  });

  test('removing a lead promotes the earliest joined active deputy', async () => {
    const env = membershipHarness();
    const lead = await seedActor(env.actors, 'user', 'user-1', 'Anna');
    const later = await seedActor(env.actors, 'user', 'user-2', 'Bob');
    const earlier = await seedActor(env.actors, 'user', 'user-3', 'Cara');
    await env.departments.insert(departmentRecord('dep-1', 'Engineering'));
    await env.memberships.upsert(memberRecord('dep-1', lead.id, 'lead', false));
    await env.memberships.upsert(
      memberRecord('dep-1', later.id, 'deputy', false, '2026-01-02T00:00:00.000Z'),
    );
    await env.memberships.upsert(
      memberRecord('dep-1', earlier.id, 'deputy', false, '2026-01-01T00:00:00.000Z'),
    );

    await env.service.remove({ orgId: ORG_ID, departmentId: 'dep-1', actorId: lead.id });

    expect(env.memberships.rows.find((row) => row.role === 'lead')?.actorId).toBe(earlier.id);
    expect(env.notifications.appended).toEqual([]);
  });

  test('an actor has at most one primary unit', async () => {
    const env = membershipHarness();
    const actor = await seedActor(env.actors, 'user', 'user-1', 'Anna');
    await env.departments.insert(departmentRecord('dep-1', 'Engineering'));
    await env.departments.insert(departmentRecord('dep-2', 'Platform'));

    await env.service.add({
      orgId: ORG_ID,
      departmentId: 'dep-1',
      actorId: actor.id,
      role: 'member',
      isPrimary: true,
    });
    await env.service.setPrimary({
      orgId: ORG_ID,
      actorId: actor.id,
      departmentId: 'dep-2',
    });

    const primaries = env.memberships.rows.filter((row) => row.isPrimary);
    expect(primaries).toEqual([
      expect.objectContaining({ departmentId: 'dep-2', actorId: actor.id }),
    ]);
  });

  test('departure removes every membership, repairs leads, and notifies leaderless units', async () => {
    const env = membershipHarness();
    const lead = await seedActor(env.actors, 'user', 'user-1', 'Anna');
    await env.departments.insert(departmentRecord('dep-1', 'Engineering'));
    await env.departments.insert(departmentRecord('dep-2', 'Platform'));
    await env.memberships.upsert(memberRecord('dep-1', lead.id, 'lead', true));
    await env.memberships.upsert(memberRecord('dep-2', lead.id, 'member', false));

    await env.service.removeActor(ORG_ID, lead.id);

    expect(env.memberships.rows.filter((row) => row.actorId === lead.id)).toEqual([]);
    expect(env.notifications.appended).toHaveLength(1);
    expect(env.notifications.appended[0]?.kind).toBe('structure');
    expect(env.notifications.appended[0]?.sourceKind).toBe('unit');
    expect(env.notifications.appended[0]?.text).toContain('Engineering');
  });

  test('a unit with children cannot be deleted while a leaf can', async () => {
    const env = membershipHarness();
    await env.departments.insert(departmentRecord('dep-1', 'Engineering'));
    await env.departments.insert(departmentRecord('dep-2', 'Platform', 'dep-1'));
    const remove = new DeleteDepartmentUseCase(env.departments);

    await expect(
      remove.execute({
        principal: principal(['desk.read', 'member.manage']),
        orgId: ORG_ID,
        departmentId: 'dep-1',
      }),
    ).rejects.toThrow(DepartmentHasChildrenException);

    await remove.execute({
      principal: principal(['desk.read', 'member.manage']),
      orgId: ORG_ID,
      departmentId: 'dep-2',
    });
    expect(await env.departments.findById(ORG_ID, 'dep-2')).toBeUndefined();
  });
});
