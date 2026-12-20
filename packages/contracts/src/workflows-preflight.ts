import { z } from 'zod';
import {
  DEFAULT_WORKFLOW_LIMITS,
  WorkflowLimitsSchema,
  WorkflowNodeIdSchema,
} from './workflows-common.ts';
import { WorkflowPhaseSchema, WorkflowSpecSchema } from './workflows-spec.ts';
import { WorkflowRunOriginSchema } from './workflows-status.ts';

export const WorkflowEstimateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('exact'), value: z.number().finite().nonnegative() }),
  z.object({
    kind: z.literal('range'),
    min: z.number().finite().nonnegative(),
    max: z.number().finite().nonnegative().nullable(),
  }),
  z.object({ kind: z.literal('unknown') }),
]);
export type WorkflowEstimate = z.infer<typeof WorkflowEstimateSchema>;

export const WorkflowPreflightAgentSchema = z.object({
  agentId: z.string().uuid(),
  nodeIds: z.array(WorkflowNodeIdSchema),
  calls: WorkflowEstimateSchema,
});
export type WorkflowPreflightAgent = z.infer<typeof WorkflowPreflightAgentSchema>;

export const WorkflowPreflightScriptSchema = z.object({
  nodeId: WorkflowNodeIdSchema,
  command: z.string().min(1),
  timeoutS: z.number().int().positive(),
});
export type WorkflowPreflightScript = z.infer<typeof WorkflowPreflightScriptSchema>;

export const WorkflowPreflightWarningSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  severity: z.enum(['warning', 'error']).default('warning'),
  nodeId: WorkflowNodeIdSchema.optional(),
});
export type WorkflowPreflightWarning = z.infer<typeof WorkflowPreflightWarningSchema>;

export const WorkflowPreflightBodySchema = z
  .object({
    workflowId: z.string().uuid().optional(),
    versionId: z.string().uuid().optional(),
    spec: WorkflowSpecSchema.optional(),
    inputs: z.record(z.string(), z.unknown()).default({}),
    origin: WorkflowRunOriginSchema.optional(),
  })
  .superRefine((body, ctx) => {
    if (body.spec === undefined && body.workflowId === undefined && body.versionId === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['spec'],
        message: 'preflight needs a spec, workflowId or versionId',
      });
    }
  });
export type WorkflowPreflightBody = z.infer<typeof WorkflowPreflightBodySchema>;

export const WorkflowPreflightResponseSchema = z.object({
  workflowId: z.string().uuid().nullable().optional(),
  versionId: z.string().uuid().nullable().optional(),
  phases: z.array(WorkflowPhaseSchema),
  steps: WorkflowEstimateSchema,
  agentCalls: WorkflowEstimateSchema,
  costUsd: WorkflowEstimateSchema,
  agents: z.array(WorkflowPreflightAgentSchema).default([]),
  scripts: z.array(WorkflowPreflightScriptSchema).default([]),
  warnings: z.array(WorkflowPreflightWarningSchema).default([]),
  limits: WorkflowLimitsSchema.default(DEFAULT_WORKFLOW_LIMITS),
  confirmationRequired: z.boolean().default(true),
});
export type WorkflowPreflightResponse = z.infer<typeof WorkflowPreflightResponseSchema>;
