import {
  deterministicPresetScoring,
  type EvalBuiltinPresetDefinition,
} from './builtin-preset-definition-helpers.ts';

const answerQualityRubric: EvalBuiltinPresetDefinition = {
  key: 'answer-quality-rubric',
  definition: {
    schemaVersion: 1,
    name: 'Answer Quality Rubric',
    description:
      'Open-ended answers graded by an LLM judge against a correctness and concision rubric.',
    tags: ['judge', 'rubric', 'quality'],
    defaultRepeats: 1,
    scoring: deterministicPresetScoring(),
    requirements: {},
    cases: [
      {
        id: 'pass-rate-answer',
        title: 'Compute a pass rate',
        prompt:
          'A team ran 4 trials of an agent: 3 trials passed and 1 failed. What is the pass rate? State the fraction and the percentage in one concise sentence.',
        workspace: { kind: 'none' },
        criteria: [
          {
            id: 'pass_rate_accuracy',
            kind: 'judge',
            rubric:
              'Answer must state 3/4 (or 75%) as the pass rate in one concise sentence with no unrelated speculation. Score 1.0 for correct and concise, 0.5 for correct but verbose, 0 for incorrect or missing.',
            minScore: 0.7,
          },
        ],
        tags: ['math'],
      },
      {
        id: 'why-repeats-answer',
        title: 'Explain why repeats matter',
        prompt:
          'In two sentences, explain why running the same test case multiple times helps when comparing two agent variants. Mention variability or randomness.',
        workspace: { kind: 'none' },
        criteria: [
          {
            id: 'repeats_explanation',
            kind: 'judge',
            rubric:
              'Answer must use two sentences and mention that repeated runs expose variability, randomness, or instability so consistent and flaky behavior can be compared. Score 1.0 if both points are present and concise, 0.5 if one point is missing, 0 if irrelevant.',
            minScore: 0.7,
          },
        ],
        tags: ['reasoning'],
      },
    ],
  },
};

const skillChecklist: EvalBuiltinPresetDefinition = {
  key: 'skill-checklist',
  definition: {
    schemaVersion: 1,
    name: 'Skill Checklist',
    description:
      'Checklist tasks that require the bundled issue-ops skill and bounded step budgets.',
    tags: ['skills', 'checklist', 'issue-ops'],
    defaultRepeats: 1,
    scoring: deterministicPresetScoring(),
    requirements: { skills: ['issue-ops'] },
    cases: [
      {
        id: 'record-business-result',
        title: 'Record a business result',
        prompt:
          'Use the issue-ops skill guidance to explain what an agent should call to record a business result on a board card before ending a run, and name the tool and action exactly.',
        workspace: { kind: 'none' },
        criteria: [
          { id: 'names_verdict_action', kind: 'text_contains', value: 'verdict' },
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'step_budget', kind: 'limits', maxSteps: 12 },
        ],
        tags: ['checklist'],
      },
      {
        id: 'board-edge-automation',
        title: 'Board edge and automation tools',
        prompt:
          'Using the issue-ops skill guidance, name the tool and action used to wire column automation rules and the event name a settle rule listens to.',
        workspace: { kind: 'none' },
        criteria: [
          { id: 'names_rule_action', kind: 'text_contains', value: 'rule_save' },
          { id: 'names_settle_event', kind: 'text_contains', value: 'run_settled' },
          { id: 'step_budget', kind: 'limits', maxSteps: 12 },
        ],
        tags: ['checklist', 'automation'],
      },
    ],
  },
};

export const JUDGED_EVAL_PRESET_DEFINITIONS: readonly EvalBuiltinPresetDefinition[] = [
  answerQualityRubric,
  skillChecklist,
];
