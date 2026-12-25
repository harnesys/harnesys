import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import { DepartmentHasChildrenException } from '../../domain/department/department.error.ts';
import { CreateDepartmentUseCase } from './create-department.use-case.ts';
import { DeleteDepartmentUseCase } from './delete-department.use-case.ts';
import {
  membershipHarness,
  ORG_ID,
  principal,
  seedActor,
} from './department-membership.fixture.ts';
import { UpdateDepartmentUseCase } from './update-department.use-case.ts';

function build() {
  const env = membershipHarness();
  return {
    ...env,
    create: new CreateDepartmentUseCase(env.departments, env.memberships, env.service, env.actors),
    update: new UpdateDepartmentUseCase(env.departments, env.memberships, env.service, env.actors),
    remove: new DeleteDepartmentUseCase(env.departments),
  };
}

describe('department permissions', () => {
  test('viewer writes are rejected and member.manage is allowed', async () => {
    const env = build();
    await seedActor(env.actors, 'user', 'user-1', 'Anna');
    await expect(
      env.create.execute({
        principal: principal(['desk.read']),
        orgId: ORG_ID,
        body: { name: 'Engineering' },
      }),
    ).rejects.toThrow(ForbiddenException);

    const created = await env.create.execute({
      principal: principal(['desk.read', 'member.manage']),
      orgId: ORG_ID,
      body: { name: 'Engineering', kind: 'team', description: 'Core' },
    });
    expect(created).toMatchObject({ name: 'Engineering', kind: 'team', description: 'Core' });
  });
});

describe('department use cases', () => {
  test('creates a unit with a lead actor and lists members', async () => {
    const env = build();
    const lead = await seedActor(env.actors, 'user', 'user-1', 'Anna');
    const created = await env.create.execute({
      principal: principal(['desk.read', 'member.manage']),
      orgId: ORG_ID,
      body: { name: 'Engineering', leadActorId: lead.id },
    });
    expect(created.lead).toMatchObject({ id: lead.id, displayName: 'Anna' });
    expect(created.members).toEqual([expect.objectContaining({ role: 'lead', isPrimary: false })]);
  });

  test('refuses an unknown parent on create and update', async () => {
    const env = build();
    await expect(
      env.create.execute({
        principal: principal(['desk.read', 'member.manage']),
        orgId: ORG_ID,
        body: { name: 'Platform', parentId: '00000000-0000-4000-8000-000000000000' },
      }),
    ).rejects.toThrow('Unknown parent unit');
    const engineering = await env.create.execute({
      principal: principal(['desk.read', 'member.manage']),
      orgId: ORG_ID,
      body: { name: 'Engineering' },
    });
    await expect(
      env.update.execute({
        principal: principal(['desk.read', 'member.manage']),
        orgId: ORG_ID,
        departmentId: engineering.id,
        body: { parentId: '00000000-0000-4000-8000-000000000000' },
      }),
    ).rejects.toThrow('Unknown parent unit');
    expect((await env.departments.findById(ORG_ID, engineering.id))?.parentId).toBeNull();
  });

  test('updates the lead through the membership service', async () => {
    const env = build();
    const first = await seedActor(env.actors, 'user', 'user-1', 'Anna');
    const second = await seedActor(env.actors, 'user', 'user-2', 'Bob');
    const created = await env.create.execute({
      principal: principal(['desk.read', 'member.manage']),
      orgId: ORG_ID,
      body: { name: 'Engineering', leadActorId: first.id },
    });
    const updated = await env.update.execute({
      principal: principal(['desk.read', 'member.manage']),
      orgId: ORG_ID,
      departmentId: created.id,
      body: { leadActorId: second.id },
    });
    expect(updated.lead?.id).toBe(second.id);
    expect(updated.members.filter((member) => member.role === 'lead')).toHaveLength(1);
  });

  test('refuses to delete a unit with children and deletes leaves', async () => {
    const env = build();
    const parent = await env.create.execute({
      principal: principal(['desk.read', 'member.manage']),
      orgId: ORG_ID,
      body: { name: 'Engineering' },
    });
    const child = await env.create.execute({
      principal: principal(['desk.read', 'member.manage']),
      orgId: ORG_ID,
      body: { name: 'Platform', parentId: parent.id },
    });
    await expect(
      env.remove.execute({
        principal: principal(['desk.read', 'member.manage']),
        orgId: ORG_ID,
        departmentId: parent.id,
      }),
    ).rejects.toThrow(DepartmentHasChildrenException);
    await env.remove.execute({
      principal: principal(['desk.read', 'member.manage']),
      orgId: ORG_ID,
      departmentId: child.id,
    });
    expect(await env.departments.findById(ORG_ID, child.id)).toBeUndefined();
  });
});
