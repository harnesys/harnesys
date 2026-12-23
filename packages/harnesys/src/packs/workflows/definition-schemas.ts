import { CreateWorkflowBodySchema } from '@harnesys/contracts';
import { z } from 'zod';
import { SPEC_FIELD } from './definition-fields.ts';
import { packSchema, UUID } from './pack-schema.ts';

export const GET_WORKFLOW_INPUT = packSchema(
  z.object({
    workflowId: UUID.describe('Workflow definition id from workflow_list or workflow_create.'),
    versionId: UUID.optional().describe(
      'Optional immutable version id; when passed the response also carries that version.',
    ),
    summary: z
      .boolean()
      .optional()
      .describe(
        'Return a compact overview instead of full specs: definition/version metadata plus specSummary (node ids/types/labels/phases/scopes and edge counts). Use before reading specific nodes; do not combine with nodeIds.',
      ),
    nodeIds: z
      .array(z.string().min(1))
      .min(1)
      .max(200)
      .optional()
      .describe(
        'Project activeVersion/draft (and version when versionId is passed) specs to only these node ids plus edges between kept nodes. Avoids output clipping on large workflows; do not combine with summary.',
      ),
  }),
  'workflow-get',
  'Read one workflow definition; pass versionId to also read one specific immutable version, or summary:true/nodeIds:[...] to project large specs without clipping.',
);

const JSON_PATCH_OPERATION = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add'),
    path: z.string().describe('JSON Pointer path, e.g. /graph/nodes/3 or /graph/edges/-.'),
    value: z.unknown(),
  }),
  z.object({
    op: z.literal('replace'),
    path: z.string(),
    value: z.unknown(),
  }),
  z.object({
    op: z.literal('remove'),
    path: z.string(),
  }),
  z.object({
    op: z.literal('test'),
    path: z.string(),
    value: z.unknown(),
  }),
]);

export const UPDATE_WORKFLOW_SPEC_PATCH = z
  .array(JSON_PATCH_OPERATION)
  .min(1)
  .max(500)
  .describe(
    'RFC 6902 JSON Patch operations applied to the current draft spec (active spec when no draft exists), then validated before saving. Use instead of resending a large full spec; mutually exclusive with spec.',
  );

export const UPDATE_WORKFLOW_INPUT = packSchema(
  CreateWorkflowBodySchema.omit({ slug: true, spec: true })
    .partial()
    .extend({
      workflowId: UUID.describe('Workflow definition id to update.'),
      spec: SPEC_FIELD.optional(),
      specPatch: UPDATE_WORKFLOW_SPEC_PATCH.optional(),
    }),
  'workflow-update',
  'Update a workflow definition: workflowId plus at least one of name, description, tags, spec or specPatch. spec replaces the draft; specPatch applies RFC 6902 operations (add/replace/remove/test) to the current draft spec and validates the result; replace upserts object fields (array indices must exist). Omitted fields keep their value.',
);
