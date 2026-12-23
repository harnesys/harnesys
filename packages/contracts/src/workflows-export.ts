import { z } from 'zod';
import { WorkflowSlugSchema } from './workflows-common.ts';
import { WorkflowDefinitionSchema, WorkflowVersionSchema } from './workflows-definitions.ts';

export const WORKFLOW_EXPORT_FORMAT = 'harnesys.workflow';
export const WORKFLOW_EXPORT_VERSION = 1;

export const WorkflowDependencyRefSchema = z.object({
  workflowId: z.string().uuid(),
  slug: WorkflowSlugSchema.optional(),
  name: z.string().min(1).optional(),
  versionId: z.string().uuid().optional(),
});
export type WorkflowDependencyRef = z.infer<typeof WorkflowDependencyRefSchema>;

export const WorkflowExportDocumentSchema = z.object({
  format: z.literal(WORKFLOW_EXPORT_FORMAT),
  version: z.literal(WORKFLOW_EXPORT_VERSION),
  exportedAt: z.string().min(1),
  definition: WorkflowDefinitionSchema,
  versions: z.array(WorkflowVersionSchema).min(1),
  dependencies: z.array(WorkflowDependencyRefSchema).default([]),
});
export type WorkflowExportDocument = z.infer<typeof WorkflowExportDocumentSchema>;

export const ImportWorkflowBodySchema = z.object({
  document: WorkflowExportDocumentSchema,
  name: z.string().trim().min(1).max(160).optional(),
  slug: WorkflowSlugSchema.optional(),
  agentMapping: z.record(z.string(), z.string().min(1)).optional(),
  overwrite: z.boolean().optional(),
});
export type ImportWorkflowBody = z.infer<typeof ImportWorkflowBodySchema>;

export const WorkflowImportIdMappingSchema = z.object({
  definitionId: z.object({
    from: z.string().uuid(),
    to: z.string().uuid(),
  }),
  versionIds: z.record(z.string().uuid(), z.string().uuid()),
});
export type WorkflowImportIdMapping = z.infer<typeof WorkflowImportIdMappingSchema>;

export const ImportWorkflowResponseSchema = z.object({
  definition: WorkflowDefinitionSchema,
  idMapping: WorkflowImportIdMappingSchema.optional(),
});
export type ImportWorkflowResponse = z.infer<typeof ImportWorkflowResponseSchema>;
