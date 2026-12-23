import {
  CreateWorkflowBodySchema,
  ImportWorkflowBodySchema,
  InstantiateWorkflowTemplateBodySchema,
  ListWorkflowsQuerySchema,
  ListWorkflowTemplatesQuerySchema,
  PublishWorkflowBodySchema,
  RetryWorkflowStepBodySchema,
  StartWorkflowRunBodySchema,
  WORKFLOW_RUN_CONTROL_ACTIONS,
  WorkflowIdempotencyKeySchema,
  WorkflowPathKeySchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import { MINIMAL_SPEC_EXAMPLE, SPEC_FIELD } from './definition-fields.ts';
import { packSchema, UUID } from './pack-schema.ts';

export {
  GET_WORKFLOW_INPUT,
  UPDATE_WORKFLOW_INPUT,
  UPDATE_WORKFLOW_SPEC_PATCH,
} from './definition-schemas.ts';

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

export const LIST_WORKFLOWS_INPUT = packSchema(
  ListWorkflowsToolInputSchema,
  'workflow-list',
  'List workflow definitions with filters (query, tag, status), sort (default updated_desc), pagination (limit 1..200 default 50, offset default 0) and detail (default false: summary rows without specs).',
);

export const CREATE_WORKFLOW_INPUT = packSchema(
  CreateWorkflowBodySchema.extend({
    name: CreateWorkflowBodySchema.shape.name.describe('Workflow name (trimmed 1..160 chars).'),
    slug: CreateWorkflowBodySchema.shape.slug.describe(
      'Optional URL slug: lowercase a-z, 0-9 and - starting alphanumeric, max 64 chars; derived from name when omitted.',
    ),
    description: CreateWorkflowBodySchema.shape.description.describe(
      'Optional description (max 4000 chars).',
    ),
    tags: CreateWorkflowBodySchema.shape.tags.describe(
      'Optional tags (max 50, each trimmed 1..48 chars).',
    ),
    spec: SPEC_FIELD,
  }),
  'workflow-create',
  'CreateWorkflowBody: name, optional slug/description/tags, and spec (WorkflowSpec schemaVersion 1: meta, inputs/outputs JSON Schema, phases, graph nodes/edges, optional budget).',
);

export const VALIDATE_WORKFLOW_INPUT = packSchema(
  z.object({
    spec: z
      .record(z.string(), z.unknown())
      .describe(
        `WorkflowSpec as a JSON object, passed directly under "spec" (do not stringify it and do not wrap arguments in input/arguments): meta { name }, graph { nodes, edges }, optional schemaVersion 1, inputs/outputs JSON Schema, phases, budget. Minimal valid spec: ${MINIMAL_SPEC_EXAMPLE}.`,
      ),
    workflowId: UUID.optional().describe(
      'Workflow definition being updated; enables self/cycle checks identical to update/publish (mutual subflow cycles are caught even for a candidate spec, and a direct self-reference is allowed). Omit for create/new spec.',
    ),
  }),
  'workflow-validate',
  'Validate a candidate WorkflowSpec object without writing anything. Pass { "spec": { ...WorkflowSpec object... }, "workflowId"?: "..." }; workflowId supplies existing-workflow context like update/publish. issues[] carry path, code, message, severity, action.',
);

export const PUBLISH_WORKFLOW_INPUT = packSchema(
  z.object({
    workflowId: UUID.describe('Workflow definition id to publish.'),
    changeNote: PublishWorkflowBodySchema.shape.changeNote,
    spec: SPEC_FIELD.optional(),
  }),
  'workflow-publish',
  'Publish an immutable version: workflowId, optional replacement spec and optional changeNote.',
);
export const ARCHIVE_WORKFLOW_INPUT = packSchema(
  z.object({
    workflowId: UUID.describe('Workflow definition id to archive or restore.'),
    archived: z
      .boolean()
      .optional()
      .describe('true (default) archives the definition; false restores it.'),
  }),
  'workflow-archive',
  'Archive (default) or restore a workflow definition.',
);

const RunWorkflowToolInputSchema = StartWorkflowRunBodySchema.omit({
  origin: true,
  originRef: true,
})
  .extend({
    workflowId: StartWorkflowRunBodySchema.shape.workflowId.describe(
      'Workflow definition id from workflow_list or workflow_get.',
    ),
    versionId: StartWorkflowRunBodySchema.shape.versionId.describe(
      'Optional immutable published version id to pin; omitted runs the active published version (fails version_not_published until workflow_publish).',
    ),
    inputs: StartWorkflowRunBodySchema.shape.inputs.describe(
      'Workflow inputs object; must satisfy the inputSchema from workflow_get (default {}).',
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

export const STATUS_WORKFLOW_INPUT = packSchema(
  z
    .object({
      runId: UUID.describe('Workflow run id returned by workflow_run.'),
      include: z
        .array(z.enum(WORKFLOW_STATUS_INCLUDES))
        .optional()
        .describe(
          'Top-level keys to return (run, steps, failedSteps, humanTasks, amendments, artifacts); omit for the full payload.',
        ),
      stepOffset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('Steps to skip (default 0); requires steps included.'),
      stepLimit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe('Max steps to return (1..500); requires steps included.'),
    })
    .strict(),
  'workflow-status',
  'Read one workflow run: run, steps, failedSteps, humanTasks, amendments and artifacts. Optional include projects to selected keys; stepOffset/stepLimit paginate steps and add stepsTotal/stepsCount/stepsOffset/nextStepOffset metadata.',
);

export const EVENTS_WORKFLOW_INPUT = packSchema(
  z.object({
    runId: UUID.describe('Workflow run id returned by workflow_run.'),
    fromSeq: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('Return events with seq greater than fromSeq (omit or 0 for the beginning).'),
    limit: z
      .number()
      .int()
      .min(1)
      .max(500)
      .optional()
      .describe('Maximum events to return (1..500, default 100).'),
  }),
  'workflow-events',
  'Read the durable event journal of a workflow run in seq order.',
);

export const CONTROL_WORKFLOW_ACTIONS = [...WORKFLOW_RUN_CONTROL_ACTIONS, 'retry'] as const;

export const CONTROL_WORKFLOW_INPUT = packSchema(
  z.object({
    runId: UUID.describe('Workflow run id to steer.'),
    action: z
      .enum(CONTROL_WORKFLOW_ACTIONS)
      .describe(
        'pause, resume, stop, cancel, soft-stop from the control API, or retry to start a new attempt for failed/indeterminate/cancelled work.',
      ),
    reason: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .optional()
      .describe('Optional audit reason (1..500 characters).'),
    stepPathKey: WorkflowPathKeySchema.optional().describe(
      'Only with action "retry": narrow the retry to one step pathKey from workflow_status steps[].',
    ),
    input: z
      .unknown()
      .optional()
      .describe('Only with action "retry": replacement input for the retried step/work.'),
    idempotencyKey: WorkflowIdempotencyKeySchema.optional().describe(
      'Only with action "retry": explicit idempotency key required by policy for effectful/indeterminate work.',
    ),
  }),
  'workflow-control',
  'Control a workflow run: pause, resume, stop, cancel, soft-stop or retry.',
);

export const STEP_RETRY_WORKFLOW_INPUT = packSchema(
  z.object({
    runId: UUID.describe('Workflow run id containing the step.'),
    stepPathKey: WorkflowPathKeySchema.describe(
      'Step pathKey from workflow_status steps[], e.g. root/agent:verify or root/foreach:audit[12]/agent:verify.',
    ),
    ...RetryWorkflowStepBodySchema.shape,
  }),
  'workflow-step-retry',
  'Retry one workflow step by runId and stepPathKey, with optional input, idempotencyKey, restart and reason.',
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

export const TEMPLATES_LIST_INPUT = packSchema(
  ListWorkflowTemplatesToolInputSchema,
  'workflow-templates-list',
  'List bundled and org workflow templates with filters (query, tag), sort (default name_asc), pagination (limit 1..200 default 50, offset default 0) and detail (default false: summaries without spec).',
);

export const TEMPLATE_INSTANTIATE_INPUT = packSchema(
  z.object({
    templateId: z.string().min(1).max(200).describe('Template id from workflow_templates_list.'),
    name: InstantiateWorkflowTemplateBodySchema.shape.name,
    slug: InstantiateWorkflowTemplateBodySchema.shape.slug,
    description: InstantiateWorkflowTemplateBodySchema.shape.description,
    tags: InstantiateWorkflowTemplateBodySchema.shape.tags,
    specOverride: SPEC_FIELD.optional(),
  }),
  'workflow-template-instantiate',
  'Instantiate a workflow template into a draft definition with optional name/slug/description/tags and specOverride.',
);

export const EXPORT_WORKFLOW_INPUT = packSchema(
  z.object({
    workflowId: UUID.describe('Workflow definition id to export.'),
    versionId: UUID.optional().describe(
      'Optional immutable version id to export; omit to export the published versions.',
    ),
  }),
  'workflow-export',
  'Export a workflow definition and its versions/dependencies as a portable WorkflowExportDocument.',
);

export const IMPORT_WORKFLOW_INPUT = packSchema(
  z.object({
    document: z
      .record(z.string(), z.unknown())
      .describe(
        'WorkflowExportDocument produced by workflow_export: { format: "harnesys.workflow", version: 1, exportedAt, definition, versions, dependencies }. Validated by the tool before writing.',
      ),
    name: ImportWorkflowBodySchema.shape.name,
    slug: ImportWorkflowBodySchema.shape.slug,
    agentMapping: ImportWorkflowBodySchema.shape.agentMapping,
    overwrite: ImportWorkflowBodySchema.shape.overwrite,
  }),
  'workflow-import',
  'Import a WorkflowExportDocument: document, optional name/slug, agentMapping (old agentId -> new agentId) and overwrite.',
);
