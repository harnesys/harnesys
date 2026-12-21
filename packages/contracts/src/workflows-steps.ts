import { z } from 'zod';
import { NotificationOrgRoleSchema } from './actor.ts';
import { TRIGGER_SCRIPT_ENV_KEY, TriggerScriptShellSchema } from './trigger-scripts.ts';
import {
  WORKFLOW_DECISION_MAX_CHOICE_OPTIONS,
  WORKFLOW_DECISION_MAX_CRITERION_LENGTH,
  WORKFLOW_DECISION_MAX_IMAGE_LENGTH,
  WORKFLOW_DECISION_MAX_IMAGES,
  WORKFLOW_DECISION_MAX_INSTRUCTIONS_LENGTH,
  WORKFLOW_DECISION_MAX_QUESTIONS,
  WORKFLOW_DECISION_MAX_SCORE_LEVELS,
  WORKFLOW_DECISION_MAX_STATE_TEXT_LENGTH,
  WORKFLOW_MAX_BRANCH_CASES,
  WORKFLOW_MAX_LOOP_ITERATIONS,
  WORKFLOW_TIMEOUT_MAX_MS,
  WORKFLOW_WAIT_MAX_MS,
  WorkflowBranchCaseIdSchema,
  WorkflowBudgetSchema,
  WorkflowErrorModeSchema,
  WorkflowNodeIdSchema,
  WorkflowOnErrorSchema,
  WorkflowPhaseIdSchema,
  WorkflowRetrySchema,
  WorkflowSandboxLimitsSchema,
  WorkflowSlugSchema,
  WorkflowWorkspaceRefSchema,
  WorkflowWorktreePolicySchema,
} from './workflows-common.ts';
import { WorkflowJsonSchemaSchema } from './workflows-json-schema.ts';
import { WorkflowErrorCodeSchema } from './workflows-status.ts';

export const WorkflowNodeBaseShape = {
  id: WorkflowNodeIdSchema,
  phase: WorkflowPhaseIdSchema.optional(),
  label: z.string().trim().min(1).max(160).optional(),
  retry: WorkflowRetrySchema.optional(),
  timeoutMs: z.number().int().min(1).max(WORKFLOW_TIMEOUT_MAX_MS).optional(),
  onError: WorkflowOnErrorSchema.optional(),
  worktreePolicy: WorkflowWorktreePolicySchema.optional(),
};

export const WorkflowPermissionOverrideSchema = z.object({
  allow: z.array(z.string().min(1)).max(500).optional(),
  deny: z.array(z.string().min(1)).max(500).optional(),
});
export type WorkflowPermissionOverride = z.infer<typeof WorkflowPermissionOverrideSchema>;

export const WorkflowPromptTemplateSchema = z.string().trim().min(1).max(100_000);
export type WorkflowPromptTemplate = z.infer<typeof WorkflowPromptTemplateSchema>;

export const StartNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('start'),
});
export type StartNode = z.infer<typeof StartNodeSchema>;

export const EndNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('end'),
  output: z.record(z.string(), z.string()).optional(),
});
export type EndNode = z.infer<typeof EndNodeSchema>;

export const AgentNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('agent'),
  prompt: WorkflowPromptTemplateSchema,
  agentId: z.string().uuid(),
  outputSchema: WorkflowJsonSchemaSchema.optional(),
  workspace: WorkflowWorkspaceRefSchema.optional(),
  model: z.string().trim().min(1).max(200).optional(),
  effort: z.string().trim().min(1).max(64).optional(),
  tools: z.array(z.string().trim().min(1)).max(200).optional(),
  budget: WorkflowBudgetSchema.optional(),
  permissions: WorkflowPermissionOverrideSchema.optional(),
  stallMs: z.number().int().min(1_000).max(3_600_000).optional(),
});
export type AgentNode = z.infer<typeof AgentNodeSchema>;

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
export const DecisionStateSchema = z.union([
  DecisionStateTextSchema,
  DecisionStateObjectSchema,
]);
export type DecisionState = z.infer<typeof DecisionStateSchema>;

const DECISION_IMAGE_DATA_URL_PATTERN =
  /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/i;

/** Base64 PNG/JPEG data URL, or a `{{ ... }}` template that renders to one. */
export const DecisionImageSchema = z
  .string()
  .trim()
  .min(1)
  .max(WORKFLOW_DECISION_MAX_IMAGE_LENGTH)
  .refine(
    (value) => value.includes('{{') || DECISION_IMAGE_DATA_URL_PATTERN.test(value),
    {
      message:
        'decision images must be base64 image/png or image/jpeg data URLs (data:image/png;base64,...) or templates that render to one',
    },
  );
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

export const ScriptNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('script'),
  command: z.string().trim().min(1).max(8000),
  args: z.array(z.string().max(4000)).max(64).optional(),
  shell: TriggerScriptShellSchema.default('bash'),
  env: z.record(z.string().regex(TRIGGER_SCRIPT_ENV_KEY), z.string().max(4000)).optional(),
  cwd: z.string().min(1).max(1024).optional(),
  workspace: WorkflowWorkspaceRefSchema.optional(),
  inputSchema: WorkflowJsonSchemaSchema.optional(),
  outputSchema: WorkflowJsonSchemaSchema.optional(),
  timeoutS: z.number().int().min(1).max(3600).default(60),
  verdict: z.boolean().optional(),
});
export type ScriptNode = z.infer<typeof ScriptNodeSchema>;

export const TransformNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('transform'),
  code: z.string().min(1).max(100_000),
  when: z.string().min(1).max(4000).optional(),
  seed: z.number().int().optional(),
  inputSchema: WorkflowJsonSchemaSchema.optional(),
  outputSchema: WorkflowJsonSchemaSchema.optional(),
  limits: WorkflowSandboxLimitsSchema.optional(),
});
export type TransformNode = z.infer<typeof TransformNodeSchema>;

export const BranchCaseSchema = z.object({
  id: WorkflowBranchCaseIdSchema,
  when: z.string().trim().min(1).max(4000),
  label: z.string().trim().min(1).max(160).optional(),
});
export type BranchCase = z.infer<typeof BranchCaseSchema>;

export const BranchNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('branch'),
    cases: z.array(BranchCaseSchema).min(1).max(WORKFLOW_MAX_BRANCH_CASES),
    default: z.object({ label: z.string().trim().min(1).max(160).optional() }).optional(),
  })
  .superRefine((node, ctx) => {
    const ids = node.cases.map((entry) => entry.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['cases'], message: 'branch case ids must be unique' });
    }
  });
export type BranchNode = z.infer<typeof BranchNodeSchema>;

export const WorkflowHumanAssigneeSchema = z.object({
  actorIds: z.array(z.string().uuid()).max(100).optional(),
  orgRoles: z.array(NotificationOrgRoleSchema).optional(),
  issueAssignee: z.boolean().optional(),
  issueAuthor: z.boolean().optional(),
  initiator: z.boolean().optional(),
});
export type WorkflowHumanAssignee = z.infer<typeof WorkflowHumanAssigneeSchema>;

export const HumanNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('human'),
    kind: z.enum(['approval', 'form', 'question']),
    title: z.string().trim().min(1).max(200),
    prompt: z.string().max(20_000).optional(),
    schema: WorkflowJsonSchemaSchema.optional(),
    options: z.array(z.string().trim().min(1).max(160)).min(1).max(50).optional(),
    allowAttachments: z.boolean().default(false),
    assignee: WorkflowHumanAssigneeSchema.optional(),
    onTimeout: z.enum(['fail', 'cancel']).default('fail'),
  })
  .superRefine((node, ctx) => {
    if (node.kind === 'form' && node.schema === undefined) {
      ctx.addIssue({ code: 'custom', path: ['schema'], message: 'form human steps need a schema' });
    }
    if (node.kind === 'question' && node.options === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'question human steps need options',
      });
    }
  });
export type HumanNode = z.infer<typeof HumanNodeSchema>;

export const WorkflowWaitForSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('timer'),
    durationMs: z.number().int().min(1).max(WORKFLOW_WAIT_MAX_MS),
  }),
  z.object({
    kind: z.literal('event'),
    eventName: z.string().min(1).max(200),
    filter: z.record(z.string(), z.unknown()).optional(),
  }),
]);
export type WorkflowWaitFor = z.infer<typeof WorkflowWaitForSchema>;

export const WaitNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('wait'),
  waitFor: WorkflowWaitForSchema,
});
export type WaitNode = z.infer<typeof WaitNodeSchema>;

export const SubflowNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('subflow'),
  workflowId: z.string().uuid(),
  versionId: z.string().uuid().optional(),
  inputs: z.record(z.string(), z.unknown()).default({}),
});
export type SubflowNode = z.infer<typeof SubflowNodeSchema>;

export const WORKFLOW_ISSUE_OP_KINDS = [
  'create',
  'createMany',
  'get',
  'update',
  'move',
  'comment',
  'attach',
  'assign',
  'wait',
  'notify',
] as const;
export type WorkflowIssueOpKind = (typeof WORKFLOW_ISSUE_OP_KINDS)[number];
export const WorkflowIssueOpKindSchema = z.enum(WORKFLOW_ISSUE_OP_KINDS);

export const IssueOpNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('issueOp'),
  operation: WorkflowIssueOpKindSchema,
  input: z.record(z.string(), z.unknown()).default({}),
});
export type IssueOpNode = z.infer<typeof IssueOpNodeSchema>;

export const WorkflowNotifyTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('actor'), actorId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('org-role'), role: NotificationOrgRoleSchema }).strict(),
  z.object({ kind: z.literal('issue-assignee') }).strict(),
  z.object({ kind: z.literal('issue-author') }).strict(),
  z.object({ kind: z.literal('initiator') }).strict(),
]);
export type WorkflowNotifyTarget = z.infer<typeof WorkflowNotifyTargetSchema>;

export const NotifyNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('notify'),
  title: z.string().trim().min(1).max(200),
  text: z.string().min(1).max(8000),
  targets: z
    .array(WorkflowNotifyTargetSchema)
    .min(1)
    .max(50)
    .default([{ kind: 'initiator' }]),
});
export type NotifyNode = z.infer<typeof NotifyNodeSchema>;

export const NoteNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('note'),
  text: z.string().min(1).max(20_000),
  level: z.enum(['info', 'warning']).default('info'),
});
export type NoteNode = z.infer<typeof NoteNodeSchema>;

export const FailNodeSchema = z.object({
  ...WorkflowNodeBaseShape,
  type: z.literal('fail'),
  code: z.union([WorkflowErrorCodeSchema, WorkflowSlugSchema]),
  message: z.string().trim().min(1).max(4000),
  details: z.unknown().optional(),
});
export type FailNode = z.infer<typeof FailNodeSchema>;

export const WorkflowStepInputSchema = z.record(z.string(), z.unknown());
export type WorkflowStepInput = z.infer<typeof WorkflowStepInputSchema>;

export const WorkflowStepConfigSchema = z.object({
  workspace: WorkflowWorkspaceRefSchema.optional(),
  inputSchema: WorkflowJsonSchemaSchema.optional(),
  outputSchema: WorkflowJsonSchemaSchema.optional(),
  errorMode: WorkflowErrorModeSchema.optional(),
});
export type WorkflowStepConfig = z.infer<typeof WorkflowStepConfigSchema>;

export const WorkflowLoopGuardSchema = z.object({
  maxIterations: z.number().int().min(1).max(WORKFLOW_MAX_LOOP_ITERATIONS),
});
export type WorkflowLoopGuard = z.infer<typeof WorkflowLoopGuardSchema>;
