import { describe, expect, test } from 'bun:test';
import type { BoardRuleInput, RuleAction } from '@harnesys/contracts';
import type {
  BoardRuleRecord,
  BoardRuleWrite,
  IssueBoardRecord,
} from '../../domain/issue/board.ts';
import { SaveBoardRuleUseCase } from './save-board-rule.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const ACTIVE_AGENT = {
  id: 'actor-agent',
  orgId: ORG,
  kind: 'agent' as const,
  refId: 'agent-actor-agent',
  displayName: 'Agent',
  handle: null,
  avatar: null,
  color: null,
  status: 'active' as const,
  listed: true,
  createdAt: NOW,
  updatedAt: NOW,
};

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

function build(writes: BoardRuleWrite[]): SaveBoardRuleUseCase {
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
      actorId === ACTIVE_AGENT.id ? ACTIVE_AGENT : null,
    findByRef: async () => null,
  };
  const agents = { findById: async () => undefined };
  const departments = { findById: async () => undefined };
  const profiles = { findById: async () => undefined };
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

describe('SaveBoardRuleUseCase script steps', () => {
  test('accepts a script_settled trigger with a valid statusKey and a single run_script step', async () => {
    const writes: BoardRuleWrite[] = [];
    const script = { command: 'echo ok', shell: 'bash' as const, timeoutS: 30 };
    await build(writes).execute({
      orgId: ORG,
      boardId: 'board-1',
      input: {
        ...rule([
          {
            type: 'run_script',
            step: 'lint',
            script,
            phase: 'gate',
            comment: 'always',
          },
        ]),
        trigger: {
          type: 'script_settled',
          step: 'lint',
          outcomes: ['completed'],
          statusKey: 'doing',
        },
      },
    });
    expect(writes).toHaveLength(1);
    expect(writes[0]?.trigger).toEqual({
      type: 'script_settled',
      step: 'lint',
      outcomes: ['completed'],
      statusKey: 'doing',
    });
  });

  test('rejects a script_settled statusKey that does not exist on the board', async () => {
    await expect(
      build([]).execute({
        orgId: ORG,
        boardId: 'board-1',
        input: {
          ...rule([{ type: 'assign', target: { kind: 'actor', actorId: ACTIVE_AGENT.id } }]),
          trigger: {
            type: 'script_settled',
            step: 'lint',
            outcomes: ['completed'],
            statusKey: 'ghost',
          },
        },
      }),
    ).rejects.toThrow('unknown rule status: ghost');
  });

  test('rejects duplicate run_script steps within one rule', async () => {
    const script = { command: 'echo ok', shell: 'bash' as const, timeoutS: 30 };
    await expect(
      build([]).execute({
        orgId: ORG,
        boardId: 'board-1',
        input: rule([
          { type: 'run_script', step: 'lint', script, phase: 'gate', comment: 'always' },
          { type: 'run_script', step: 'lint', script, phase: 'effect', comment: 'never' },
        ]),
      }),
    ).rejects.toThrow(/run_script step "lint" more than once/);
  });

  test('redispatch is still rejected on script_settled triggers', async () => {
    await expect(
      build([]).execute({
        orgId: ORG,
        boardId: 'board-1',
        input: {
          ...rule([{ type: 'redispatch' }]),
          trigger: { type: 'script_settled', step: 'lint', outcomes: ['completed'] },
        },
      }),
    ).rejects.toThrow(/only run on run_settled/);
  });
});
