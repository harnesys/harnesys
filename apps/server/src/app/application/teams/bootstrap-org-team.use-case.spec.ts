import { describe, expect, test } from 'bun:test';
import type { TeamBootstrapBody } from '@harnesys/contracts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import { BOOTSTRAP_BODY, OWNER_ACTOR_ID, SOURCE_ID } from './bootstrap-org-team.fixtures.ts';
import { buildBootstrapHarness } from './bootstrap-org-team.harness.ts';

function bodyClone(): TeamBootstrapBody {
  return structuredClone(BOOTSTRAP_BODY);
}

function unitAt(body: TeamBootstrapBody, index: number) {
  const unit = body.units[index];
  if (unit === undefined) {
    throw new Error(`missing unit ${index}`);
  }
  return unit;
}

function agentAt(body: TeamBootstrapBody, index: number) {
  const agent = body.agents[index];
  if (agent === undefined) {
    throw new Error(`missing agent ${index}`);
  }
  return agent;
}

function policyStepAt(body: TeamBootstrapBody, policyIndex: number, stepIndex: number) {
  const policy = body.escalationPolicies[policyIndex];
  const step = policy?.steps[stepIndex];
  if (policy === undefined || step === undefined) {
    throw new Error(`missing policy step ${policyIndex}:${stepIndex}`);
  }
  return { policy, step };
}

describe('BootstrapOrgTeamUseCase', () => {
  test('creates units, agents with owner/sources/tools, board rules and unit policies', async () => {
    const h = buildBootstrapHarness();
    const result = await h.useCase.execute({ orgId: h.orgId, body: bodyClone() });

    expect(result.mode).toBe('applied');
    expect(result.teamName).toBe('Alpha');
    expect(result.units.map((unit) => unit.key)).toEqual(['platform', 'crawler']);
    expect(result.agents.map((agent) => agent.name)).toEqual(['Lead', 'Crawler']);
    expect(result.board.name).toBe('Crawler board');
    expect(result.policies).toHaveLength(1);
    expect(result.warnings).toEqual([]);

    const platform = h.departments.rows.find((unit) => unit.name === 'Platform');
    const crawler = h.departments.rows.find((unit) => unit.name === 'Crawler');
    expect(platform).toBeDefined();
    expect(crawler?.parentId).toBe(platform?.id);

    const lead = h.agents.items.get(result.agents[0]?.id ?? '');
    const crawlerAgent = h.agents.items.get(result.agents[1]?.id ?? '');
    expect(lead?.ownerActorId).toBe(OWNER_ACTOR_ID);
    expect(lead?.config.toolsJson).toEqual(['read_file', 'write_file']);
    expect(lead?.config.capabilitiesJson).toEqual({ issues: {} });
    expect(lead?.config.capabilitiesExplicit).toBe(true);
    expect(lead?.config.permissionsJson).toEqual({ 'fs.write': 'ask' });
    expect(lead?.config.budgetJson).toEqual({ maxSteps: 12 });
    expect(lead?.skills).toEqual(['planning']);
    expect(lead?.mcpServers).toEqual(['fs']);
    expect(crawlerAgent?.sharedSourceIds).toEqual([SOURCE_ID]);
    expect(crawlerAgent?.sourceLevels).toEqual({ [SOURCE_ID]: 'edit' });
    expect(crawlerAgent?.config.toolsJson).toEqual(['write_file']);
    expect(crawlerAgent?.config.capabilitiesExplicit).toBeUndefined();
    expect(crawlerAgent?.config.color).toBe('green');

    const memberships = h.memberships.rows;
    expect(
      memberships.find(
        (member) => member.actorId === result.agents[0]?.actorId && member.role === 'lead',
      ),
    ).toBeDefined();
    expect(
      memberships.find(
        (member) =>
          member.actorId === result.agents[1]?.actorId &&
          member.departmentId === crawler?.id &&
          member.role === 'member' &&
          member.isPrimary,
      ),
    ).toBeDefined();

    expect(h.boards.items.get(result.board.id)?.departmentId).toBe(crawler?.id);
    const rules = h.boards.rules.get(result.board.id) ?? [];
    expect(rules).toHaveLength(1);
    const crawlerActorId = result.agents[1]?.actorId;
    if (crawlerActorId === undefined) {
      throw new Error('crawler actor missing');
    }
    const assign = rules[0]?.actions[0];
    expect(assign).toEqual({
      type: 'assign',
      target: { kind: 'actor', actorId: crawlerActorId },
    });
    expect(h.policies.rows[0]?.departmentId).toBe(crawler?.id);
    expect(h.policies.rows[0]?.event).toBe('issue.unassigned');
    expect(h.runs.rows.size).toBe(1);
  });

  test('replays the same idempotency key without new writes', async () => {
    const h = buildBootstrapHarness();
    const first = await h.useCase.execute({ orgId: h.orgId, body: bodyClone() });
    const counts = {
      units: h.departments.rows.length,
      agents: h.agents.items.size,
      boards: h.boards.items.size,
      policies: h.policies.rows.length,
    };
    const second = await h.useCase.execute({ orgId: h.orgId, body: bodyClone() });
    expect(second.mode).toBe('replayed');
    expect(second).toEqual({ ...first, mode: 'replayed' });
    expect(second.teamName).toBe('Alpha');
    expect(second.units).toEqual(first.units);
    expect(second.agents).toEqual(first.agents);
    expect(second.board).toEqual(first.board);
    expect(second.policies).toEqual(first.policies);
    expect(second.createdAt).toBe(first.createdAt);
    expect({
      units: h.departments.rows.length,
      agents: h.agents.items.size,
      boards: h.boards.items.size,
      policies: h.policies.rows.length,
    }).toEqual(counts);
    expect(h.runs.rows.size).toBe(1);
  });

  test('rejects a policy set_status action that names a status missing from the bootstrap board', async () => {
    const body = bodyClone();
    policyStepAt(body, 0, 0).step.action = { kind: 'set_status', statusKey: 'ghost' };
    const h = buildBootstrapHarness();
    await expect(h.useCase.execute({ orgId: h.orgId, body })).rejects.toThrow(
      'policy "unassigned" sets unknown board status "ghost"; this bootstrap board defines statuses: todo, done',
    );
    expect(h.departments.rows).toEqual([]);
    expect(h.agents.items.size).toBe(0);
    expect(h.boards.items.size).toBe(0);
    expect(h.policies.rows).toEqual([]);
    expect(h.runs.rows.size).toBe(0);
  });

  test('accepts a policy set_status action that names a status of the bootstrap board', async () => {
    const body = bodyClone();
    policyStepAt(body, 0, 0).step.action = { kind: 'set_status', statusKey: 'done' };
    const h = buildBootstrapHarness();
    const result = await h.useCase.execute({ orgId: h.orgId, body });
    expect(result.mode).toBe('applied');
    expect(result.policies).toHaveLength(1);
    expect(h.policies.rows[0]?.steps[0]?.action).toEqual({
      kind: 'set_status',
      statusKey: 'done',
    });
  });

  test('rolls back every row and the claim marker when a later step fails', async () => {
    const h = buildBootstrapHarness();
    h.boards.failInsert = true;
    await expect(h.useCase.execute({ orgId: h.orgId, body: bodyClone() })).rejects.toThrow(
      'board insert failed',
    );
    expect(h.departments.rows).toEqual([]);
    expect(h.agents.items.size).toBe(0);
    expect(h.boards.items.size).toBe(0);
    expect(h.policies.rows).toEqual([]);
    expect(h.runs.rows.size).toBe(0);
    expect([...h.actors.rows.values()].filter((actor) => actor.kind === 'agent')).toEqual([]);
  });

  test('rejects duplicate and unknown keys, parents and rule references', async () => {
    const duplicateUnit = bodyClone();
    duplicateUnit.units.push({ ...unitAt(duplicateUnit, 0), name: 'Platform 2' });
    await expectInvalid(duplicateUnit);

    const unknownParent = bodyClone();
    unitAt(unknownParent, 0).parent = { kind: 'new', key: 'ghost' };
    await expectInvalid(unknownParent);

    const duplicateAgent = bodyClone();
    agentAt(duplicateAgent, 1).key = agentAt(duplicateAgent, 0).key;
    await expectInvalid(duplicateAgent);

    const duplicatePolicy = bodyClone();
    const policy = duplicatePolicy.escalationPolicies[0];
    if (policy === undefined) {
      throw new Error('missing policy');
    }
    duplicatePolicy.escalationPolicies.push({ ...policy, name: 'Second' });
    await expectInvalid(duplicatePolicy);

    const unknownRuleAgent = bodyClone();
    const rule = unknownRuleAgent.board.rules[0];
    if (rule === undefined || rule.actions[0]?.type !== 'assign_role') {
      throw new Error('missing rule');
    }
    rule.actions[0].roleKey = 'ghost';
    await expectInvalid(unknownRuleAgent);
  });

  test('rejects an unknown owner, source or model before any write', async () => {
    const unknownOwner = bodyClone();
    unknownOwner.defaultOwnerActorId = '33333333-3333-4333-8333-333333333333';
    const ownerHarness = buildBootstrapHarness();
    await expect(
      ownerHarness.useCase.execute({ orgId: ownerHarness.orgId, body: unknownOwner }),
    ).rejects.toThrow('not found');
    expect(ownerHarness.departments.rows).toEqual([]);

    const unknownSource = bodyClone();
    agentAt(unknownSource, 1).sharedSourceIds = ['ghost'];
    await expectInvalid(unknownSource);

    const unknownModel = bodyClone();
    agentAt(unknownModel, 0).modelId = 'missing';
    await expectInvalid(unknownModel);
  });
});

async function expectInvalid(body: TeamBootstrapBody): Promise<void> {
  const h = buildBootstrapHarness();
  await expect(h.useCase.execute({ orgId: h.orgId, body })).rejects.toThrow(
    TeamValidationException,
  );
  expect(h.departments.rows).toEqual([]);
  expect(h.agents.items.size).toBe(0);
  expect(h.runs.rows.size).toBe(0);
}
