import {
  InstantiateWorkflowTemplateBodySchema,
  ListWorkflowsQuerySchema,
  ListWorkflowTemplatesQuerySchema,
  StartWorkflowRunBodySchema,
  WORKFLOW_RUN_CONTROL_ACTIONS,
  WorkflowIdempotencyKeySchema,
  WorkflowPathKeySchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import { SPEC_FIELD } from './definition-fields.ts';
import { packSchema, UUID } from './pack-schema.ts';

export const WORKFLOW_LIST_SORTS = [
  'updated_desc',
  'updated_asc',
  'created_desc',
  'created_asc',
  'name_asc',
  'name_desc',
] as const;

export const ListWorkflowsToolInputSchema = ListWorkflowsQuerySchema.extend({
  sort: z
    .enum(WORKFLOW_LIST_SORTS)
    .optional()
    .default('updated_desc')
    .describe('Sort order (default updated_desc); ties are broken deterministically by id.'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .default(50)
    .describe('Maximum items per page (1..200, default 50).'),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .default(0)
    .describe('Number of filtered items to skip (default 0).'),
  detail: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      'false (default) returns compact summary rows without activeVersion/draft specs; true returns full WorkflowDefinition rows.',
    ),
});

const RunWorkflowToolInputSchema = StartWorkflowRunBodySchema.omit({
  origin: true,
  originRef: true,
})
  .extend({
    workflowId: StartWorkflowRunBodySchema.shape.workflowId.describe(
      'Workflow definition id from workflow_def action "list" or action "get".',
    ),
    versionId: StartWorkflowRunBodySchema.shape.versionId.describe(
      'Optional immutable published version id to pin; omitted runs the active published version (fails version_not_published until workflow_def action "publish").',
    ),
    inputs: StartWorkflowRunBodySchema.shape.inputs.describe(
      'Workflow inputs object; must satisfy the inputSchema from workflow_def action "get" (default {}).',
    ),
    idempotencyKey: StartWorkflowRunBodySchema.shape.idempotencyKey.describe(
      'Optional idempotency key (trimmed 1..200 chars): retrying with the same key for the same workflow/version returns the existing run; reuse for another workflow/version fails idempotency_conflict. Pass it when retrying the call.',
    ),
    budget: StartWorkflowRunBodySchema.shape.budget.describe(
      'Optional run budget: maxAgentCalls (1..1000), maxSteps (1..1000000), maxTokens (>=1), maxCostUsd (>=0), deadlineMs (1..2592000000) and onExhaustion ask|error|close (default error).',
    ),
    confirm: StartWorkflowRunBodySchema.shape.confirm.describe(
      'Pass true ONLY after the user explicitly confirmed the preflight plan from confirmation_required; required when confirmationRequired is true or org confirmation policy applies, otherwise rejected with confirmation_required or policy_denied. Never confirm on your own.',
    ),
  })
  .strict();

export const RUN_WORKFLOW_INPUT = packSchema(
  RunWorkflowToolInputSchema,
  'workflow-run',
  'Start a workflow run asynchronously from this thread: workflowId, optional versionId, inputs, budget, idempotencyKey and confirm. Origin and originRef are set by the host to this thread.',
);

export const WORKFLOW_STATUS_INCLUDES = [
  'run',
  'steps',
  'failedSteps',
  'humanTasks',
  'amendments',
  'artifacts',
] as const;

export const CONTROL_WORKFLOW_ACTIONS = [...WORKFLOW_RUN_CONTROL_ACTIONS, 'retry'] as const;
export const WORKFLOW_RUN_ADMIN_ACTIONS = [
  'status',
  'events',
  ...CONTROL_WORKFLOW_ACTIONS,
  'step_retry',
] as const;
export type WorkflowRunAdminAction = (typeof WORKFLOW_RUN_ADMIN_ACTIONS)[number];

export const WORKFLOW_RUN_ADMIN_SCHEMA = z
  .object({
    action: z
      .enum(WORKFLOW_RUN_ADMIN_ACTIONS)
      .describe(
        'status = read one run snapshot (NOT a wait API); events = read the durable event journal; pause/resume/stop/cancel/soft-stop/retry = steer the run; step_retry = retry one step by stepPathKey.',
      ),
    runId: UUID.describe('Workflow run id returned by workflow_run.'),
    include: z
      .array(z.enum(WORKFLOW_STATUS_INCLUDES))
      .optional()
      .describe(
        'status: top-level keys to return (run, steps, failedSteps, humanTasks, amendments, artifacts); omit for the full payload.',
      ),
    stepOffset: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('status: steps to skip (default 0); requires steps included.'),
    stepLimit: z
      .number()
      .int()
      .min(1)
      .max(500)
      .optional()
      .describe('status: max steps to return (1..500); requires steps included.'),
    fromSeq: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        'events: return events with seq greater than fromSeq (omit or 0 for the beginning).',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(500)
      .optional()
      .describe('events: maximum events to return (1..500, default 100).'),
    reason: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .optional()
      .describe(
        'pause/resume/stop/cancel/soft-stop/retry or step_retry: optional audit reason (1..500 characters).',
      ),
    stepPathKey: WorkflowPathKeySchema.optional().describe(
      'retry or step_retry: step pathKey from the status action steps[], e.g. root/agent:verify or root/foreach:audit[12]/agent:verify.',
    ),
    input: z
      .unknown()
      .optional()
      .describe('retry or step_retry: replacement input for the retried step/work.'),
    idempotencyKey: WorkflowIdempotencyKeySchema.optional().describe(
      'retry or step_retry: explicit idempotency key required by policy for effectful/indeterminate work.',
    ),
    restart: z
      .boolean()
      .optional()
      .describe(
        'step_retry: true restarts an active live attempt of a non-terminal run as a new attempt; completed steps and finished runs cannot be restarted.',
      ),
  })
  .strict();

export const WORKFLOW_RUN_ADMIN_INPUT = packSchema(
  WORKFLOW_RUN_ADMIN_SCHEMA,
  'workflow-run-admin',
  'Operate on one workflow run by action: status (snapshot), events (journal), pause/resume/stop/cancel/soft-stop/retry (steer the run), step_retry (retry one step by runId and stepPathKey).',
);

export const TEMPLATE_LIST_SORTS = [
  'name_asc',
  'name_desc',
  'updated_desc',
  'updated_asc',
] as const;

export const ListWorkflowTemplatesToolInputSchema = ListWorkflowTemplatesQuerySchema.extend({
  sort: z
    .enum(TEMPLATE_LIST_SORTS)
    .optional()
    .default('name_asc')
    .describe(
      'Sort order (default name_asc; updated_* uses updatedAt when present); ties are broken deterministically by id.',
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .default(50)
    .describe('Maximum items per page (1..200, default 50).'),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .default(0)
    .describe('Number of filtered items to skip (default 0).'),
  detail: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      'false (default) returns template summaries without spec; true returns full templates including spec.',
    ),
});

export const WORKFLOW_TEMPLATE_ACTIONS = ['list', 'instantiate'] as const;
export type WorkflowTemplateAction = (typeof WORKFLOW_TEMPLATE_ACTIONS)[number];

export const WORKFLOW_TEMPLATE_INPUT = packSchema(
  z.object({
    action: z
      .enum(WORKFLOW_TEMPLATE_ACTIONS)
      .describe(
        'list = read bundled and org templates; instantiate = create a draft workflow definition from one template.',
      ),
    ...ListWorkflowTemplatesToolInputSchema.shape,
    templateId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('instantiate: template id from workflow_template action "list".'),
    name: InstantiateWorkflowTemplateBodySchema.shape.name,
    slug: InstantiateWorkflowTemplateBodySchema.shape.slug,
    description: InstantiateWorkflowTemplateBodySchema.shape.description,
    tags: InstantiateWorkflowTemplateBodySchema.shape.tags,
    specOverride: SPEC_FIELD.optional(),
  }),
  'workflow-template',
  'Manage workflow templates by action: "list" lists bundled and org templates with filters (query, tag), sort (default name_asc), pagination (limit 1..200 default 50, offset default 0) and detail (default false: summaries without spec); "instantiate" creates a draft definition from one template with optional name/slug/description/tags and specOverride.',
);
