import { z } from 'zod';
import { BoardStatusKeySchema } from './board-keys.ts';
import { IssueVerdictsSchema } from './issue-fields.ts';
import {
  WORKFLOW_OUTCOMES,
  type WorkflowOutcome,
  WorkflowOutcomeSchema,
} from './workflows-status.ts';

export const RULE_TRIGGER_TYPES = [
  'status_entered',
  'issue_created',
  'run_settled',
  'script_settled',
  'workflow_settled',
] as const;
export type RuleTriggerType = (typeof RULE_TRIGGER_TYPES)[number];

export const SCRIPT_STEP_KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,48}$/;
export const ScriptStepKeySchema = z
  .string()
  .trim()
  .regex(
    SCRIPT_STEP_KEY_PATTERN,
    'step must be a lowercase slug (a-z, 0-9, _ and -), 1-49 characters',
  );
export type ScriptStepKey = z.infer<typeof ScriptStepKeySchema>;

export const SCRIPT_SETTLED_OUTCOMES = ['completed', 'failed', 'timeout', 'cancelled'] as const;
export type ScriptSettledOutcome = (typeof SCRIPT_SETTLED_OUTCOMES)[number];
export const ScriptSettledOutcomeSchema = z.enum(SCRIPT_SETTLED_OUTCOMES);
export const SCRIPT_SETTLED_OUTCOME_ERROR =
  'script_settled rules must list the outcomes they react to: completed, failed, timeout, cancelled';
export const StatusEnteredTriggerSchema = z.object({
  type: z.literal(RULE_TRIGGER_TYPES[0]),
  statusKey: z.string().min(1),
});
export type StatusEnteredTrigger = z.infer<typeof StatusEnteredTriggerSchema>;

export const IssueCreatedTriggerSchema = z.object({ type: z.literal(RULE_TRIGGER_TYPES[1]) });
export type IssueCreatedTrigger = z.infer<typeof IssueCreatedTriggerSchema>;

export const RUN_SETTLED_OUTCOMES = [
  'completed',
  'failed',
  'budget-exhausted',
  'cancelled',
] as const;
export type RunSettledOutcome = (typeof RUN_SETTLED_OUTCOMES)[number];
export const RunSettledOutcomeSchema = z.enum(RUN_SETTLED_OUTCOMES);
export const RUN_SETTLED_OUTCOME_ERROR =
  'run_settled rules must list the settled outcomes they react to: completed, failed, budget-exhausted, cancelled (include cancelled explicitly to react to cancelled runs)';
export const RunSettledTriggerSchema = z
  .object({
    type: z.literal(RULE_TRIGGER_TYPES[2]),
    outcomes: z
      .array(RunSettledOutcomeSchema, { error: RUN_SETTLED_OUTCOME_ERROR })
      .min(1, { message: RUN_SETTLED_OUTCOME_ERROR }),
    statusKey: BoardStatusKeySchema.optional(),
    verdicts: IssueVerdictsSchema.optional(),
    noVerdict: z.boolean().optional(),
  })
  .refine((trigger) => trigger.verdicts === undefined || trigger.noVerdict !== true, {
    message:
      'run_settled rules match either a recorded verdict or the absence of one, not both: verdicts lists the recorded tokens to react to, noVerdict reacts to a run that recorded no verdict — drop one of them',
  });
export type RunSettledTrigger = z.infer<typeof RunSettledTriggerSchema>;

export const ScriptSettledTriggerSchema = z
  .object({
    type: z.literal('script_settled'),
    step: ScriptStepKeySchema,
    outcomes: z
      .array(ScriptSettledOutcomeSchema, { error: SCRIPT_SETTLED_OUTCOME_ERROR })
      .min(1, { message: SCRIPT_SETTLED_OUTCOME_ERROR }),
    statusKey: BoardStatusKeySchema.optional(),
    verdicts: IssueVerdictsSchema.optional(),
    noVerdict: z.boolean().optional(),
  })
  .refine((trigger) => trigger.verdicts === undefined || trigger.noVerdict !== true, {
    message:
      'script_settled rules match either a recorded verdict or the absence of one, not both: verdicts lists the recorded tokens to react to, noVerdict reacts to a script that recorded no verdict — drop one of them',
  });
export type ScriptSettledTrigger = z.infer<typeof ScriptSettledTriggerSchema>;

export const WORKFLOW_SETTLED_OUTCOMES = WORKFLOW_OUTCOMES;
export type WorkflowSettledOutcome = WorkflowOutcome;
export const WorkflowSettledOutcomeSchema = WorkflowOutcomeSchema;
export const WORKFLOW_SETTLED_OUTCOME_ERROR =
  'workflow_settled rules must list the outcomes they react to: completed, failed, timeout, cancelled';

export const WorkflowSettledTriggerSchema = z
  .object({
    type: z.literal('workflow_settled'),
    step: ScriptStepKeySchema,
    outcomes: z
      .array(WorkflowSettledOutcomeSchema, { error: WORKFLOW_SETTLED_OUTCOME_ERROR })
      .min(1, { message: WORKFLOW_SETTLED_OUTCOME_ERROR }),
    statusKey: BoardStatusKeySchema.optional(),
    verdicts: IssueVerdictsSchema.optional(),
    noVerdict: z.boolean().optional(),
  })
  .refine((trigger) => trigger.verdicts === undefined || trigger.noVerdict !== true, {
    message:
      'workflow_settled rules match either a recorded verdict or the absence of one, not both: verdicts lists the recorded tokens to react to, noVerdict reacts to a workflow that recorded no verdict — drop one of them',
  });
export type WorkflowSettledTrigger = z.infer<typeof WorkflowSettledTriggerSchema>;

export const RuleTriggerSchema = z.discriminatedUnion('type', [
  StatusEnteredTriggerSchema,
  IssueCreatedTriggerSchema,
  RunSettledTriggerSchema,
  ScriptSettledTriggerSchema,
  WorkflowSettledTriggerSchema,
]);
export type RuleTrigger = z.infer<typeof RuleTriggerSchema>;
