import { z } from 'zod';
import { AssignmentTargetSchema } from './actor.ts';
import {
  BoardStatusKeySchema,
  RuleConditionSchema,
  RunSettledOutcomeSchema,
  ScriptPhaseSchema,
  ScriptSettledOutcomeSchema,
  ScriptStepKeySchema,
  StatusCategorySchema,
  WorkflowSettledOutcomeSchema,
} from './boards.ts';
import { IssueVerdictSchema, IssueVerdictsSchema } from './issue-fields.ts';

export const BoardFlowModeSchema = z.enum(['manual', 'flow']);
export type BoardFlowMode = z.infer<typeof BoardFlowModeSchema>;

export const BoardFlowOutcomeCoverageSchema = z
  .object({
    outcome: RunSettledOutcomeSchema,
    ruleIds: z.array(z.string().uuid()),
    unfiltered: z.boolean(),
    noVerdict: z.boolean(),
    verdicts: z.array(IssueVerdictSchema),
  })
  .describe(
    'Branch coverage of one settled outcome in one column: ruleIds are the enabled settle edges that list the outcome and apply to the column, unfiltered is true only when at least one of them branches on any verdict, noVerdict is true when at least one branches on the absence of a verdict, verdicts are the union of the verdict tokens they branch on',
  );
export type BoardFlowOutcomeCoverage = z.infer<typeof BoardFlowOutcomeCoverageSchema>;

export const BoardFlowNodeGateSchema = z
  .object({
    kind: z.enum(['script', 'workflow']),
    step: ScriptStepKeySchema,
    ruleId: z.string().uuid(),
  })
  .describe(
    'an enabled status_entered run_script/run_workflow gate action pinned to this column; the card waits on the gate instead of starting an agent run',
  );
export type BoardFlowNodeGate = z.infer<typeof BoardFlowNodeGateSchema>;

export const BoardFlowNodeSchema = z.object({
  statusKey: BoardStatusKeySchema,
  label: z.string().trim().min(1),
  category: StatusCategorySchema,
  entry: z.boolean(),
  maxRunsPerStatus: z.number().int().positive().nullable(),
  maxConcurrentRuns: z.number().int().positive().nullable(),
  assignTarget: AssignmentTargetSchema.nullable(),
  gates: z.array(BoardFlowNodeGateSchema).default([]),
  outcomes: z.array(BoardFlowOutcomeCoverageSchema),
});
export type BoardFlowNode = z.infer<typeof BoardFlowNodeSchema>;

export const BoardFlowEdgeSchema = z
  .object({
    kind: z.literal('run_settled'),
    fromStatusKey: BoardStatusKeySchema.nullable(),
    outcomes: z.array(RunSettledOutcomeSchema).min(1),
    verdicts: IssueVerdictsSchema.nullable(),
    noVerdict: z.boolean(),
    toStatusKey: z.string().min(1).nullable(),
    assignTarget: AssignmentTargetSchema.nullable(),
    conditions: z.array(RuleConditionSchema),
    ruleId: z.string().uuid(),
    enabled: z.boolean(),
    retry: z.boolean(),
  })
  .describe(
    'toStatusKey is null exactly when retry is true: the assign-only rule re-runs the card in place, at fromStatusKey (null when the rule is not pinned to a source column). verdicts is null for a rule without a verdict filter; otherwise the edge fires only for a settled run whose recorded verdict is listed. noVerdict is true only when the rule reacts to a settled run that recorded no verdict at all; it is mutually exclusive with verdicts and disjoint from every verdict branch',
  );
export type BoardFlowEdge = z.infer<typeof BoardFlowEdgeSchema>;

export const BoardFlowScriptBranchSchema = z.object({
  ruleId: z.string().uuid(),
  enabled: z.boolean(),
  outcomes: z.array(ScriptSettledOutcomeSchema).min(1),
  verdicts: IssueVerdictsSchema.nullable(),
  noVerdict: z.boolean(),
  fromStatusKey: BoardStatusKeySchema.nullable(),
  toStatusKey: z.string().min(1).nullable(),
  assignTarget: AssignmentTargetSchema.nullable(),
});
export type BoardFlowScriptBranch = z.infer<typeof BoardFlowScriptBranchSchema>;

export const BoardFlowScriptSchema = z.object({
  step: ScriptStepKeySchema,
  ruleId: z.string().uuid(),
  enabled: z.boolean(),
  phase: ScriptPhaseSchema,
  command: z.string().min(1),
  verdicts: z.array(IssueVerdictSchema),
  statusKey: BoardStatusKeySchema.nullable(),
  branches: z.array(BoardFlowScriptBranchSchema),
});
export type BoardFlowScript = z.infer<typeof BoardFlowScriptSchema>;

export const BoardFlowWorkflowBranchSchema = z.object({
  ruleId: z.string().uuid(),
  enabled: z.boolean(),
  outcomes: z.array(WorkflowSettledOutcomeSchema).min(1),
  verdicts: IssueVerdictsSchema.nullable(),
  noVerdict: z.boolean(),
  fromStatusKey: BoardStatusKeySchema.nullable(),
  toStatusKey: z.string().min(1).nullable(),
  assignTarget: AssignmentTargetSchema.nullable(),
});
export type BoardFlowWorkflowBranch = z.infer<typeof BoardFlowWorkflowBranchSchema>;

export const BoardFlowWorkflowSchema = z.object({
  step: ScriptStepKeySchema,
  ruleId: z.string().uuid(),
  enabled: z.boolean(),
  phase: ScriptPhaseSchema,
  workflowId: z.string().uuid(),
  workflowVersion: z.number().int().positive().nullable(),
  workflowName: z.string().min(1).optional(),
  verdicts: z.array(IssueVerdictSchema),
  statusKey: BoardStatusKeySchema.nullable(),
  branches: z.array(BoardFlowWorkflowBranchSchema),
});
export type BoardFlowWorkflow = z.infer<typeof BoardFlowWorkflowSchema>;

export const BoardFlowWarningSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('global-edge'),
    message: z.string().trim().min(1),
    ruleId: z.string().uuid(),
    toStatusKey: z.string().min(1).nullable(),
  }),
  z.object({
    kind: z.literal('ambiguous-edge'),
    message: z.string().trim().min(1),
    statusKey: BoardStatusKeySchema.nullable(),
    ruleIds: z.array(z.string().uuid()).min(1),
    targetStatusKeys: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    kind: z.literal('dead-end'),
    message: z.string().trim().min(1),
    statusKey: BoardStatusKeySchema,
  }),
  z.object({
    kind: z.literal('missing-executor'),
    message: z.string().trim().min(1),
    statusKey: BoardStatusKeySchema,
  }),
  z.object({
    kind: z.literal('missing-outcome'),
    message: z.string().trim().min(1),
    statusKey: BoardStatusKeySchema,
    missingOutcomes: z.array(RunSettledOutcomeSchema).min(1),
  }),
  z.object({
    kind: z.literal('dead-ref'),
    message: z.string().trim().min(1),
    ruleId: z.string().uuid(),
    missingStatusKeys: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    kind: z.literal('conflicting-assign'),
    message: z.string().trim().min(1),
    statusKey: BoardStatusKeySchema,
    ruleIds: z.array(z.string().uuid()).min(2),
  }),
  z.object({
    kind: z.literal('unbounded-cycle'),
    message: z.string().trim().min(1),
    statusKeys: z.array(BoardStatusKeySchema).min(2),
    ruleIds: z.array(z.string().uuid()).min(1),
  }),
  z.object({
    kind: z.literal('script-dead-ref'),
    message: z.string().trim().min(1),
    ruleId: z.string().uuid(),
    step: ScriptStepKeySchema,
  }),
  z.object({
    kind: z.literal('script-duplicate-step'),
    message: z.string().trim().min(1),
    step: ScriptStepKeySchema,
    ruleIds: z.array(z.string().uuid()).min(2),
  }),
  z.object({
    kind: z.literal('script-missing-branch'),
    message: z.string().trim().min(1),
    ruleId: z.string().uuid(),
    step: ScriptStepKeySchema,
  }),
  z.object({
    kind: z.literal('workflow-dead-ref'),
    message: z.string().trim().min(1),
    ruleId: z.string().uuid(),
    step: ScriptStepKeySchema,
    workflowId: z.string().uuid(),
  }),
  z.object({
    kind: z.literal('workflow-duplicate-step'),
    message: z.string().trim().min(1),
    step: ScriptStepKeySchema,
    ruleIds: z.array(z.string().uuid()).min(2),
  }),
  z.object({
    kind: z.literal('workflow-missing-branch'),
    message: z.string().trim().min(1),
    ruleId: z.string().uuid(),
    step: ScriptStepKeySchema,
  }),
]);
export type BoardFlowWarning = z.infer<typeof BoardFlowWarningSchema>;

export const BoardFlowSchema = z.object({
  boardId: z.string().uuid(),
  maxConcurrentRuns: z.number().int().positive().nullable(),
  mode: BoardFlowModeSchema,
  nodes: z.array(BoardFlowNodeSchema),
  edges: z.array(BoardFlowEdgeSchema),
  scripts: z.array(BoardFlowScriptSchema).default([]),
  workflows: z.array(BoardFlowWorkflowSchema).default([]),
  warnings: z.array(BoardFlowWarningSchema),
});
export type BoardFlow = z.infer<typeof BoardFlowSchema>;
