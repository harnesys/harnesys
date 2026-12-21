import { describe, expect, test } from 'bun:test';
import {
  type DecisionChoiceQuestion,
  DecisionNodeSchema,
  type DecisionQuestion,
  type DecisionQuestions,
  DecisionQuestionsSchema,
  type DecisionScoreQuestion,
  WORKFLOW_DECISION_MAX_QUESTIONS,
  WORKFLOW_DECISION_MAX_SCORE_LEVELS,
} from '@harnesys/contracts';
import type { ProviderPublic } from '@harnesys/studio-shared';
import { defaultWorkflowNode } from './workflow-catalog';
import {
  addDecisionChoiceOption,
  addDecisionImage,
  addDecisionQuestion,
  addDecisionScoreLevel,
  changeDecisionQuestionType,
  DECISION_QUESTION_TYPES,
  decisionImageError,
  decisionModelOptions,
  decisionModelOptionValue,
  decisionOptionKeyError,
  decisionQuestionIdError,
  decisionStateTextError,
  defaultDecisionQuestion,
  moveDecisionScoreLevel,
  ORG_DECISION_MODEL_VALUE,
  parseDecisionModelOptionValue,
  parseDecisionStateJson,
  removeDecisionChoiceOption,
  removeDecisionImage,
  removeDecisionQuestion,
  removeDecisionScoreLevel,
  renameDecisionChoiceOption,
  renameDecisionQuestion,
  updateDecisionBooleanCriterion,
  updateDecisionChoiceCriterion,
  updateDecisionQuestionInstructions,
  updateDecisionScoreLevel,
} from './workflow-decision';

function defaultDecision() {
  const node = defaultWorkflowNode('decision', 'decision');
  if (node.type !== 'decision') {
    throw new Error('expected a decision node');
  }
  return node;
}

function choiceOf(questions: DecisionQuestions, id: string): DecisionChoiceQuestion {
  const question: DecisionQuestion | undefined = questions[id];
  if (question === undefined || question.type !== 'choice') {
    throw new Error(`expected choice question ${id}`);
  }
  return question;
}

function scoreOf(questions: DecisionQuestions, id: string): DecisionScoreQuestion {
  const question: DecisionQuestion | undefined = questions[id];
  if (question === undefined || question.type !== 'score') {
    throw new Error(`expected score question ${id}`);
  }
  return question;
}

describe('decision node helpers', () => {
  test('default question for every type satisfies the contract', () => {
    const decision = defaultDecision();
    expect(DecisionNodeSchema.safeParse(decision).success).toBe(true);
    expect(decision.state).toEqual({ text: '{{ inputs }}' });
    expect(decision.questions.classification).toMatchObject({ type: 'choice' });
    for (const type of DECISION_QUESTION_TYPES) {
      const question = defaultDecisionQuestion(type);
      const parsed = DecisionQuestionsSchema.safeParse({ question });
      expect(parsed.success ? null : parsed.error.message).toBeNull();
      const added = addDecisionQuestion(decision.questions, type);
      const addedParsed = DecisionQuestionsSchema.safeParse(added);
      expect(addedParsed.success ? null : addedParsed.error.message).toBeNull();
    }
  });

  test('renames question ids preserving order and rejecting conflicts', () => {
    const base = defaultDecision().questions;
    expect(decisionQuestionIdError('', base)).not.toBeNull();
    expect(decisionQuestionIdError('1bad', base)).not.toBeNull();
    expect(decisionQuestionIdError('classification', base, 'classification')).toBeNull();
    const renamed = renameDecisionQuestion(base, 'classification', 'kind');
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) {
      return;
    }
    expect(Object.keys(renamed.questions)).toEqual(['kind']);
    const withSecond = addDecisionQuestion(renamed.questions, 'boolean');
    const secondId = Object.keys(withSecond).find((id) => id !== 'kind') as string;
    expect(renameDecisionQuestion(withSecond, 'kind', secondId).ok).toBe(false);
    expect(renameDecisionQuestion(withSecond, 'kind', 'bad id').ok).toBe(false);
    expect(Object.keys(withSecond)).toHaveLength(2);
  });

  test('adds and removes questions within contract bounds', () => {
    let questions = defaultDecision().questions;
    while (Object.keys(questions).length < WORKFLOW_DECISION_MAX_QUESTIONS) {
      questions = addDecisionQuestion(questions, 'boolean');
    }
    expect(Object.keys(questions)).toHaveLength(WORKFLOW_DECISION_MAX_QUESTIONS);
    expect(Object.keys(addDecisionQuestion(questions))).toHaveLength(
      WORKFLOW_DECISION_MAX_QUESTIONS,
    );
    for (const id of Object.keys(questions).slice(1)) {
      questions = removeDecisionQuestion(questions, id);
    }
    expect(Object.keys(questions)).toHaveLength(1);
    const lastId = Object.keys(questions)[0] as string;
    expect(removeDecisionQuestion(questions, lastId)).toEqual(questions);
  });

  test('changing question type preserves instructions and valid shape', () => {
    const node = defaultDecision();
    const choice = choiceOf(node.questions, 'classification');
    expect(changeDecisionQuestionType(node.questions, 'classification', 'choice')).toEqual(
      node.questions,
    );
    for (const type of DECISION_QUESTION_TYPES) {
      const converted = changeDecisionQuestionType(node.questions, 'classification', type);
      expect(converted.classification?.instructions).toBe(choice.instructions);
      const parsed = DecisionQuestionsSchema.safeParse(converted);
      expect(parsed.success ? null : parsed.error.message).toBeNull();
    }
    const updated = updateDecisionQuestionInstructions(
      node.questions,
      'classification',
      'New {{ inputs.text }}',
    );
    expect(updated.classification?.instructions).toBe('New {{ inputs.text }}');
  });

  test('boolean criteria can be empty, partial or omitted', () => {
    const base = addDecisionQuestion(defaultDecision().questions, 'boolean');
    const id = Object.keys(base).find((key) => key !== 'classification') as string;
    let questions = updateDecisionBooleanCriterion(base, id, 'true', 'Yes means ready');
    expect(questions[id]).toMatchObject({ criteria: { true: 'Yes means ready' } });
    questions = updateDecisionBooleanCriterion(questions, id, 'false', 'No means blocked');
    expect(questions[id]).toMatchObject({
      criteria: { true: 'Yes means ready', false: 'No means blocked' },
    });
    questions = updateDecisionBooleanCriterion(questions, id, 'true', '');
    expect(questions[id]).toMatchObject({ criteria: { false: 'No means blocked' } });
    questions = updateDecisionBooleanCriterion(questions, id, 'false', '   ');
    expect(questions[id]).not.toHaveProperty('criteria');
    expect(DecisionQuestionsSchema.safeParse(questions).success).toBe(true);
  });

  test('choice options support rename, duplicate protection, add and remove', () => {
    const node = defaultDecision();
    expect(choiceOf(node.questions, 'classification').criteria).toEqual({
      a: 'Option A',
      b: 'Option B',
    });
    expect(decisionOptionKeyError('a', { a: 'x' }, 'a')).toBeNull();
    expect(decisionOptionKeyError('a', { a: 'x' })).not.toBeNull();
    expect(decisionOptionKeyError('bad key', { a: 'x' })).not.toBeNull();
    const renamed = renameDecisionChoiceOption(node.questions, 'classification', 'a', 'alpha');
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) {
      return;
    }
    expect(Object.keys(choiceOf(renamed.questions, 'classification').criteria)).toEqual([
      'alpha',
      'b',
    ]);
    expect(renameDecisionChoiceOption(renamed.questions, 'classification', 'alpha', 'b').ok).toBe(
      false,
    );
    let questions = updateDecisionChoiceCriterion(
      renamed.questions,
      'classification',
      'alpha',
      'First option',
    );
    questions = addDecisionChoiceOption(questions, 'classification');
    const entries = Object.entries(choiceOf(questions, 'classification').criteria);
    expect(entries).toHaveLength(3);
    expect(entries[0]?.[1]).toBe('First option');
    questions = removeDecisionChoiceOption(questions, 'classification', entries[0]?.[0] as string);
    questions = removeDecisionChoiceOption(questions, 'classification', entries[1]?.[0] as string);
    const remaining = Object.keys(choiceOf(questions, 'classification').criteria);
    expect(remaining).toHaveLength(1);
    questions = removeDecisionChoiceOption(questions, 'classification', remaining[0] as string);
    expect(Object.keys(choiceOf(questions, 'classification').criteria)).toHaveLength(1);
    expect(DecisionQuestionsSchema.safeParse(questions).success).toBe(true);
  });

  test('score levels keep order with add, move, edit and remove bounds', () => {
    const base = addDecisionQuestion(defaultDecision().questions, 'score');
    const id = Object.keys(base).find((key) => key !== 'classification') as string;
    let questions = updateDecisionScoreLevel(base, id, 0, 'Very low');
    questions = addDecisionScoreLevel(questions, id);
    questions = updateDecisionScoreLevel(questions, id, 2, 'High');
    expect(scoreOf(questions, id).criteria).toEqual(['Very low', 'High', 'High']);
    questions = moveDecisionScoreLevel(questions, id, 2, -1);
    expect(scoreOf(questions, id).criteria).toEqual(['Very low', 'High', 'High']);
    questions = updateDecisionScoreLevel(questions, id, 1, 'Medium');
    questions = moveDecisionScoreLevel(questions, id, 1, -1);
    expect(scoreOf(questions, id).criteria).toEqual(['Medium', 'Very low', 'High']);
    questions = moveDecisionScoreLevel(questions, id, 0, -1);
    expect(scoreOf(questions, id).criteria).toEqual(['Medium', 'Very low', 'High']);
    questions = removeDecisionScoreLevel(questions, id, 2);
    expect(scoreOf(questions, id).criteria).toEqual(['Medium', 'Very low']);
    questions = removeDecisionScoreLevel(questions, id, 1);
    questions = removeDecisionScoreLevel(questions, id, 0);
    expect(scoreOf(questions, id).criteria).toEqual(['Medium']);
    while (scoreOf(questions, id).criteria.length < WORKFLOW_DECISION_MAX_SCORE_LEVELS) {
      questions = addDecisionScoreLevel(questions, id);
    }
    expect(scoreOf(questions, id).criteria).toHaveLength(WORKFLOW_DECISION_MAX_SCORE_LEVELS);
    expect(scoreOf(addDecisionScoreLevel(questions, id), id).criteria).toHaveLength(
      WORKFLOW_DECISION_MAX_SCORE_LEVELS,
    );
    expect(DecisionQuestionsSchema.safeParse(questions).success).toBe(true);
  });

  test('parses text and JSON state and rejects empty values', () => {
    expect(decisionStateTextError('   ')).not.toBeNull();
    expect(decisionStateTextError('{{ inputs }}')).toBeNull();
    const parsed = parseDecisionStateJson('{"text":"{{ inputs }}"}');
    expect(parsed).toEqual({ ok: true, value: { text: '{{ inputs }}' } });
    const emptyObject = parseDecisionStateJson('{}');
    expect(emptyObject.ok).toBe(false);
    expect(parseDecisionStateJson('not json').ok).toBe(false);
    expect(parseDecisionStateJson('[]').ok).toBe(false);
    expect(parseDecisionStateJson('"text"').ok).toBe(false);
  });

  test('image helpers validate data URLs and templates and enforce bounds', () => {
    expect(decisionImageError('{{ inputs.image }}')).toBeNull();
    expect(decisionImageError('data:image/png;base64,AAAA')).toBeNull();
    expect(decisionImageError('https://example.test/image.png')).not.toBeNull();
    expect(decisionImageError('')).not.toBeNull();
    let images = addDecisionImage(undefined);
    expect(images).toEqual(['{{ inputs.image }}']);
    images = removeDecisionImage(images, 0);
    expect(images).toEqual([]);
    for (let index = 0; index < 20; index += 1) {
      images = addDecisionImage(images);
    }
    expect(images).toHaveLength(16);
  });

  test('decision model options only include kind=decision providers', () => {
    const providers: ProviderPublic[] = [
      {
        id: 'p1',
        name: 'openrouter',
        driver: 'openrouter',
        enabled: true,
        hasKey: true,
        models: [
          {
            id: 'm1',
            name: 'claude',
            kind: 'decision',
            metadata: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            missing: [],
            verified: true,
            efforts: [],
          },
          {
            id: 'm2',
            name: 'chat',
            kind: 'chat',
            metadata: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            missing: [],
            verified: true,
            efforts: [],
          },
        ],
      },
      {
        id: 'p2',
        name: 'local',
        driver: 'ollama',
        enabled: false,
        hasKey: false,
        models: [
          {
            id: 'm3',
            name: 'qwen',
            kind: 'decision',
            metadata: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            missing: [],
            verified: true,
            efforts: [],
          },
        ],
      },
    ];
    const options = decisionModelOptions(providers);
    expect(options.map((option) => option.label)).toEqual(['openrouter / claude', 'local / qwen']);
    expect(options[0]?.enabled).toBe(true);
    expect(options[1]?.enabled).toBe(false);
    expect(
      parseDecisionModelOptionValue(
        decisionModelOptionValue({ provider: 'openrouter', model: 'claude' }),
      ),
    ).toEqual({ provider: 'openrouter', model: 'claude' });
    expect(parseDecisionModelOptionValue(ORG_DECISION_MODEL_VALUE)).toBeNull();
    expect(parseDecisionModelOptionValue('{"provider":"","model":"x"}')).toBeNull();
  });
});
