import { CreateWorkflowBodySchema, PublishWorkflowBodySchema } from '@harnesys/contracts';
import { z } from 'zod';
import { MINIMAL_SPEC_EXAMPLE, SPEC_FIELD } from './definition-fields.ts';
import {
  GetWorkflowToolInputSchema,
  UpdateWorkflowSpecPatchSchema,
  UpdateWorkflowToolInputSchema,
} from './definition-schemas.ts';
import { packSchema, UUID } from './pack-schema.ts';
import { WORKFLOW_LIST_SORTS } from './schemas.ts';

export { GetWorkflowToolInputSchema, UpdateWorkflowSpecPatchSchema, UpdateWorkflowToolInputSchema };

export const WORKFLOW_DEF_ACTIONS = [
  'list',
  'get',
  'create',
  'update',
  'validate',
  'publish',
  'archive',
  'export',
  'import',
] as const;
export type WorkflowDefAction = (typeof WORKFLOW_DEF_ACTIONS)[number];

export const ValidateWorkflowToolInputSchema = z.object({
  spec: z
    .record(z.string(), z.unknown())
    .describe(
      `WorkflowSpec as a JSON object, passed directly under "spec" (do not stringify it and do not wrap arguments in input/arguments): meta { name }, graph { nodes, edges }, optional schemaVersion 1, inputs/outputs JSON Schema, phases, budget. Minimal valid spec: ${MINIMAL_SPEC_EXAMPLE}.`,
    ),
  workflowId: UUID.optional().describe(
    'Workflow definition being updated; enables self/cycle checks identical to update/publish (mutual subflow cycles are caught even for a candidate spec, and a direct self-reference is allowed). Omit for create/new spec.',
  ),
});

export const PublishWorkflowToolInputSchema = z.object({
  workflowId: UUID.describe('Workflow definition id to publish.'),
  changeNote: PublishWorkflowBodySchema.shape.changeNote,
  spec: SPEC_FIELD.optional(),
});

export const ArchiveWorkflowToolInputSchema = z.object({
  workflowId: UUID.describe('Workflow definition id to archive or restore.'),
  archived: z
    .boolean()
    .optional()
    .describe('true (default) archives the definition; false restores it.'),
});

export const ExportWorkflowToolInputSchema = z.object({
  workflowId: UUID.describe('Workflow definition id to export.'),
  versionId: UUID.optional().describe(
    'Optional immutable version id to export; omit to export the published versions.',
  ),
});

const WORKFLOW_DEF_SPEC_PATCH_OPERATION = z.object({
  op: z
    .enum(['add', 'replace', 'remove', 'test'])
    .describe('JSON Patch operation: add, replace, remove or test.'),
  path: z.string().describe('JSON Pointer path, e.g. /graph/nodes/3 or /graph/edges/-.'),
  value: z.unknown().optional().describe('Value for add, replace and test; omit for remove.'),
});

const WorkflowDefToolInputSchema = z.object({
  action: z
    .enum(WORKFLOW_DEF_ACTIONS)
    .describe(
      'Action to perform: list = list definitions (read); get = read one definition (read); create = create a draft definition (write); update = edit metadata and/or draft spec (write); validate = validate a WorkflowSpec without saving (pure); publish = publish an immutable version and make it active (write); archive = archive or restore a definition (write); export = export a portable WorkflowExportDocument (read); import = import a WorkflowExportDocument (write).',
    ),
  query: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe('list: name/description/slug/tags substring filter.'),
  tag: z.string().trim().min(1).max(48).optional().describe('list: filter by tag.'),
  status: z
    .enum(['draft', 'active', 'archived'])
    .optional()
    .describe(
      'list: definition status filter; live definitions are listed by default, archived ones only with "archived".',
    ),
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .describe(
      'list: accepted for compatibility; use status "archived" to list archived definitions.',
    ),
  sort: z
    .enum(WORKFLOW_LIST_SORTS)
    .optional()
    .describe(
      'list: updated_desc (default), updated_asc, created_desc, created_asc, name_asc, name_desc; ties broken by id.',
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe('list: maximum items per page (1..200, default 50).'),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe('list: number of filtered items to skip (default 0).'),
  detail: z
    .boolean()
    .optional()
    .describe(
      'list: false (default) returns compact summary rows without specs; true returns full WorkflowDefinition rows.',
    ),
  workflowId: UUID.optional().describe(
    'get/update/publish/archive/export: workflow definition id from workflow_def action "list".',
  ),
  versionId: UUID.optional().describe(
    'get/export: immutable version id; get also returns that version, export narrows to it.',
  ),
  summary: z
    .boolean()
    .optional()
    .describe(
      'get: return compact metadata + specSummary instead of full specs; mutually exclusive with nodeIds.',
    ),
  nodeIds: z
    .array(z.string().min(1))
    .min(1)
    .max(200)
    .optional()
    .describe(
      'get: project activeVersion/draft/version specs to these node ids plus edges between them; mutually exclusive with summary.',
    ),
  name: CreateWorkflowBodySchema.shape.name
    .optional()
    .describe('create/update/import: workflow name (trimmed 1..160 chars).'),
  slug: CreateWorkflowBodySchema.shape.slug
    .optional()
    .describe(
      'create/update/import: optional URL slug (lowercase a-z, 0-9 and -, max 64 chars); derived from name when omitted.',
    ),
  description: CreateWorkflowBodySchema.shape.description
    .optional()
    .describe('create/update/import: optional description (max 4000 chars).'),
  tags: CreateWorkflowBodySchema.shape.tags
    .optional()
    .describe('create/update/import: optional tags (max 50, each trimmed 1..48 chars).'),
  spec: SPEC_FIELD.optional(),
  specPatch: z
    .array(WORKFLOW_DEF_SPEC_PATCH_OPERATION)
    .min(1)
    .max(500)
    .optional()
    .describe(
      'update: RFC 6902 JSON Patch operations applied to the current draft spec (active spec when no draft exists), then validated; mutually exclusive with spec. replace upserts object fields (array indices must exist).',
    ),
  changeNote: PublishWorkflowBodySchema.shape.changeNote.describe(
    'publish: optional immutable-version change note (1..2000 chars).',
  ),
  archived: z
    .boolean()
    .optional()
    .describe('archive: true (default) archives the definition; false restores it.'),
  document: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'import: WorkflowExportDocument produced by workflow_def action "export": { format: "harnesys.workflow", version: 1, exportedAt, definition, versions, dependencies }. Validated before writing.',
    ),
  agentMapping: z
    .record(z.string(), z.string().min(1))
    .optional()
    .describe(
      'import: map exported agentIds to agentIds in this org ({ "<oldAgentId>": "<newAgentId>" }).',
    ),
  overwrite: z
    .boolean()
    .optional()
    .describe(
      'import: true replaces an existing definition with the same slug; otherwise the conflict is refused.',
    ),
});

export const WORKFLOW_DEF_INPUT = packSchema(
  WorkflowDefToolInputSchema,
  'workflow-def',
  'Manage workflow definitions by action (flat schema: action plus action-specific fields). list/get/export/validate are read-only; create/update/publish/archive/import write.',
);
