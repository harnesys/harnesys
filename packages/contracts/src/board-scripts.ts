import { z } from 'zod';
import { ScriptStepKeySchema } from './board-triggers.ts';
import { IssueVerdictSchema, IssueVerdictsSchema } from './issue-fields.ts';
import { TriggerScriptSchema } from './trigger-scripts.ts';

export const SCRIPT_PHASES = ['gate', 'effect'] as const;
export type ScriptPhase = (typeof SCRIPT_PHASES)[number];
export const ScriptPhaseSchema = z.enum(SCRIPT_PHASES);
export const SCRIPT_COMMENT_MODES = ['always', 'on_failure', 'never'] as const;
export type ScriptCommentMode = (typeof SCRIPT_COMMENT_MODES)[number];
export const ScriptCommentModeSchema = z.enum(SCRIPT_COMMENT_MODES);

export const RunScriptActionSchema = z.object({
  type: z.literal('run_script'),
  step: ScriptStepKeySchema,
  script: TriggerScriptSchema,
  verdicts: IssueVerdictsSchema.optional(),
  phase: ScriptPhaseSchema.default('gate'),
  comment: ScriptCommentModeSchema.default('always'),
});
export type RunScriptAction = z.infer<typeof RunScriptActionSchema>;

export const RulePreviewScriptSchema = z.object({
  ruleId: z.string().uuid(),
  step: ScriptStepKeySchema,
  command: z.string().min(1),
  verdicts: z.array(IssueVerdictSchema),
  phase: ScriptPhaseSchema,
});
export type RulePreviewScript = z.infer<typeof RulePreviewScriptSchema>;

export const RunWorkflowActionSchema = z.object({
  type: z.literal('run_workflow'),
  step: ScriptStepKeySchema,
  workflowId: z.string().uuid(),
  workflowVersion: z.number().int().positive().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
  phase: ScriptPhaseSchema.default('gate'),
  verdicts: IssueVerdictsSchema.optional(),
  comment: ScriptCommentModeSchema.default('always'),
});
export type RunWorkflowAction = z.infer<typeof RunWorkflowActionSchema>;

export const RulePreviewWorkflowSchema = z.object({
  ruleId: z.string().uuid(),
  step: ScriptStepKeySchema,
  workflowId: z.string().uuid(),
  workflowVersion: z.number().int().positive().nullable().optional(),
  workflowName: z.string().min(1).optional(),
  phase: ScriptPhaseSchema,
  verdicts: z.array(IssueVerdictSchema),
});
export type RulePreviewWorkflow = z.infer<typeof RulePreviewWorkflowSchema>;
