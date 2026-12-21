import {
  type DecisionQuestions,
  WORKFLOW_DECISION_MAX_CHOICE_OPTIONS,
  WORKFLOW_DECISION_MAX_SCORE_LEVELS,
} from '@harnesys/contracts';
import {
  type DecisionQuestionsResult,
  decisionOptionKeyError,
  nextDecisionChoiceOptionKey,
  updateDecisionQuestion,
} from './workflow-decision-questions';

export function updateDecisionBooleanCriterion(
  questions: DecisionQuestions,
  id: string,
  key: 'true' | 'false',
  value: string,
): DecisionQuestions {
  return updateDecisionQuestion(questions, id, (question) => {
    if (question.type !== 'boolean') {
      return question;
    }
    const nextCriteria: { true?: string; false?: string } = { ...(question.criteria ?? {}) };
    if (value.trim().length === 0) {
      delete nextCriteria[key];
    } else {
      nextCriteria[key] = value;
    }
    const hasTrue = nextCriteria.true !== undefined && nextCriteria.true.trim().length > 0;
    const hasFalse = nextCriteria.false !== undefined && nextCriteria.false.trim().length > 0;
    const { criteria: _criteria, ...rest } = question;
    if (!hasTrue && !hasFalse) {
      return rest;
    }
    return { ...rest, criteria: nextCriteria };
  });
}

export function updateDecisionChoiceCriterion(
  questions: DecisionQuestions,
  id: string,
  key: string,
  description: string,
): DecisionQuestions {
  return updateDecisionQuestion(questions, id, (question) => {
    if (question.type !== 'choice') {
      return question;
    }
    return {
      ...question,
      criteria: { ...question.criteria, [key]: description },
    };
  });
}

export function renameDecisionChoiceOption(
  questions: DecisionQuestions,
  id: string,
  fromKey: string,
  toKey: string,
): DecisionQuestionsResult {
  const current = questions[id];
  if (current === undefined || current.type !== 'choice') {
    return { ok: false, error: `Choice question "${id}" does not exist.` };
  }
  if (!Object.hasOwn(current.criteria, fromKey)) {
    return { ok: false, error: `Option "${fromKey}" does not exist.` };
  }
  const error = decisionOptionKeyError(toKey, current.criteria, fromKey);
  if (error !== null) {
    return { ok: false, error };
  }
  if (toKey === fromKey) {
    return { ok: true, questions };
  }
  const nextCriteria: Record<string, string> = {};
  for (const [key, description] of Object.entries(current.criteria)) {
    nextCriteria[key === fromKey ? toKey : key] = description;
  }
  return {
    ok: true,
    questions: updateDecisionQuestion(questions, id, (question) => {
      if (question.type !== 'choice') {
        return question;
      }
      return { ...question, criteria: nextCriteria };
    }),
  };
}

export function addDecisionChoiceOption(
  questions: DecisionQuestions,
  id: string,
): DecisionQuestions {
  return updateDecisionQuestion(questions, id, (question) => {
    if (question.type !== 'choice') {
      return question;
    }
    const count = Object.keys(question.criteria).length;
    if (count >= WORKFLOW_DECISION_MAX_CHOICE_OPTIONS) {
      return question;
    }
    const key = nextDecisionChoiceOptionKey(question.criteria);
    return {
      ...question,
      criteria: { ...question.criteria, [key]: `Option ${count + 1}` },
    };
  });
}

export function removeDecisionChoiceOption(
  questions: DecisionQuestions,
  id: string,
  key: string,
): DecisionQuestions {
  return updateDecisionQuestion(questions, id, (question) => {
    if (question.type !== 'choice') {
      return question;
    }
    const entries = Object.entries(question.criteria);
    if (entries.length <= 1 || !Object.hasOwn(question.criteria, key)) {
      return question;
    }
    const nextCriteria: Record<string, string> = {};
    for (const [entryKey, description] of entries) {
      if (entryKey !== key) {
        nextCriteria[entryKey] = description;
      }
    }
    return { ...question, criteria: nextCriteria };
  });
}

export function updateDecisionScoreLevel(
  questions: DecisionQuestions,
  id: string,
  index: number,
  value: string,
): DecisionQuestions {
  return updateDecisionQuestion(questions, id, (question) => {
    if (question.type !== 'score' || index < 0 || index >= question.criteria.length) {
      return question;
    }
    return {
      ...question,
      criteria: question.criteria.map((entry, cursor) => (cursor === index ? value : entry)),
    };
  });
}

export function addDecisionScoreLevel(questions: DecisionQuestions, id: string): DecisionQuestions {
  return updateDecisionQuestion(questions, id, (question) => {
    if (question.type !== 'score') {
      return question;
    }
    if (question.criteria.length >= WORKFLOW_DECISION_MAX_SCORE_LEVELS) {
      return question;
    }
    return {
      ...question,
      criteria: [...question.criteria, `Level ${question.criteria.length + 1}`],
    };
  });
}

export function removeDecisionScoreLevel(
  questions: DecisionQuestions,
  id: string,
  index: number,
): DecisionQuestions {
  return updateDecisionQuestion(questions, id, (question) => {
    if (
      question.type !== 'score' ||
      question.criteria.length <= 1 ||
      index < 0 ||
      index >= question.criteria.length
    ) {
      return question;
    }
    return {
      ...question,
      criteria: question.criteria.filter((_, cursor) => cursor !== index),
    };
  });
}

export function moveDecisionScoreLevel(
  questions: DecisionQuestions,
  id: string,
  index: number,
  delta: -1 | 1,
): DecisionQuestions {
  return updateDecisionQuestion(questions, id, (question) => {
    if (question.type !== 'score') {
      return question;
    }
    const target = index + delta;
    if (
      index < 0 ||
      index >= question.criteria.length ||
      target < 0 ||
      target >= question.criteria.length
    ) {
      return question;
    }
    const criteria = [...question.criteria];
    const [moved] = criteria.splice(index, 1);
    if (moved === undefined) {
      return question;
    }
    criteria.splice(target, 0, moved);
    return { ...question, criteria };
  });
}
