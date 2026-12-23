import { z } from 'zod';
import { ActorRefSchema } from './actor.ts';
import { OrgIdSchema } from './org-machine.ts';
import { WorkflowNodeIdSchema, WorkflowSlugSchema } from './workflows-common.ts';
import { WorkflowJsonSchemaSchema } from './workflows-json-schema.ts';
import { WorkflowSpecSchema } from './workflows-spec.ts';

export const WorkflowDefinitionStatusSchema = z.enum(['draft', 'active', 'archived']);
export type WorkflowDefinitionStatus = z.infer<typeof WorkflowDefinitionStatusSchema>;

export const WorkflowVersionStatusSchema = z.enum(['draft', 'published']);
export type WorkflowVersionStatus = z.infer<typeof WorkflowVersionStatusSchema>;

export const WorkflowCapabilitiesSchema = z.object({
  agents: z
    .array(
      z.object({
        agentId: z.string().uuid(),
        nodeIds: z.array(WorkflowNodeIdSchema),
      }),
    )
    .default([]),
  tools: z.array(z.string().min(1)).default([]),
  usesScripts: z.boolean().default(false),
  usesHttp: z.boolean().optional(),
  usesTools: z.boolean().optional(),
  usesIssueOps: z.boolean().default(false),
  usesNotify: z.boolean().default(false),
  usesHuman: z.boolean().default(false),
  usesWorktrees: z.boolean().default(false),
  usesSubflows: z.boolean().default(false),
  subflowWorkflowIds: z.array(z.string().uuid()).default([]),
});
export type WorkflowCapabilities = z.infer<typeof WorkflowCapabilitiesSchema>;

export const WorkflowVersionSchema = z.object({
  id: z.string().uuid(),
  definitionId: z.string().uuid(),
  versionNumber: z.number().int().positive(),
  status: WorkflowVersionStatusSchema,
  spec: WorkflowSpecSchema,
  inputSchema: WorkflowJsonSchemaSchema,
  outputSchema: WorkflowJsonSchemaSchema,
  capabilities: WorkflowCapabilitiesSchema,
  contentHash: z.string().min(1),
  changeNote: z.string().max(2000).optional(),
  publishedAt: z.string().min(1).nullable(),
  publishedBy: ActorRefSchema.nullable().optional(),
  createdAt: z.string().min(1),
});
export type WorkflowVersion = z.infer<typeof WorkflowVersionSchema>;

export const WorkflowDefinitionSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  slug: WorkflowSlugSchema,
  name: z.string().trim().min(1).max(160),
  description: z.string().max(4000).default(''),
  tags: z.array(z.string().trim().min(1).max(48)).max(50).default([]),
  status: WorkflowDefinitionStatusSchema,
  activeVersionId: z.string().uuid().nullable().default(null),
  draftVersionId: z.string().uuid().nullable().optional(),
  latestVersionNumber: z.number().int().positive().nullable().optional(),
  versionCount: z.number().int().nonnegative().optional(),
  runCount: z.number().int().nonnegative().optional(),
  activeVersion: WorkflowVersionSchema.nullable().optional(),
  draft: WorkflowVersionSchema.nullable().optional(),
  createdBy: ActorRefSchema.nullable().optional(),
  archivedAt: z.string().min(1).nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type WorkflowDefinition = z.infer<typeof WorkflowDefinitionSchema>;

export const ListWorkflowsQuerySchema = z.object({
  query: z.string().trim().min(1).max(200).optional(),
  tag: z.string().trim().min(1).max(48).optional(),
  status: WorkflowDefinitionStatusSchema.optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
});
export type ListWorkflowsQuery = z.infer<typeof ListWorkflowsQuerySchema>;

export const ListWorkflowsResponseSchema = z.object({
  items: z.array(WorkflowDefinitionSchema),
});
export type ListWorkflowsResponse = z.infer<typeof ListWorkflowsResponseSchema>;

export const GetWorkflowResponseSchema = z.object({ definition: WorkflowDefinitionSchema });
export type GetWorkflowResponse = z.infer<typeof GetWorkflowResponseSchema>;

export const ArchiveWorkflowResponseSchema = z.object({
  definition: WorkflowDefinitionSchema,
  activeRunIds: z.array(z.string().uuid()),
});
export type ArchiveWorkflowResponse = z.infer<typeof ArchiveWorkflowResponseSchema>;

export const CreateWorkflowBodySchema = z.object({
  name: z.string().trim().min(1).max(160),
  slug: WorkflowSlugSchema.optional(),
  description: z.string().max(4000).optional(),
  tags: z.array(z.string().trim().min(1).max(48)).max(50).optional(),
  spec: WorkflowSpecSchema,
});
export type CreateWorkflowBody = z.infer<typeof CreateWorkflowBodySchema>;

export const CreateWorkflowResponseSchema = z.object({ definition: WorkflowDefinitionSchema });
export type CreateWorkflowResponse = z.infer<typeof CreateWorkflowResponseSchema>;

export const UpdateWorkflowBodySchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    description: z.string().max(4000).optional(),
    tags: z.array(z.string().trim().min(1).max(48)).max(50).optional(),
    spec: WorkflowSpecSchema.optional(),
  })
  .refine(
    (body) =>
      body.name !== undefined ||
      body.description !== undefined ||
      body.tags !== undefined ||
      body.spec !== undefined,
    { message: 'at least one of name, description, tags or spec is required' },
  );
export type UpdateWorkflowBody = z.infer<typeof UpdateWorkflowBodySchema>;

export const UpdateWorkflowResponseSchema = z.object({ definition: WorkflowDefinitionSchema });
export type UpdateWorkflowResponse = z.infer<typeof UpdateWorkflowResponseSchema>;

export const ListWorkflowVersionsResponseSchema = z.object({
  items: z.array(WorkflowVersionSchema),
});
export type ListWorkflowVersionsResponse = z.infer<typeof ListWorkflowVersionsResponseSchema>;

export const GetWorkflowVersionResponseSchema = z.object({ version: WorkflowVersionSchema });
export type GetWorkflowVersionResponse = z.infer<typeof GetWorkflowVersionResponseSchema>;

export const PublishWorkflowBodySchema = z.object({
  spec: WorkflowSpecSchema.optional(),
  changeNote: z.string().trim().min(1).max(2000).optional(),
});
export type PublishWorkflowBody = z.infer<typeof PublishWorkflowBodySchema>;

export const PublishWorkflowResponseSchema = z.object({
  definition: WorkflowDefinitionSchema,
  version: WorkflowVersionSchema,
});
export type PublishWorkflowResponse = z.infer<typeof PublishWorkflowResponseSchema>;

export const WorkflowValidationSeveritySchema = z.enum(['error', 'warning']);
export type WorkflowValidationSeverity = z.infer<typeof WorkflowValidationSeveritySchema>;

export const WorkflowValidationIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])).default([]),
  code: z.string().min(1),
  message: z.string().min(1),
  severity: WorkflowValidationSeveritySchema.default('error'),
  nodeId: WorkflowNodeIdSchema.optional(),
  action: z.string().min(1).optional(),
});
export type WorkflowValidationIssue = z.infer<typeof WorkflowValidationIssueSchema>;

export const ValidateWorkflowBodySchema = z.object({
  spec: z
    .unknown()
    .describe(
      'WorkflowSpec JSON document (schemaVersion 1); pass it directly as the top-level "spec" field, not wrapped in input/arguments.',
    ),
  workflowId: z
    .string()
    .uuid()
    .optional()
    .describe(
      'Workflow definition being updated; enables self/cycle checks identical to update/publish. Omit for create/new spec.',
    ),
});
export type ValidateWorkflowBody = z.infer<typeof ValidateWorkflowBodySchema>;

export const ValidateWorkflowResponseSchema = z.object({
  valid: z.boolean(),
  issues: z.array(WorkflowValidationIssueSchema),
});
export type ValidateWorkflowResponse = z.infer<typeof ValidateWorkflowResponseSchema>;

export function validateWorkflowSpec(spec: unknown): ValidateWorkflowResponse {
  const parsed = WorkflowSpecSchema.safeParse(spec);
  if (parsed.success) {
    return { valid: true, issues: [] };
  }
  return {
    valid: false,
    issues: parsed.error.issues.map((issue) => ({
      path: issue.path.map((part): string | number =>
        typeof part === 'number' ? part : String(part),
      ),
      code: issue.code,
      message: issue.message,
      severity: 'error' as const,
    })),
  };
}
