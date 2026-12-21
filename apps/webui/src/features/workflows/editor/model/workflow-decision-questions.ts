import {
  type DecisionChoiceCriteria,
  DecisionChoiceOptionKeySchema,
  type DecisionNode,
  type DecisionQuestion,
  DecisionQuestionIdSchema,
  type DecisionQuestions,
  WORKFLOW_DECISION_MAX_CHOICE_OPTIONS,
  WORKFLOW_DECISION_MAX_CRITERION_LENGTH,
  WORKFLOW_DECISION_MAX_INSTRUCTIONS_LENGTH,
  WORKFLOW_DECISION_MAX_QUESTIONS,
  WORKFLOW_DECISION_MAX_SCORE_LEVELS,
} from '@harnesys/contracts';

export type DecisionQuestionType = 'boolean' | 'choice' | 'score' | 'box';

export const DECISION_QUESTION_TYPES: readonly DecisionQuestionType[] = [
  'boolean',
  'choice',
  'score',
  'box',
];

export type DecisionQuestionsResult =
  | { ok: true; questions: DecisionQuestions }
  | { ok: false; error: string };

export function decisionHasBoxQuestion(questions: DecisionQuestions): boolean {
  return Object.values(questions).some((question) => question.type === 'box');
}

export function decisionQuestionIdError(
  id: string,
  questions: DecisionQuestions,
  currentId?: string,
): string | null {
  const parsed = DecisionQuestionIdSchema.safeParse(id);
  if (!parsed.success) {
    return 'Question id must start with a letter and contain letters, digits, _ or - (max 64).';
  }
  if (id !== currentId && Object.hasOwn(questions, id)) {
    return `Question id "${id}" is already used.`;
  }
  return null;
}

export function decisionOptionKeyError(
  key: string,
  criteria: DecisionChoiceCriteria,
  currentKey?: string,
): string | null {
  const parsed = DecisionChoiceOptionKeySchema.safeParse(key);
  if (!parsed.success) {
    return 'Option key must start with a letter or digit and contain letters, digits, _, . or - (max 64).';
  }
  if (key !== currentKey && Object.hasOwn(criteria, key)) {
    return `Option key "${key}" is already used.`;
  }
  return null;
}

export function nextDecisionQuestionId(questions: DecisionQuestions): string {
  let index = Object.keys(questions).length + 1;
  while (Object.hasOwn(questions, `question-${index}`)) {
    index += 1;
  }
  return `question-${index}`;
}

export function nextDecisionChoiceOptionKey(criteria: DecisionChoiceCriteria): string {
  let index = Object.keys(criteria).length + 1;
  while (Object.hasOwn(criteria, `option-${index}`)) {
    index += 1;
  }
  return `option-${index}`;
}

export function defaultDecisionQuestion(type: DecisionQuestionType): DecisionQuestion {
  switch (type) {
    case 'boolean':
      return { type: 'boolean', instructions: 'Decide whether the condition holds.' };
    case 'choice':
      return {
        type: 'choice',
        instructions: 'Choose the best option.',
        criteria: { a: 'First option', b: 'Second option' },
      };
    case 'score':
      return {
        type: 'score',
        instructions: 'Score the input.',
        criteria: ['Low', 'High'],
      };
    case 'box':
      return { type: 'box', instructions: 'Locate the region in the image.' };
  }
}

export function validDecisionCriterion(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= WORKFLOW_DECISION_MAX_CRITERION_LENGTH;
}

export function criteriaFromBooleanQuestion(
  criteria: { true?: string; false?: string } | undefined,
): { true?: string; false?: string } {
  const next: { true?: string; false?: string } = {};
  if (criteria?.true !== undefined && validDecisionCriterion(criteria.true)) {
    next.true = criteria.true;
  }
  if (criteria?.false !== undefined && validDecisionCriterion(criteria.false)) {
    next.false = criteria.false;
  }
  return next;
}

export function criteriaFromChoiceQuestion(criteria: DecisionChoiceCriteria): string[] {
  return Object.values(criteria)
    .filter(validDecisionCriterion)
    .slice(0, WORKFLOW_DECISION_MAX_SCORE_LEVELS);
}

export function criteriaFromScoreQuestion(criteria: readonly string[]): DecisionChoiceCriteria {
  const values = criteria
    .filter(validDecisionCriterion)
    .slice(0, WORKFLOW_DECISION_MAX_CHOICE_OPTIONS);
  if (values.length === 0) {
    return { a: 'First option', b: 'Second option' };
  }
  if (values.length === 1) {
    return { a: values[0] as string };
  }
  return Object.fromEntries(
    values.map((description, index) => [`option-${index + 1}`, description]),
  );
}

export function defaultDecisionQuestionWithInstructions(
  type: 'choice' | 'score',
  instructions: string,
): DecisionQuestion {
  const defaults = defaultDecisionQuestion(type);
  return { ...defaults, instructions };
}

export function convertDecisionQuestion(
  question: DecisionQuestion,
  type: DecisionQuestionType,
): DecisionQuestion {
  if (question.type === type) {
    return question;
  }
  const instructions = question.instructions;
  switch (type) {
    case 'boolean':
      return { type: 'boolean', instructions };
    case 'choice': {
      if (question.type === 'boolean') {
        const preserved = criteriaFromBooleanQuestion(question.criteria);
        if (preserved.true !== undefined || preserved.false !== undefined) {
          return { type: 'choice', instructions, criteria: preserved };
        }
      }
      if (question.type === 'score') {
        return {
          type: 'choice',
          instructions,
          criteria: criteriaFromScoreQuestion(question.criteria),
        };
      }
      return defaultDecisionQuestionWithInstructions('choice', instructions);
    }
    case 'score': {
      if (question.type === 'choice') {
        const levels = criteriaFromChoiceQuestion(question.criteria);
        if (levels.length > 0) {
          return { type: 'score', instructions, criteria: levels };
        }
      }
      return defaultDecisionQuestionWithInstructions('score', instructions);
    }
    case 'box':
      return { type: 'box', instructions };
  }
}

export function updateDecisionQuestion(
  questions: DecisionQuestions,
  id: string,
  update: (question: DecisionQuestion) => DecisionQuestion,
): DecisionQuestions {
  const current = questions[id];
  if (current === undefined) {
    return questions;
  }
  return { ...questions, [id]: update(current) };
}

export function changeDecisionQuestionType(
  questions: DecisionQuestions,
  id: string,
  type: DecisionQuestionType,
): DecisionQuestions {
  return updateDecisionQuestion(questions, id, (question) =>
    convertDecisionQuestion(question, type),
  );
}

export function addDecisionQuestion(
  questions: DecisionQuestions,
  type: DecisionQuestionType = 'choice',
): DecisionQuestions {
  if (Object.keys(questions).length >= WORKFLOW_DECISION_MAX_QUESTIONS) {
    return questions;
  }
  const id = nextDecisionQuestionId(questions);
  return { ...questions, [id]: defaultDecisionQuestion(type) };
}

export function removeDecisionQuestion(
  questions: DecisionQuestions,
  id: string,
): DecisionQuestions {
  if (!Object.hasOwn(questions, id)) {
    return questions;
  }
  const entries = Object.entries(questions);
  if (entries.length <= 1) {
    return questions;
  }
  const next: Record<string, DecisionQuestion> = {};
  for (const [key, question] of entries) {
    if (key !== id) {
      next[key] = question;
    }
  }
  return next;
}

export function renameDecisionQuestion(
  questions: DecisionQuestions,
  fromId: string,
  toId: string,
): DecisionQuestionsResult {
  const current = questions[fromId];
  if (current === undefined) {
    return { ok: false, error: `Question "${fromId}" does not exist.` };
  }
  const error = decisionQuestionIdError(toId, questions, fromId);
  if (error !== null) {
    return { ok: false, error };
  }
  if (toId === fromId) {
    return { ok: true, questions };
  }
  const next: Record<string, DecisionQuestion> = {};
  for (const [key, question] of Object.entries(questions)) {
    next[key === fromId ? toId : key] = question;
  }
  return { ok: true, questions: next };
}

export function updateDecisionQuestionInstructions(
  questions: DecisionQuestions,
  id: string,
  instructions: string,
): DecisionQuestions {
  return updateDecisionQuestion(
    questions,
    id,
    (question) => ({ ...question, instructions }) as DecisionQuestion,
  );
}

export function decisionInstructionsError(value: string): string | null {
  if (value.trim().length === 0) {
    return 'Instructions are required.';
  }
  if (value.trim().length > WORKFLOW_DECISION_MAX_INSTRUCTIONS_LENGTH) {
    return `Instructions must be at most ${WORKFLOW_DECISION_MAX_INSTRUCTIONS_LENGTH} characters.`;
  }
  return null;
}

/** Re-renders/validates the node after a builder change; preserves every other field. */
export function withDecisionQuestions(
  node: DecisionNode,
  questions: DecisionQuestions,
): DecisionNode {
  return { ...node, questions };
}
