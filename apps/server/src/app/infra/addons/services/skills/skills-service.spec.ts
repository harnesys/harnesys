import { describe, expect, test } from 'bun:test';
import { MemoryActorStore } from '../../../../application/actors/actor-directory.fixture.ts';
import {
  MemoryThreadMembers,
  MemoryThreads,
  memoryThread,
} from '../../../../application/threads/thread.fakes.ts';

function seedAgent(
  members: MemoryThreadMembers,
  actors: MemoryActorStore,
  threadId: string,
  agentId: string,
): void {
  const now = new Date().toISOString();
  const actorId = `actor-${agentId}`;
  actors.rows.set(`org1:agent:${agentId}`, {
    id: actorId,
    orgId: 'org1',
    kind: 'agent',
    refId: agentId,
    displayName: agentId,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  });
  void members.ensure({
    orgId: 'org1',
    threadId,
    actorId,
    role: 'member',
    joinedAt: now,
  });
}

import { callCtx } from '../spec-fakes.ts';
import { stubEffectiveSkills, stubOrgSkills } from '../spec-fakes-reads.ts';
import { SkillsHostService } from './skills-service.ts';

const SKILL = { name: 'review', description: 'Review code', origin: { kind: 'org' } };

describe('skills service', () => {
  test('lists org skills when no threadId is given', async () => {
    const orgSkills = stubOrgSkills([SKILL]);
    const svc = new SkillsHostService(
      new MemoryThreads(),
      new MemoryThreadMembers(),
      new MemoryActorStore(),
      stubEffectiveSkills([]),
      orgSkills,
    );
    const spec = svc.methods[0];
    expect(spec?.name).toBe('skills.list');
    expect(spec?.permission).toBe('skills.read');
    await expect(spec?.handle(callCtx(), {})).resolves.toEqual({
      skills: [{ id: 'review', name: 'review', description: 'Review code', source: 'org' }],
    });
    expect(orgSkills.requests[0]).toEqual({ orgId: 'org1' });
  });

  test('uses the thread agent effective skills when threadId is given', async () => {
    const threads = new MemoryThreads();
    threads.seed(memoryThread({ id: 't1', orgId: 'org1' }));
    const members = new MemoryThreadMembers();
    const actors = new MemoryActorStore();
    seedAgent(members, actors, 't1', 'a1');
    const effective = stubEffectiveSkills([SKILL]);
    const svc = new SkillsHostService(threads, members, actors, effective, stubOrgSkills([]));
    await expect(svc.methods[0]?.handle(callCtx(), { threadId: 't1' })).resolves.toEqual({
      skills: [{ id: 'review', name: 'review', description: 'Review code', source: 'org' }],
    });
    expect(effective.requests[0]).toEqual({ orgId: 'org1', agentId: 'a1' });
  });

  test('maps an unknown thread to not_found and an agent-less thread to not_found', async () => {
    const threads = new MemoryThreads();
    const members = new MemoryThreadMembers();
    threads.seed(memoryThread({ id: 't2', orgId: 'org1' }));
    const svc = new SkillsHostService(
      threads,
      members,
      new MemoryActorStore(),
      stubEffectiveSkills([]),
      stubOrgSkills([]),
    );
    await expect(svc.methods[0]?.handle(callCtx(), { threadId: 'missing' })).rejects.toMatchObject({
      reason: 'not_found',
    });
    await expect(svc.methods[0]?.handle(callCtx(), { threadId: 't2' })).rejects.toMatchObject({
      reason: 'not_found',
    });
  });
});
