import { describe, expect, test } from 'bun:test';
import {
  type BoardRuleInput,
  BoardTransferBoardSchema,
  PresetRuleActionSchema,
} from '@harnesys/contracts';
import { collectBoardRuleReferenceIds, remapBoardRules } from './board-transfer-mapper.ts';

const STATUS = 'todo';

function boardRule(): BoardRuleInput {
  return {
    trigger: {
      type: 'script_settled',
      step: 'lint',
      outcomes: ['completed', 'failed'],
      statusKey: STATUS,
      verdicts: ['approved'],
    },
    conditions: [],
    guards: [],
    actions: [
      {
        type: 'run_script',
        step: 'lint',
        script: { command: 'bun test', shell: 'bash', timeoutS: 30 },
        verdicts: ['approved'],
        phase: 'effect',
        comment: 'on_failure',
      },
    ],
    position: 0,
    enabled: true,
  };
}

describe('board transfer mapping for script rules', () => {
  test('a run_script action references no remappable ids and survives remapping intact', () => {
    const rules = [boardRule()];
    const refs = collectBoardRuleReferenceIds(rules);
    expect(refs).toEqual({
      actors: [],
      agents: [],
      labels: [],
      departments: [],
      executionProfiles: [],
    });
    const remapped = remapBoardRules({
      rules,
      references: {
        actors: [],
        agents: [],
        labels: [],
        departments: [],
        executionProfiles: [],
      },
      mapping: {
        actors: {},
        agents: {},
        labels: {},
        departments: {},
        executionProfiles: {},
      },
      labelIds: new Map(),
    });
    expect(remapped).toEqual(rules);
  });

  test('board transfer schema preserves script_settled triggers and run_script actions', () => {
    const definition = {
      name: 'Board',
      maxRunsPerStatus: 10,
      maxConcurrentRuns: null,
      statuses: [
        { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
        { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
      ],
      rules: [boardRule()],
      references: {
        actors: [],
        agents: [],
        labels: [],
        departments: [],
        executionProfiles: [],
      },
    } as const;
    const parsed = BoardTransferBoardSchema.parse(definition);
    expect(parsed.rules).toEqual([boardRule()]);
  });

  test('team preset actions explicitly reject run_script', () => {
    expect(
      PresetRuleActionSchema.safeParse({
        type: 'run_script',
        step: 'lint',
        script: { command: 'bun test' },
      }).success,
    ).toBe(false);
  });
});
