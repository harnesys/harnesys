import {
  CreateWorkflowBodySchema,
  ImportWorkflowBodySchema,
  InstantiateWorkflowTemplateBodySchema,
  ListWorkflowTemplatesQuerySchema,
  ListWorkflowsQuerySchema,
  PublishWorkflowBodySchema,
  RetryWorkflowStepBodySchema,
  StartWorkflowRunBodySchema,
  UpdateWorkflowBodySchema,
  ValidateWorkflowBodySchema,
  WORKFLOW_RUN_CONTROL_ACTIONS,
  WorkflowIdempotencyKeySchema,
  WorkflowPathKeySchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import type { JsonSchema } from '../../domain/json-schema.ts';

const SCHEMA_ID_BASE = 'urn:harnesys:contracts:workflows';

/**
 * Zod's JSON Schema output is wider than the pack's `JsonSchema` (boolean
 * subschemas, `$defs` references, `format: "uuid"` annotations). Every schema
 * is generated from the `@harnesys/contracts` workflow schemas; `$id` keeps
 * `#/$defs/...` refs resolving against this schema. Zod emits `format: "uuid"`
 * alongside its regex pattern; the tool validator's Ajv has no formats plugin
 * and logs unknown-format warnings, so drop the redundant format annotation.
 */
function stripFormats(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripFormats);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'format' && typeof entry === 'string') {
      continue;
    }
    out[key] = stripFormats(entry);
  }
  return out;
}

function packSchema(schema: z.ZodType, id: string, description?: string): JsonSchema {
  const json = stripFormats(z.toJSONSchema(schema, { io: 'input' })) as JsonSchema;
  return {
    ...json,
    $id: `${SCHEMA_ID_BASE}:${id}`,
    ...(description === undefined ? {} : { description }),
  };
}

const UUID = z.string().uuid();

export const LIST_WORKFLOWS_INPUT = packSchema(
  ListWorkflowsQuerySchema,
  'workflow-list',
  'List workflow definitions with optional filters: query (name/description substring), tag, status (draft|active|archived; archived definitions are hidden unless requested).',
);

export const GET_WORKFLOW_INPUT = packSchema(
  z.object({
    workflowId: UUID.describe('Workflow definition id from workflow_list or workflow_create.'),
    versionId: UUID.optional().describe(
      'Optional immutable version id; when passed the response also carries that version.',
    ),
  }),
  'workflow-get',
  'Read one workflow definition; pass versionId to also read one specific immutable version.',
);

export const CREATE_WORKFLOW_INPUT = packSchema(
  CreateWorkflowBodySchema,
  'workflow-create',
  'CreateWorkflowBody: name, optional slug/description/tags, and spec (WorkflowSpec schemaVersion 1: meta, inputs/outputs JSON Schema, phases, graph nodes/edges, optional budget).',
);

export const UPDATE_WORKFLOW_INPUT = packSchema(
  z.object({
    workflowId: UUID.describe('Workflow definition id to update.'),
    ...UpdateWorkflowBodySchema.shape,
  }),
  'workflow-update',
  'Update a workflow definition: workflowId plus at least one of name, description, tags or spec. Omitted fields keep their value.',
);

export const VALIDATE_WORKFLOW_INPUT = packSchema(
  ValidateWorkflowBodySchema,
  'workflow-validate',
  'Candidate WorkflowSpec to validate without writing anything (any JSON; a contract-shaped spec gets the richest diagnostics).',
);

const SPEC_OVERRIDE_FIELD = z
  .record(z.string(), z.unknown())
  .optional()
  .describe(
    'Optional replacement WorkflowSpec (schemaVersion 1); validated by the tool before writing, with issues[] carrying path/nodeId/action.',
  );

export const PUBLISH_WORKFLOW_INPUT = packSchema(
  z.object({
    workflowId: UUID.describe('Workflow definition id to publish.'),
    changeNote: PublishWorkflowBodySchema.shape.changeNote,
    spec: SPEC_OVERRIDE_FIELD,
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

export const RUN_WORKFLOW_INPUT = packSchema(
  StartWorkflowRunBodySchema.omit({ origin: true, originRef: true }).strict(),
  'workflow-run',
  'Start a workflow run asynchronously from this thread: workflowId, optional versionId, inputs, budget, idempotencyKey and confirm. Origin and originRef are set by the host to this thread.',
);

export const STATUS_WORKFLOW_INPUT = packSchema(
  z.object({
    runId: UUID.describe('Workflow run id returned by workflow_run.'),
  }),
  'workflow-status',
  'Read one workflow run in full: run, steps, humanTasks, amendments and artifacts.',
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

export const TEMPLATES_LIST_INPUT = packSchema(
  ListWorkflowTemplatesQuerySchema,
  'workflow-templates-list',
  'List bundled and org workflow templates with optional query and tag filters.',
);

export const TEMPLATE_INSTANTIATE_INPUT = packSchema(
  z.object({
    templateId: z
      .string()
      .min(1)
      .max(200)
      .describe('Template id from workflow_templates_list.'),
    name: InstantiateWorkflowTemplateBodySchema.shape.name,
    slug: InstantiateWorkflowTemplateBodySchema.shape.slug,
    description: InstantiateWorkflowTemplateBodySchema.shape.description,
    tags: InstantiateWorkflowTemplateBodySchema.shape.tags,
    specOverride: SPEC_OVERRIDE_FIELD,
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
