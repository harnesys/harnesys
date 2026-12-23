import { z } from 'zod';
import {
  WORKFLOW_DECISION_MAX_CHOICE_OPTIONS,
  WORKFLOW_DECISION_MAX_CRITERION_LENGTH,
  WORKFLOW_DECISION_MAX_IMAGE_LENGTH,
  WORKFLOW_DECISION_MAX_IMAGES,
  WORKFLOW_DECISION_MAX_INSTRUCTIONS_LENGTH,
  WORKFLOW_DECISION_MAX_QUESTIONS,
  WORKFLOW_DECISION_MAX_SCORE_LEVELS,
  WORKFLOW_DECISION_MAX_STATE_TEXT_LENGTH,
} from './workflows-common.ts';
import { WorkflowNodeBaseShape } from './workflows-node-base.ts';

/** Decision question ids are safe for expressions, step paths, and map keys. */
export const DecisionQuestionIdSchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_-]{0,63}$/,
    'question ids must start with a letter and contain letters, digits, _ or - (1-64 characters)',
  );
export type DecisionQuestionId = z.infer<typeof DecisionQuestionIdSchema>;

/** Choice option keys are static labels (never templated) and safe as object keys. */
export const DecisionChoiceOptionKeySchema = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/,
    'choice option keys must start with a letter or digit and contain letters, digits, _, . or - (1-64 characters)',
  );
export type DecisionChoiceOptionKey = z.infer<typeof DecisionChoiceOptionKeySchema>;

/** Explicit decision-model coordinates; omitted means the runtime resolves the org/default model. */
export const DecisionModelRefSchema = z
  .object({
    provider: z.string().trim().min(1).max(200),
    model: z.string().trim().min(1).max(200),
  })
  .strict();
export type DecisionModelRef = z.infer<typeof DecisionModelRefSchema>;

export const DecisionInstructionsSchema = z
  .string()
  .trim()
  .min(1)
  .max(WORKFLOW_DECISION_MAX_INSTRUCTIONS_LENGTH);
export type DecisionInstructions = z.infer<typeof DecisionInstructionsSchema>;

/** Criterion descriptions may contain `{{ ... }}` templates rendered by the runtime. */
export const DecisionCriterionSchema = z
  .string()
  .trim()
  .min(1)
  .max(WORKFLOW_DECISION_MAX_CRITERION_LENGTH);
export type DecisionCriterion = z.infer<typeof DecisionCriterionSchema>;

export const DecisionBooleanCriteriaSchema = z
  .object({
    true: DecisionCriterionSchema.optional(),
    false: DecisionCriterionSchema.optional(),
  })
  .strict();
export type DecisionBooleanCriteria = z.infer<typeof DecisionBooleanCriteriaSchema>;

export const DecisionBooleanQuestionSchema = z
  .object({
    type: z.literal('boolean'),
    instructions: DecisionInstructionsSchema,
    criteria: DecisionBooleanCriteriaSchema.optional(),
  })
  .strict();
export type DecisionBooleanQuestion = z.infer<typeof DecisionBooleanQuestionSchema>;

export const DecisionChoiceCriteriaSchema = z
  .record(DecisionChoiceOptionKeySchema, DecisionCriterionSchema)
  .superRefine((criteria, ctx) => {
    const count = Object.keys(criteria).length;
    if (count < 1) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: 'choice criteria needs at least one option description',
      });
    }
    if (count > WORKFLOW_DECISION_MAX_CHOICE_OPTIONS) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: `choice criteria supports at most ${WORKFLOW_DECISION_MAX_CHOICE_OPTIONS} options`,
      });
    }
  });
export type DecisionChoiceCriteria = z.infer<typeof DecisionChoiceCriteriaSchema>;

export const DecisionChoiceQuestionSchema = z
  .object({
    type: z.literal('choice'),
    instructions: DecisionInstructionsSchema,
    criteria: DecisionChoiceCriteriaSchema,
  })
  .strict();
export type DecisionChoiceQuestion = z.infer<typeof DecisionChoiceQuestionSchema>;

export const DecisionScoreCriteriaSchema = z
  .array(DecisionCriterionSchema)
  .min(1)
  .max(WORKFLOW_DECISION_MAX_SCORE_LEVELS);
export type DecisionScoreCriteria = z.infer<typeof DecisionScoreCriteriaSchema>;

export const DecisionScoreQuestionSchema = z
  .object({
    type: z.literal('score'),
    instructions: DecisionInstructionsSchema,
    criteria: DecisionScoreCriteriaSchema,
  })
  .strict();
export type DecisionScoreQuestion = z.infer<typeof DecisionScoreQuestionSchema>;

export const DecisionBoxQuestionSchema = z
  .object({
    type: z.literal('box'),
    instructions: DecisionInstructionsSchema,
  })
  .strict();
export type DecisionBoxQuestion = z.infer<typeof DecisionBoxQuestionSchema>;

export const DecisionQuestionSchema = z
  .discriminatedUnion('type', [
    DecisionBooleanQuestionSchema,
    DecisionChoiceQuestionSchema,
    DecisionScoreQuestionSchema,
    DecisionBoxQuestionSchema,
  ])
  .superRefine((question, ctx) => {
    if (
      question.type === 'boolean' &&
      question.criteria !== undefined &&
      question.criteria.true === undefined &&
      question.criteria.false === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['criteria'],
        message: 'boolean criteria must define a true and/or false description',
      });
    }
  });
export type DecisionQuestion = z.infer<typeof DecisionQuestionSchema>;

export const DecisionQuestionsSchema = z
  .record(DecisionQuestionIdSchema, DecisionQuestionSchema)
  .superRefine((questions, ctx) => {
    const count = Object.keys(questions).length;
    if (count < 1) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: 'decision node needs at least one question',
      });
    }
    if (count > WORKFLOW_DECISION_MAX_QUESTIONS) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: `decision node supports at most ${WORKFLOW_DECISION_MAX_QUESTIONS} questions per call`,
      });
    }
  });
export type DecisionQuestions = z.infer<typeof DecisionQuestionsSchema>;

/**
 * Text or a JSON object to evaluate. Values of the JSON object may contain recursive `{{ ... }}`
 * templates (rendered by the runtime). An empty JSON object is rejected as meaningless state.
 */
export const DecisionStateTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(WORKFLOW_DECISION_MAX_STATE_TEXT_LENGTH);
export const DecisionStateObjectSchema = z
  .record(z.string(), z.unknown())
  .refine((value) => Object.keys(value).length > 0, {
    message: 'decision state object must contain at least one key',
  });
export const DecisionStateSchema = z.union([DecisionStateTextSchema, DecisionStateObjectSchema]);
export type DecisionState = z.infer<typeof DecisionStateSchema>;

const DECISION_IMAGE_DATA_URL_PATTERN = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/i;

/** Base64 PNG/JPEG data URL, or a `{{ ... }}` template that renders to one. */
export const DecisionImageSchema = z
  .string()
  .trim()
  .min(1)
  .max(WORKFLOW_DECISION_MAX_IMAGE_LENGTH)
  .refine((value) => value.includes('{{') || DECISION_IMAGE_DATA_URL_PATTERN.test(value), {
    message:
      'decision images must be base64 image/png or image/jpeg data URLs (data:image/png;base64,...) or templates that render to one',
  });
export type DecisionImage = z.infer<typeof DecisionImageSchema>;

export const DecisionNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('decision'),
    state: DecisionStateSchema,
    images: z.array(DecisionImageSchema).max(WORKFLOW_DECISION_MAX_IMAGES).optional(),
    model: DecisionModelRefSchema.optional(),
    questions: DecisionQuestionsSchema,
  })
  .strict()
  .superRefine((node, ctx) => {
    const hasBox = Object.values(node.questions).some((question) => question.type === 'box');
    if (!hasBox) {
      return;
    }
    const imageCount = node.images?.length ?? 0;
    if (imageCount !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['images'],
        message: `decision node with a box question requires exactly one image in images (got ${imageCount})`,
      });
    }
  });
export type DecisionNode = z.infer<typeof DecisionNodeSchema>;

export const DecisionBoxSchema = z
  .object({
    top: z.number().finite().min(0).max(1),
    bottom: z.number().finite().min(0).max(1),
    left: z.number().finite().min(0).max(1),
    right: z.number().finite().min(0).max(1),
  })
  .strict();
export type DecisionBox = z.infer<typeof DecisionBoxSchema>;

export const WorkflowDecisionAnswerSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('boolean'),
      probability: z.number().finite().min(0).max(1),
    })
    .strict(),
  z
    .object({
      type: z.literal('choice'),
      choice: z.string().min(1),
      probabilities: z.record(z.string(), z.number().finite().min(0).max(1)).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('score'),
      score: z.number().finite().nonnegative(),
      probabilities: z.record(z.string(), z.number().finite().min(0).max(1)).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('box'),
      box: DecisionBoxSchema,
    })
    .strict(),
]);
export type WorkflowDecisionAnswer = z.infer<typeof WorkflowDecisionAnswerSchema>;

export const WorkflowDecisionUsageSchema = z
  .object({
    inputTokens: z.number().int().nonnegative().optional(),
    outputTokens: z.number().int().nonnegative().optional(),
    totalTokens: z.number().int().nonnegative().optional(),
    cost: z.number().finite().nonnegative().optional(),
  })
  .strict();
export type WorkflowDecisionUsage = z.infer<typeof WorkflowDecisionUsageSchema>;

/** Normalized decision-step output (`steps.<id>.output`) expected by the runtime and UI. */
export const WorkflowDecisionOutputSchema = z
  .object({
    answers: z.record(DecisionQuestionIdSchema, WorkflowDecisionAnswerSchema),
    confidence: z.record(DecisionQuestionIdSchema, z.number().finite().min(0).max(1)),
    legend: z.record(DecisionQuestionIdSchema, z.record(z.string(), z.string())),
    usage: WorkflowDecisionUsageSchema,
    warnings: z.array(z.string()),
    modelId: z.string().min(1).optional(),
    model: DecisionModelRefSchema.optional(),
  })
  .strict();
export type WorkflowDecisionOutput = z.infer<typeof WorkflowDecisionOutputSchema>;
