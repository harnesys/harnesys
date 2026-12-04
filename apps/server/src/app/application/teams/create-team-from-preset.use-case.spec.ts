import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import { BOARD_TEMPLATES, PresetRuleActionSchema } from '@harnesys/contracts';
import { PresetNotFoundException } from '../../domain/presets/preset.error.ts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import { agentDetail, CODER_BODY, TEAM_BODY } from './create-team-from-preset.fixtures.ts';
import {
  BODY,
  buildHarness,
  defaultCatalog,
  OPERATOR,
  ORG_ID,
  principalFor,
  VIEWER,
  withTeamBody,
} from './create-team-from-preset.harness.ts';

describe('CreateTeamFromPresetUseCase', () => {
  test('accepts assign_agent as a preset alias for stored teams', () => {
    expect(
      PresetRuleActionSchema.safeParse({ type: 'assign_agent', roleKey: 'coder' }).success,
    ).toBe(true);
  });

  test('creates agents and board with rules', async () => {
    const h = buildHarness();
    const response = await h.useCase.execute({
      orgId: ORG_ID,
      principal: OPERATOR,
      body: { ...BODY },
    });
    expect(response.agents).toHaveLength(3);
    const lead = response.agents.find((agent) => agent.name === 'Lead');
    const coder = response.agents.find((agent) => agent.name === 'Coder');
    const reviewer = response.agents.find((agent) => agent.name === 'Reviewer');
    if (!lead || !coder || !reviewer) {
      throw new Error('agents not created');
    }
    expect(lead.role).toBe('manager');
    expect(lead.config?.capabilitiesJson).toMatchObject({ manager: {} });
    expect(lead.config?.capabilitiesExplicit).toBe(true);
    expect(lead.budgetUsdDaily).toBe(5);
    expect(coder.modelId).toBe('model-b');
    expect(coder.budgetUsdDaily).toBe(10);
    expect(reviewer.budgetUsdDaily).toBe(5);
    const board = (await h.boards.listByOrg(ORG_ID))[0];
    if (!board) {
      throw new Error('board not created');
    }
    expect(response.boardId).toBe(board.id);
    expect(board.statuses).toHaveLength(BOARD_TEMPLATES.dev.statuses.length);
    const boardRules = h.boards.rules.get(response.boardId) ?? [];
    const coderActor = await h.actors.findByRef(ORG_ID, 'agent', coder.id);
    const reviewerActor = await h.actors.findByRef(ORG_ID, 'agent', reviewer.id);
    expect(boardRules).toHaveLength(2);
    expect(boardRules[0]).toMatchObject({
      trigger: { type: 'status_entered', statusKey: 'in_progress' },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: coderActor?.id } }],
      position: 0,
    });
    expect(boardRules[1]).toMatchObject({
      trigger: { type: 'status_entered', statusKey: 'in_review' },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: reviewerActor?.id } }],
      position: 1,
    });
  });

  test('rejects unknown model without creating anything', async () => {
    const h = buildHarness();
    const body = { ...BODY, models: { ...BODY.models, coder: 'missing-model' } };
    await expect(h.useCase.execute({ orgId: ORG_ID, principal: OPERATOR, body })).rejects.toThrow(
      TeamValidationException,
    );
    expect(h.agents.items.size).toBe(0);
    expect(h.boards.items.size).toBe(0);
  });

  test('rejects stub model', async () => {
    const h = buildHarness();
    const body = { ...BODY, models: { ...BODY.models, reviewer: 'stub' } };
    await expect(h.useCase.execute({ orgId: ORG_ID, principal: OPERATOR, body })).rejects.toThrow(
      TeamValidationException,
    );
    expect(h.agents.items.size).toBe(0);
  });

  test('creates model-less agent for role with requiresModel false', async () => {
    const catalog = defaultCatalog();
    withTeamBody(catalog, {
      ...TEAM_BODY,
      roles: TEAM_BODY.roles.map((role) =>
        role.roleKey === 'reviewer' ? { ...role, requiresModel: false } : role,
      ),
    });
    const h = buildHarness({ catalog });
    const response = await h.useCase.execute({
      orgId: ORG_ID,
      principal: OPERATOR,
      body: { ...BODY, models: { lead: 'model-a', coder: 'model-b' } },
    });
    const reviewer = response.agents.find((agent) => agent.name === 'Reviewer');
    expect(reviewer?.modelId).toBe('stub');
    expect(h.agents.items.size).toBe(3);
  });

  test('rolls back created agents and board when board creation fails', async () => {
    const h = buildHarness({ failBoardInsert: true });
    await expect(
      h.useCase.execute({ orgId: ORG_ID, principal: OPERATOR, body: { ...BODY } }),
    ).rejects.toThrow('board insert failed');
    expect(h.agents.items.size).toBe(0);
    expect(h.boards.items.size).toBe(0);
    expect(h.boards.rules.size).toBe(0);
    const agentActors = (await h.actors.listAll(ORG_ID)).filter((actor) => actor.kind === 'agent');
    expect(agentActors).toHaveLength(3);
    expect(agentActors.every((actor) => actor.status === 'departed')).toBe(true);
  });

  test('re-creating the same preset does not conflict on names', async () => {
    const h = buildHarness();
    await h.useCase.execute({ orgId: ORG_ID, principal: OPERATOR, body: { ...BODY } });
    const second = await h.useCase.execute({
      orgId: ORG_ID,
      principal: OPERATOR,
      body: { ...BODY },
    });
    expect(second.agents.map((agent) => agent.name)).toEqual(['Lead 2', 'Coder 2', 'Reviewer 2']);
    expect(await h.agents.list(ORG_ID)).toHaveLength(6);
  });

  test('rejects a preset that violates the role contract', async () => {
    const catalog = defaultCatalog();
    catalog.items.set(
      'harnesys/coder',
      agentDetail('harnesys/coder', { ...CODER_BODY, budget: { maxSteps: 999 } }),
    );
    const h = buildHarness({ catalog });
    await expect(
      h.useCase.execute({ orgId: ORG_ID, principal: OPERATOR, body: { ...BODY } }),
    ).rejects.toThrow(TeamValidationException);
    expect(h.agents.items.size).toBe(0);
    expect(h.boards.items.size).toBe(0);
  });

  test('rejects unknown team preset', async () => {
    const h = buildHarness();
    await expect(
      h.useCase.execute({
        orgId: ORG_ID,
        principal: OPERATOR,
        body: { ...BODY, presetId: 'local/nope' },
      }),
    ).rejects.toThrow(PresetNotFoundException);
  });

  test('rejects unknown agent preset reference', async () => {
    const catalog = defaultCatalog();
    withTeamBody(catalog, {
      ...TEAM_BODY,
      roles: TEAM_BODY.roles.map((role) =>
        role.roleKey === 'coder' ? { ...role, agentRef: 'local/ghost' } : role,
      ),
    });
    const h = buildHarness({ catalog });
    await expect(
      h.useCase.execute({ orgId: ORG_ID, principal: OPERATOR, body: { ...BODY } }),
    ).rejects.toThrow(/unknown agent preset local\/ghost for role coder/);
    expect(h.agents.items.size).toBe(0);
  });

  test('rejects a rule referencing an unknown role', async () => {
    const catalog = defaultCatalog();
    withTeamBody(catalog, {
      ...TEAM_BODY,
      board: {
        ...TEAM_BODY.board,
        rules: [
          {
            trigger: { type: 'status_entered', statusKey: 'in_progress' },
            conditions: [],
            actions: [{ type: 'assign_agent', roleKey: 'ghost' }],
            position: 0,
            enabled: true,
          },
        ],
      },
    });
    const h = buildHarness({ catalog });
    await expect(
      h.useCase.execute({ orgId: ORG_ID, principal: OPERATOR, body: { ...BODY } }),
    ).rejects.toThrow(TeamValidationException);
    expect(h.agents.items.size).toBe(0);
  });

  test('rejects a viewer before creating any agent or board', async () => {
    const h = buildHarness();
    await expect(
      h.useCase.execute({ orgId: ORG_ID, principal: VIEWER, body: { ...BODY } }),
    ).rejects.toThrow(ForbiddenException);
    expect(h.agents.items.size).toBe(0);
    expect(h.boards.items.size).toBe(0);
  });

  test('allows operator, admin and owner principals', async () => {
    for (const role of ['operator', 'admin', 'owner'] as const) {
      const h = buildHarness();
      const response = await h.useCase.execute({
        orgId: ORG_ID,
        principal: principalFor(role),
        body: { ...BODY },
      });
      expect(response.agents).toHaveLength(3);
    }
  });
});
