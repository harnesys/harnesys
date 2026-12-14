import { describe, expect, test } from 'bun:test';
import type { ActorStatus, BoardRuleInput, RuleAction } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { RuleValidationException } from '../../domain/issue/board.error.ts';
import type {
  BoardRuleRecord,
  BoardRuleWrite,
  IssueBoardRecord,
} from '../../domain/issue/board.ts';
import { SaveBoardRuleUseCase } from './save-board-rule.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function actor(id: string, kind: 'user' | 'agent', status: ActorStatus = 'active'): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: `${kind}-${id}`,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status,
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function board(): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
    ],
    rules: [],
  };
}

const ACTIVE_USER = actor('actor-user', 'user');
const DEPARTED_USER = actor('actor-departed', 'user', 'departed');
const ACTIVE_AGENT = actor('actor-agent', 'agent');
const UNITS: DepartmentRecord[] = [
  {
    id: 'unit-1',
    orgId: ORG,
    name: 'Unit',
    kind: 'team',
    description: '',
    parentId: null,
    createdAt: NOW,
    updatedAt: NOW,
  },
];

function build(
  writes: BoardRuleWrite[],
  knownAgentIds: string[] | null = null,
): SaveBoardRuleUseCase {
  const boards = {
    findById: async () => board(),
    saveRule: async (_orgId: string, _boardId: string, input: BoardRuleWrite) => {
      writes.push(input);
      return {
        rule: { id: 'rule-1', ...input, createdAt: NOW } as BoardRuleRecord,
        board: board(),
      };
    },
  };
  const actors = {
    findById: async (_orgId: string, actorId: string) =>
      [ACTIVE_USER, DEPARTED_USER, ACTIVE_AGENT].find((row) => row.id === actorId) ?? null,
    findByRef: async (_orgId: string, kind: string, refId: string) =>
      kind === 'user' && refId === 'user-1' ? ACTIVE_USER : null,
  };
  const agents = {
    findById: async (_orgId: string, agentId: string) =>
      knownAgentIds === null || knownAgentIds.includes(agentId)
        ? ({
            id: agentId,
            orgId: ORG,
            status: 'active',
          } as AgentRecord)
        : undefined,
  };
  const departments = {
    findById: async (_orgId: string, departmentId: string) =>
      UNITS.find((row) => row.id === departmentId),
  };
  const profiles = {
    findById: async (_orgId: string, profileId: string) =>
      profileId === 'profile-1' ? { id: profileId } : undefined,
  };
  return new SaveBoardRuleUseCase(
    boards as never,
    { findById: async () => undefined } as never,
    agents as never,
    actors as never,
    departments as never,
    profiles as never,
    { emit: () => {} } as never,
  );
}

function rule(actions: RuleAction[]): BoardRuleInput {
  return {
    trigger: { type: 'status_entered', statusKey: 'doing' },
    conditions: [],
    guards: [],
    actions,
    position: 0,
    enabled: true,
  };
}

describe('SaveBoardRuleUseCase target validation', () => {
  test('saves an active actor assignment and records the acting actor', async () => {
    const writes: BoardRuleWrite[] = [];
    await build(writes).execute({
      orgId: ORG,
      boardId: 'board-1',
      actorUserId: 'user-1',
      input: rule([{ type: 'assign', target: { kind: 'actor', actorId: ACTIVE_AGENT.id } }]),
    });
    expect(writes[0]?.createdByActorId).toBe(ACTIVE_USER.id);
  });

  test('rejects departed, inactive, unknown and non-actor assignment targets', async () => {
    const writes: BoardRuleWrite[] = [];
    const useCase = build(writes);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: rule([{ type: 'assign', target: { kind: 'actor', actorId: DEPARTED_USER.id } }]),
      }),
    ).rejects.toBeInstanceOf(RuleValidationException);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: rule([{ type: 'assign', target: { kind: 'actor', actorId: 'actor-missing' } }]),
      }),
    ).rejects.toBeInstanceOf(RuleValidationException);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: rule([
          { type: 'assign', target: { kind: 'department-lead', departmentId: 'unit-missing' } },
        ]),
      }),
    ).rejects.toBeInstanceOf(RuleValidationException);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: rule([
          {
            type: 'assign',
            target: { kind: 'actor', actorId: ACTIVE_USER.id },
            executionProfileId: 'profile-missing',
          },
        ]),
      }),
    ).rejects.toBeInstanceOf(RuleValidationException);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: {
          ...rule([{ type: 'assign', target: { kind: 'actor', actorId: ACTIVE_USER.id } }]),
          trigger: { type: 'run_settled' },
        } as BoardRuleInput,
      }),
    ).rejects.toThrow(/must list the settled outcomes/);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: {
          ...rule([{ type: 'assign', target: { kind: 'actor', actorId: ACTIVE_USER.id } }]),
          trigger: { type: 'run_settled', outcomes: [] },
        },
      }),
    ).rejects.toThrow(/must list the settled outcomes/);
  });

  test('accepts assign on run_settled when outcomes are listed', async () => {
    const writes: BoardRuleWrite[] = [];
    await build(writes).execute({
      orgId: ORG,
      boardId: 'board-1',
      input: {
        ...rule([{ type: 'assign', target: { kind: 'actor', actorId: ACTIVE_AGENT.id } }]),
        trigger: { type: 'run_settled', outcomes: ['completed'] },
      },
    });
    expect(writes).toHaveLength(1);
    expect(writes[0]?.trigger).toEqual({ type: 'run_settled', outcomes: ['completed'] });
  });

  test('accepts a run_settled statusKey that exists on the board and persists it', async () => {
    const writes: BoardRuleWrite[] = [];
    await build(writes).execute({
      orgId: ORG,
      boardId: 'board-1',
      input: {
        ...rule([{ type: 'assign', target: { kind: 'actor', actorId: ACTIVE_AGENT.id } }]),
        trigger: { type: 'run_settled', outcomes: ['completed'], statusKey: 'doing' },
      },
    });
    expect(writes[0]?.trigger).toEqual({
      type: 'run_settled',
      outcomes: ['completed'],
      statusKey: 'doing',
    });
  });

  test('rejects a run_settled statusKey that does not exist on the board', async () => {
    await expect(
      build([]).execute({
        orgId: ORG,
        boardId: 'board-1',
        input: {
          ...rule([{ type: 'assign', target: { kind: 'actor', actorId: ACTIVE_AGENT.id } }]),
          trigger: { type: 'run_settled', outcomes: ['completed'], statusKey: 'ghost' },
        },
      }),
    ).rejects.toThrow('unknown rule status: ghost');
  });

  test('redispatch is accepted only on run_settled triggers and validates its agent reference', async () => {
    const writes: BoardRuleWrite[] = [];
    const useCase = build(writes, []);
    await useCase.execute({
      orgId: ORG,
      boardId: 'board-1',
      input: {
        ...rule([{ type: 'redispatch' }]),
        trigger: { type: 'run_settled', outcomes: ['completed'] },
      },
    });
    expect(writes).toHaveLength(1);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: rule([{ type: 'redispatch' }]),
      }),
    ).rejects.toThrow(/only run on run_settled/);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: { ...rule([{ type: 'redispatch' }]), trigger: { type: 'issue_created' } },
      }),
    ).rejects.toThrow(/only run on run_settled/);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: {
          ...rule([{ type: 'redispatch', agentId: 'deadbeef-0000-4000-8000-00000000000a' }]),
          trigger: { type: 'run_settled', outcomes: ['completed'] },
        },
      }),
    ).rejects.toThrow('unknown rule agent: deadbeef-0000-4000-8000-00000000000a');
  });

  test('accepts notify targets including assignee and author, and rejects unknown units', async () => {
    const writes: BoardRuleWrite[] = [];
    const useCase = build(writes);
    await useCase.execute({
      orgId: ORG,
      boardId: 'board-1',
      input: rule([
        {
          type: 'notify',
          targets: [
            { targetKind: 'assignee' },
            { targetKind: 'author' },
            { targetKind: 'actor', actorId: ACTIVE_USER.id },
            { targetKind: 'department-lead', departmentId: 'unit-1' },
          ],
          text: 'heads up',
        },
      ]),
    });
    expect(writes).toHaveLength(1);
    await expect(
      useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        input: rule([
          {
            type: 'notify',
            targets: [{ targetKind: 'department-members', departmentId: 'unit-missing' }],
            text: 'heads up',
          },
        ]),
      }),
    ).rejects.toBeInstanceOf(RuleValidationException);
  });
});
